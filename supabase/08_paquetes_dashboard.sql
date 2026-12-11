-- STG POS · Migración 08 (11-dic-2026): paquetes que descuentan cada producto, zonas y dashboard

-- ───────── Zonas de sucursales (como en MasterPOS) ─────────
alter table ubicaciones add column if not exists zona text;
update ubicaciones set zona = 'Tiendas' where tipo = 'tienda' and zona is null;
update ubicaciones set zona = 'Zona 1 - EDOMEX' where nombre in ('Tlalne','Satélite 1','Toreo 1') and zona is null;
update ubicaciones set zona = 'Zona 3 - CDMX' where nombre in ('Delta','Lindavista 1','Lindavista 2','Tepeyac') and zona is null;
update ubicaciones set zona = 'Bodegas' where tipo = 'bodega' and zona is null;

-- ───────── Paquetes ─────────
alter table productos add column if not exists es_paquete boolean not null default false;
alter table productos add column if not exists categoria text;
create table if not exists paquete_componentes (
  paquete_id int not null references productos on delete cascade,
  producto_id int not null references productos,
  cantidad int not null default 1 check (cantidad > 0),
  primary key (paquete_id, producto_id),
  check (paquete_id <> producto_id)
);
alter table paquete_componentes enable row level security;
drop policy if exists "paquetes leer" on paquete_componentes;
drop policy if exists "paquetes admin" on paquete_componentes;
create policy "paquetes leer" on paquete_componentes for select to authenticated using (true);
create policy "paquetes admin" on paquete_componentes for all to authenticated using (es_admin()) with check (es_admin());
grant select, insert, update, delete on paquete_componentes to authenticated;

create or replace function registrar_venta(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ubic int := (p->>'ubicacion_id')::int;
  v_turno int; v_tipo tipo_venta := coalesce(p->>'tipo','venta')::tipo_venta;
  v_total numeric := 0; v_pagado numeric := 0; v_pct numeric := 0;
  v_id bigint; v_codigo text; it jsonb; pr record; v_min_ant numeric; comp record; v_costo numeric;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select id into v_turno from turnos where ubicacion_id = v_ubic and cerrado is null;
  if v_turno is null then raise exception 'Primero abre el día en esta sucursal'; end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'La venta no tiene productos'; end if;

  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from productos where id = (it->>'producto_id')::int;
    if (it->>'precio_unitario')::numeric < pr.precio_minimo then
      raise exception 'El precio de % está debajo del mínimo (%)', pr.nombre, pr.precio_minimo;
    end if;
    v_total := v_total + (it->>'precio_unitario')::numeric * (it->>'cantidad')::int;
  end loop;

  select coalesce(sum((a->>'porcentaje')::numeric),0) into v_pct from jsonb_array_elements(p->'asesores') a;
  if round(v_pct,2) <> 100 then raise exception 'El reparto entre asesores debe sumar 100%% (suma %)', v_pct; end if;

  select coalesce(sum((x->>'monto')::numeric),0) into v_pagado from jsonb_array_elements(coalesce(p->'pagos','[]')) x;
  if v_tipo = 'venta' and v_pagado < v_total then
    raise exception 'Faltan $% por cobrar. Si el cliente deja anticipo, márcalo como apartado.', v_total - v_pagado; end if;
  if v_pagado > v_total then raise exception 'Se está cobrando más que el total'; end if;
  if v_tipo = 'apartado' then
    select (valor::text)::numeric into v_min_ant from config where clave = 'anticipo_minimo_pct';
    if v_pagado < round(v_total * v_min_ant / 100, 2) then
      raise exception 'El anticipo mínimo es % %% ($%)', v_min_ant, round(v_total * v_min_ant / 100, 2); end if;
  end if;

  v_codigo := to_char(now() at time zone 'America/Mexico_City','YYMMDD') || '-' || v_ubic || '-' || nextval('folio_venta');
  insert into ventas (codigo, ubicacion_id, turno_id, cliente_id, cliente_nombre, tipo, estatus, total, comentarios)
  values (v_codigo, v_ubic, v_turno, nullif(p->>'cliente_id','')::int, p->>'cliente_nombre', v_tipo,
          (case when v_tipo = 'venta' then 'liquidada' else 'abierta' end)::estatus_venta, v_total, p->>'comentarios')
  returning id into v_id;

  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from productos where id = (it->>'producto_id')::int;
    if pr.es_paquete then
      -- Un paquete descuenta cada producto que lo forma; su costo es la suma de sus productos
      select coalesce(sum(pc.cantidad * p2.costo), 0) into v_costo
      from paquete_componentes pc join productos p2 on p2.id = pc.producto_id where pc.paquete_id = pr.id;
      if not exists (select 1 from paquete_componentes where paquete_id = pr.id) then
        raise exception 'El paquete % no tiene productos asignados', pr.nombre; end if;
      for comp in select * from paquete_componentes where paquete_id = pr.id loop
        perform mover_inventario(v_ubic, comp.producto_id, -(comp.cantidad * (it->>'cantidad')::int), 'venta', v_codigo, 'Paquete: ' || pr.nombre);
      end loop;
    else
      v_costo := pr.costo;
      perform mover_inventario(v_ubic, pr.id, -(it->>'cantidad')::int, 'venta', v_codigo);
    end if;
    insert into venta_items (venta_id, producto_id, cantidad, precio_lista, precio_unitario, precio_minimo, costo)
    values (v_id, pr.id, (it->>'cantidad')::int, pr.precio_lista, (it->>'precio_unitario')::numeric, pr.precio_minimo, v_costo);
  end loop;

  insert into venta_asesores (venta_id, usuario_id, porcentaje)
  select v_id, (a->>'usuario_id')::uuid, (a->>'porcentaje')::numeric from jsonb_array_elements(p->'asesores') a;

  insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id)
  select v_id, v_ubic, v_turno, (x->>'metodo')::metodo_pago, (x->>'monto')::numeric, nullif(x->>'ultimos4',''), mi_usuario()
  from jsonb_array_elements(coalesce(p->'pagos','[]')) x where (x->>'monto')::numeric > 0;

  return jsonb_build_object('id', v_id, 'codigo', v_codigo, 'total', v_total, 'pagado', v_pagado);
end $$;

-- ───────── Dashboard (solo administradores) ─────────
-- Venta = dinero cobrado en el periodo (ventas + abonos de apartados), como el Sales Summary de MasterPOS.
-- Subtotal = total ÷ 1.16. Costo vendido: ventas del periodo + apartados liquidados en el periodo (a su fecha de liquidación).
create or replace function dashboard(p_desde date, p_hasta date, p_zona text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r jsonb; v_mes_ini date := date_trunc('month', p_hasta)::date; v_anio_ini date := date_trunc('year', p_hasta)::date;
begin
  if not es_admin() then raise exception 'Solo administradores'; end if;
  with ub as (select id, nombre, zona from ubicaciones where tipo <> 'bodega' and (p_zona is null or zona = p_zona)),
  pg as (select p.*, (p.fecha at time zone 'America/Mexico_City')::date as dia from pagos p where p.metodo <> 'migracion' and p.ubicacion_id in (select id from ub)),
  liq as (  -- apartados liquidados y su fecha de liquidación
    select v.id, max((p.fecha at time zone 'America/Mexico_City')::date) as dia
    from ventas v join pagos p on p.venta_id = v.id
    where v.tipo = 'apartado' and v.estatus = 'liquidada' and v.ubicacion_id in (select id from ub) group by v.id),
  vend as (  -- ventas que cuentan como mercancía entregada en el periodo
    select v.id from ventas v where v.tipo = 'venta' and v.estatus = 'liquidada' and v.ubicacion_id in (select id from ub)
      and (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
    union select id from liq where dia between p_desde and p_hasta)
  select jsonb_build_object(
    'por_sucursal', (select coalesce(jsonb_agg(x order by x.total desc), '[]') from (
        select ub.nombre, ub.zona, coalesce(sum(pg.monto),0) as total, round(coalesce(sum(pg.monto),0)/1.16,2) as subtotal,
               count(distinct pg.venta_id) as tickets
        from ub left join pg on pg.ubicacion_id = ub.id and pg.dia between p_desde and p_hasta group by ub.nombre, ub.zona) x),
    'periodo', (select jsonb_build_object('total', coalesce(sum(monto),0), 'subtotal', round(coalesce(sum(monto),0)/1.16,2)) from pg where dia between p_desde and p_hasta),
    'mes', (select jsonb_build_object('total', coalesce(sum(monto),0), 'subtotal', round(coalesce(sum(monto),0)/1.16,2)) from pg where dia between v_mes_ini and p_hasta),
    'anio', (select jsonb_build_object('total', coalesce(sum(monto),0), 'subtotal', round(coalesce(sum(monto),0)/1.16,2)) from pg where dia between v_anio_ini and p_hasta),
    'pagos', (select coalesce(jsonb_object_agg(metodo, total), '{}') from (select metodo, sum(monto) as total from pg where dia between p_desde and p_hasta group by metodo) m),
    'conteo', (select jsonb_build_object(
        'ventas', count(*) filter (where tipo = 'venta'), 'apartados', count(*) filter (where tipo = 'apartado'),
        'monto_ventas', coalesce(sum(total) filter (where tipo = 'venta'),0), 'monto_apartados', coalesce(sum(total) filter (where tipo = 'apartado'),0))
        from ventas where ubicacion_id in (select id from ub) and (fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta),
    'productos', (select coalesce(jsonb_agg(x order by x.importe desc), '[]') from (
        select pr.nombre, pr.proveedor, sum(vi.cantidad) as piezas, sum(vi.cantidad * vi.precio_unitario) as importe
        from venta_items vi join ventas v on v.id = vi.venta_id join productos pr on pr.id = vi.producto_id
        where v.ubicacion_id in (select id from ub) and v.estatus <> 'cancelada'
          and (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
        group by pr.nombre, pr.proveedor limit 30) x),
    'mermas', (select coalesce(jsonb_agg(x order by x.costo desc), '[]') from (
        select pr.nombre, m.tipo::text as tipo, -sum(m.cambio) as piezas, -sum(m.cambio * pr.costo) as costo
        from movimientos_inventario m join productos pr on pr.id = m.producto_id
        where m.tipo in ('merma','tester') and m.ubicacion_id in (select id from ub)
          and (m.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
        group by pr.nombre, m.tipo) x),
    'costo_vendido', (select jsonb_build_object('costo', coalesce(sum(vi.cantidad * vi.costo),0), 'venta', coalesce(sum(vi.cantidad * vi.precio_unitario),0))
        from venta_items vi where vi.venta_id in (select id from vend)),
    'asesores', (select coalesce(jsonb_agg(x order by x.venta desc), '[]') from (
        select u.nombre, round(sum(pg.monto * va.porcentaje / 100),2) as venta, count(distinct pg.venta_id) as tickets,
               max(pg.fecha) as ultima
        from pg join venta_asesores va on va.venta_id = pg.venta_id join usuarios u on u.id = va.usuario_id
        where pg.dia between p_desde and p_hasta group by u.nombre) x),
    'zonas', (select coalesce(jsonb_agg(distinct zona), '[]') from ubicaciones where tipo <> 'bodega' and zona is not null)
  ) into r;
  return r;
end $$;
grant execute on function dashboard(date, date, text) to authenticated;
