-- STG POS · Migración 35 (24-dic-2026): Estado de resultados (P&L) por sucursal — solo Tom y Yuval
set search_path = public;

-- ───────── Terminal y meses sin intereses en cada cobro con tarjeta ─────────
alter table pagos add column if not exists terminal text;
alter table pagos add column if not exists msi smallint not null default 0;
alter table pagos drop constraint if exists pagos_terminal_chk;
alter table pagos add constraint pagos_terminal_chk check (terminal is null or terminal in ('zettle','netpay','mercadopago'));

create or replace function registrar_venta(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ubic int := (p->>'ubicacion_id')::int;
  v_turno int; v_tipo tipo_venta := coalesce(p->>'tipo','venta')::tipo_venta;
  v_total numeric := 0; v_minimo numeric := 0; v_pagado numeric := 0; v_pct numeric := 0; v_nase int;
  v_id bigint; v_codigo text; it jsonb; pr record; v_min_ant numeric; comp record; v_costo numeric; v_aut_id bigint; v_aut_total numeric;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select id into v_turno from turnos where ubicacion_id = v_ubic and cerrado is null;
  if v_turno is null then raise exception 'Primero abre el día en esta sucursal'; end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'La venta no tiene productos'; end if;
  if length(trim(coalesce(p->>'comentarios',''))) < 3 then raise exception 'Los comentarios son obligatorios'; end if;

  -- Cada artículo puede ir a cualquier precio (incluso $0 de regalo); lo que importa es el mínimo GLOBAL
  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from productos where id = (it->>'producto_id')::int;
    if (it->>'precio_unitario')::numeric < 0 then raise exception 'Precio inválido en %', pr.nombre; end if;
    if (it->>'cantidad')::int < 1 then raise exception 'Cantidad inválida en %', pr.nombre; end if;
    v_total := v_total + (it->>'precio_unitario')::numeric * (it->>'cantidad')::int;
    v_minimo := v_minimo + pr.precio_minimo * (it->>'cantidad')::int;
  end loop;
  if v_total < v_minimo then
    -- Abajo del mínimo solo con autorización del gerente (pedida desde la caja)
    select id, (detalle->>'total')::numeric into v_aut_id, v_aut_total from autorizaciones where id = nullif(p->>'autorizacion_id','')::bigint and tipo = 'bajo_minimo'
       and estatus = 'aprobada' and usada_en is null and ubicacion_id = v_ubic;
    if v_aut_id is null then
      raise exception 'La venta está $% debajo del mínimo global', round(v_minimo - v_total, 2); end if;
    if v_total < v_aut_total - 0.01 then
      raise exception 'El total es menor al que autorizó el gerente ($%)', v_aut_total; end if;
  end if;

  -- Asesores: se pueden poner al cobrar o después (desde Recibos). Si vienen, deben sumar 100%.
  v_nase := jsonb_array_length(coalesce(p->'asesores','[]'));
  if v_nase > 0 then
    select coalesce(sum((a->>'porcentaje')::numeric),0) into v_pct from jsonb_array_elements(p->'asesores') a;
    if round(v_pct,2) <> 100 then raise exception 'El reparto entre asesores debe sumar 100%% (suma %)', v_pct; end if;
  end if;

  select coalesce(sum((x->>'monto')::numeric),0) into v_pagado from jsonb_array_elements(coalesce(p->'pagos','[]')) x;
  if v_tipo = 'venta' and v_pagado < v_total then
    raise exception 'Faltan $% por cobrar. Si el cliente deja anticipo, márcalo como apartado.', v_total - v_pagado; end if;
  if v_pagado > v_total then raise exception 'Se está cobrando más que el total'; end if;
  if v_tipo = 'apartado' then
    select (valor::text)::numeric into v_min_ant from config where clave = 'anticipo_minimo_pct';
    if v_pagado < round(v_total * v_min_ant / 100, 2) then
      raise exception 'El anticipo mínimo es % %% ($%)', v_min_ant, round(v_total * v_min_ant / 100, 2); end if;
  end if;

  v_codigo := siguiente_folio(v_ubic);
  insert into ventas (codigo, ubicacion_id, turno_id, cliente_id, cliente_nombre, tipo, estatus, total, comentarios)
  values (v_codigo, v_ubic, v_turno, nullif(p->>'cliente_id','')::int, p->>'cliente_nombre', v_tipo,
          (case when v_tipo = 'venta' then 'liquidada' else 'abierta' end)::estatus_venta, v_total, trim(p->>'comentarios'))
  returning id into v_id;

  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from productos where id = (it->>'producto_id')::int;
    if pr.es_paquete then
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

  if v_nase > 0 then
    insert into venta_asesores (venta_id, usuario_id, porcentaje)
    select v_id, (a->>'usuario_id')::uuid, (a->>'porcentaje')::numeric from jsonb_array_elements(p->'asesores') a;
  end if;

  insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id, terminal, msi)
  select v_id, v_ubic, v_turno, (x->>'metodo')::metodo_pago, (x->>'monto')::numeric, nullif(x->>'ultimos4',''), mi_usuario(),
         nullif(x->>'terminal',''), case when x->>'metodo' = 'tarjeta_credito' then coalesce(nullif(x->>'msi','')::smallint, 0) else 0 end
  from jsonb_array_elements(coalesce(p->'pagos','[]')) x where (x->>'monto')::numeric > 0;

  if v_aut_id is not null then
    update autorizaciones set usada_en = v_id where id = v_aut_id;
    perform anotar('venta_bajo_minimo', v_ubic, v_codigo, jsonb_build_object('total', v_total, 'minimo', v_minimo, 'autorizacion', v_aut_id));
  end if;
  return jsonb_build_object('id', v_id, 'codigo', v_codigo, 'total', v_total, 'pagado', v_pagado, 'extra', v_total - v_minimo);
end $$;
grant execute on function registrar_venta(jsonb) to authenticated;

drop function if exists registrar_abono(bigint, int, metodo_pago, numeric, text);
create or replace function registrar_abono(p_venta bigint, p_ubic int, p_metodo metodo_pago, p_monto numeric, p_ultimos4 text default null,
                                           p_terminal text default null, p_msi smallint default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_turno int; v record;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_metodo = 'migracion' then raise exception 'Método inválido'; end if;
  select id into v_turno from turnos where ubicacion_id = p_ubic and cerrado is null;
  if v_turno is null then raise exception 'Primero abre el día en esta sucursal'; end if;
  select * into v from ventas where id = p_venta for update;
  if v.estatus <> 'abierta' then raise exception 'Este apartado no está abierto'; end if;
  if p_monto <= 0 or p_monto > v.total - v.pagado then
    raise exception 'El abono debe ser entre $0 y $% (saldo pendiente)', v.total - v.pagado; end if;
  insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id, terminal, msi)
  values (p_venta, p_ubic, v_turno, p_metodo, p_monto, p_ultimos4, mi_usuario(), nullif(p_terminal,''),
          case when p_metodo = 'tarjeta_credito' then coalesce(p_msi, 0) else 0 end);
  select * into v from ventas where id = p_venta;
  return jsonb_build_object('pagado', v.pagado, 'pendiente', v.total - v.pagado, 'estatus', v.estatus);
end $$;
grant execute on function registrar_abono(bigint, int, metodo_pago, numeric, text, text, smallint) to authenticated;

-- ───────── Quién ve el P&L ─────────
alter table usuarios add column if not exists ve_pl boolean not null default false;
update usuarios set ve_pl = true where lower(usuario) in ('tom', 'isaac', 'yuval');
create or replace function puede_pl() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from usuarios where auth_id = auth.uid() and activo and ve_pl) $$;
grant execute on function puede_pl() to authenticated;

-- ───────── Tasas de las terminales (del machote de noviembre) ─────────
create table if not exists pl_tasas (terminal text not null, msi smallint not null, tasa numeric(7,5) not null, primary key (terminal, msi));
insert into pl_tasas values
 ('zettle',0,0.0319),('zettle',3,0.0783),('zettle',6,0.1139),('zettle',9,0.1479),('zettle',12,0.1827),
 ('netpay',0,0.02),('netpay',3,0.0643),('netpay',6,0.0956),('netpay',9,0.1257),('netpay',12,0.1571),('netpay',18,0.2163),
 ('mercadopago',0,0.0406),('mercadopago',3,0.0942),('mercadopago',6,0.1279),('mercadopago',9,0.1669),('mercadopago',12,0.1859),('mercadopago',18,0.2658)
on conflict do nothing;
-- Cobros sin terminal (tarjeta sin dato o lo que vino de MasterPOS): % estimado. Nov-2026 real: $343,201 de comisiones bancarias / ~$3.27M de venta = 10.5%
insert into config (clave, valor) values ('pl_tasa_sin_detalle', '0.105'), ('pl_factor_nomina', '1.04') on conflict (clave) do nothing;
alter table pl_tasas enable row level security;
drop policy if exists pl_tasas_ver on pl_tasas; create policy pl_tasas_ver on pl_tasas for select to authenticated using (true);
drop policy if exists pl_tasas_editar on pl_tasas; create policy pl_tasas_editar on pl_tasas for all to authenticated using (puede_pl()) with check (puede_pl());

-- ───────── Gastos ─────────
-- Fijos mensuales (renta, sueldos, servicios). ubicacion_id vacío = corporativo, se reparte en partes iguales entre las sucursales activas.
create table if not exists pl_gastos_fijos (
  id serial primary key, ubicacion_id int references ubicaciones, categoria text not null check (categoria in ('renta','sueldos','servicios','otros')),
  concepto text not null, monto numeric(12,2) not null, desde date not null default '2026-01-01', hasta date, activo boolean not null default true);
-- Gastos que se hacen en el mes (caja chica, compras, reparaciones…)
create table if not exists pl_gastos (
  id bigserial primary key, fecha date not null default hoy_mx(), ubicacion_id int references ubicaciones,
  categoria text not null check (categoria in ('renta','sueldos','servicios','otros')), concepto text not null, monto numeric(12,2) not null,
  creado timestamptz not null default now(), creado_por uuid references usuarios default mi_usuario());
alter table pl_gastos_fijos enable row level security; alter table pl_gastos enable row level security;
drop policy if exists pl_fijos_todo on pl_gastos_fijos; create policy pl_fijos_todo on pl_gastos_fijos for all to authenticated using (puede_pl()) with check (puede_pl());
drop policy if exists pl_gastos_todo on pl_gastos; create policy pl_gastos_todo on pl_gastos for all to authenticated using (puede_pl()) with check (puede_pl());

-- Carga inicial desde el machote de noviembre (solo si está vacío)
do $$
begin
  if exists (select 1 from pl_gastos_fijos) then return; end if;
  insert into pl_gastos_fijos (ubicacion_id, categoria, concepto, monto)
  select u.id, 'renta', 'Renta', r.monto from (values (2,47355.84),(10,108519.67),(13,34684),(7,60030),(9,45089.2),(25,45089.2),(21,40020),(24,117909.13),(11,175554.17)) r(mp, monto)
  join ubicaciones u on u.masterpos_id = r.mp;
  insert into pl_gastos_fijos (ubicacion_id, categoria, concepto, monto)
  select u.id, 'servicios', 'Internet', case when u.masterpos_id = 10 then 550 else 499 end from ubicaciones u where u.masterpos_id in (2,10,13,7,9,25,21,24,11);
  insert into pl_gastos_fijos (ubicacion_id, categoria, concepto, monto)
  select u.id, 'servicios', 'Pensión', 395 from ubicaciones u where u.masterpos_id = 24;
  -- Corporativo (se reparte entre sucursales)
  insert into pl_gastos_fijos (ubicacion_id, categoria, concepto, monto, hasta) values
   (null,'renta','Renta oficina',52795,null),(null,'renta','Bodega',11000,null),
   (null,'servicios','Contadores',19140,null),(null,'servicios','Indeed',22000,null),(null,'servicios','MasterPOS',11012.58,'2026-12-31'),
   (null,'otros','Gasolina Arif',1114,null);
  -- Sueldos de oficina: sueldo × 1.04 (nómina) y × 1.32 de IMSS salvo dirección. Facialistas de STG Satélite van completas a esa tienda.
  insert into pl_gastos_fijos (ubicacion_id, categoria, concepto, monto) values
   (null,'sueldos','Tom - Dirección General',140000*1.04),(null,'sueldos','Yuval - Dirección de Ventas',80000*1.04),
   (null,'sueldos','Geraldine - RRHH',round(25300*1.04*1.32,2)),(null,'sueldos','Nadia - RRHH',round(9451.2*1.04*1.32,2)),
   (null,'sueldos','Daira - RRHH',round(9451.2*1.04*1.32,2)),(null,'sueldos','Sandra - Call Center',round(10000*1.04*1.32,2)),
   (null,'sueldos','Ivonne - Servicio a clientes',round(9451.2*1.04*1.32,2)),(null,'sueldos','Operaciones',round(27000*1.04*1.32,2)),
   (null,'sueldos','Scarlett - Diseño',round(9451.2*1.04*1.32,2)),(null,'sueldos','Eunice - Aux. contable',round(10500*1.04*1.32,2)),
   (null,'sueldos','Gustavo - Bodega',round(16000*1.04*1.32,2)),(null,'sueldos','Juanita - Limpieza',round(9451.2*1.04*1.32,2));
  insert into pl_gastos_fijos (ubicacion_id, categoria, concepto, monto)
  select u.id, 'sueldos', f.c, round(9500*1.04*1.32,2) from ubicaciones u, (values ('Amalia - Facialista'),('Carolina - Facialista')) f(c) where u.masterpos_id = 11;
end $$;

-- ───────── Estado de resultados ─────────
create or replace function pl(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_dias int := p_hasta - p_desde + 1; v_n int; v_sd numeric; v_fn numeric;
begin
  if not puede_pl() then raise exception 'Solo dirección ve el estado de resultados'; end if;
  select coalesce((select (valor::text)::numeric from config where clave = 'pl_tasa_sin_detalle'), 0.105) into v_sd;
  select coalesce((select (valor::text)::numeric from config where clave = 'pl_factor_nomina'), 1.04) into v_fn;
  select count(*) into v_n from ubicaciones where tipo <> 'bodega' and activa;
  return (with
  _suc as (select u.id, u.nombre from ubicaciones u where u.tipo <> 'bodega'
    and (u.activa or exists (select 1 from pagos p where p.ubicacion_id = u.id and (p.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta))),
  pg as (select p.* from pagos p where (p.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta),
  ingresos as (select ubicacion_id, sum(monto) venta,
      sum(monto * case when metodo in ('efectivo','transferencia') then 0
                       when metodo = 'migracion' or terminal is null then v_sd
                       else coalesce((select tasa from pl_tasas t where t.terminal = pg.terminal and t.msi = case when pg.metodo = 'tarjeta_debito' then 0 else pg.msi end),
                                     (select tasa from pl_tasas t where t.terminal = pg.terminal and t.msi = 0), v_sd) end) banco,
      sum(monto) filter (where metodo = 'efectivo') efectivo
    from pg group by ubicacion_id),
  liq as (select v.id from ventas v join pagos p on p.venta_id = v.id where v.tipo = 'apartado' and v.estatus = 'liquidada'
          group by v.id having max((p.fecha at time zone 'America/Mexico_City')::date) between p_desde and p_hasta),
  vend as (select v.id, v.ubicacion_id from ventas v where v.estatus = 'liquidada' and
            ((v.tipo = 'venta' and (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta) or v.id in (select id from liq))),
  costo as (select vd.ubicacion_id, sum(c) costo from (
      select vd.ubicacion_id, coalesce((select sum(vi.cantidad * vi.costo) from venta_items vi where vi.venta_id = vd.id), 0)
             + coalesce((select v.costo_mp from ventas v where v.id = vd.id and not exists (select 1 from venta_items vi where vi.venta_id = vd.id)), 0) c
      from vend vd) vd group by vd.ubicacion_id),
  cc as (select * from calcular_comisiones(p_desde, p_hasta)),
  com as (select s.id ubicacion_id, sum(c.comision) * v_fn com from cc c join _suc s on s.nombre = c.sucursal group by s.id),
  -- Esquema especial (semana completa, "Todas"): se reparte según la venta de cada sucursal
  todas as (select coalesce(sum(comision), 0) * v_fn t from cc where sucursal not in (select nombre from _suc)),
  vtot as (select nullif(sum(venta), 0) v from ingresos),
  fijos as (select f.*, f.monto * 12 / 365.0 * greatest(0, least(p_hasta, coalesce(f.hasta, p_hasta)) - greatest(p_desde, f.desde) + 1) prorrata
            from pl_gastos_fijos f where f.activo),
  gasto as (select ubicacion_id, categoria, sum(monto) m from (
      select ubicacion_id, categoria, prorrata monto from fijos
      union all select ubicacion_id, categoria, monto from pl_gastos where fecha between p_desde and p_hasta) x group by 1, 2),
  corp as (select categoria, sum(m) / greatest(v_n, 1) parte from gasto where ubicacion_id is null group by categoria),
  filas as (select s.id, s.nombre,
      coalesce(i.venta,0) venta, round(coalesce(i.venta,0) * 16 / 116, 2) iva, coalesce(i.efectivo,0) efectivo,
      coalesce(co.costo,0) mercancia, round(coalesce(i.banco,0),2) banco, round(coalesce(cm.com,0) + coalesce(i.venta,0) / coalesce((select v from vtot), 1) * (select t from todas), 2) comisiones,
      round(coalesce((select m from gasto g where g.ubicacion_id = s.id and g.categoria = 'renta'),0),2) renta,
      round(coalesce((select m from gasto g where g.ubicacion_id = s.id and g.categoria = 'sueldos'),0),2) sueldos_suc,
      round(coalesce((select sum(m) from gasto g where g.ubicacion_id = s.id and g.categoria in ('servicios','otros')),0),2) gastos_suc,
      case when exists (select 1 from ubicaciones u where u.id = s.id and u.activa) then
        round(coalesce((select parte from corp where categoria = 'sueldos'),0),2) else 0 end sueldos_corp,
      case when exists (select 1 from ubicaciones u where u.id = s.id and u.activa) then
        round(coalesce((select sum(parte) from corp where categoria <> 'sueldos'),0),2) else 0 end gastos_corp
    from _suc s left join ingresos i on i.ubicacion_id = s.id left join costo co on co.ubicacion_id = s.id left join com cm on cm.ubicacion_id = s.id)
  select jsonb_build_object('dias', v_dias, 'sucursales_activas', v_n, 'tasa_sin_detalle', v_sd,
    'sin_detalle', (select coalesce(sum(monto),0) from pg where metodo = 'migracion' or (metodo::text like 'tarjeta%' and terminal is null)),
    'filas', coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object('utilidad',
        f.venta - f.iva - f.mercancia - f.banco - f.comisiones - f.renta - f.sueldos_suc - f.gastos_suc - f.sueldos_corp - f.gastos_corp) order by f.venta desc), '[]'))
  from filas f);
end $$;
grant execute on function pl(date, date) to authenticated;
