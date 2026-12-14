-- STG POS · Migración 10 (14-dic-2026)
-- Clientes con nombre/apellido y correo · mínimo global de la venta · comentarios obligatorios
-- asesores después de la venta · conteo de inventario al abrir y cerrar · videos · modo de uso por producto

-- ───────── Clientes: nombre y apellido por separado ─────────
alter table clientes add column if not exists nombres text;
alter table clientes add column if not exists apellidos text;

-- ───────── Productos: indicaciones de uso (para mandarlas al cliente) ─────────
alter table productos add column if not exists modo_uso text;

-- El mínimo ya no es por artículo (un regalo puede ir en $0): se valida el total contra el mínimo global
alter table venta_items drop constraint if exists venta_items_check;
alter table venta_items add constraint venta_items_precio_no_negativo check (precio_unitario >= 0);

-- ───────── Venta: mínimo GLOBAL, comentarios obligatorios, asesores opcionales al cobrar ─────────
create or replace function registrar_venta(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ubic int := (p->>'ubicacion_id')::int;
  v_turno int; v_tipo tipo_venta := coalesce(p->>'tipo','venta')::tipo_venta;
  v_total numeric := 0; v_minimo numeric := 0; v_pagado numeric := 0; v_pct numeric := 0; v_nase int;
  v_id bigint; v_codigo text; it jsonb; pr record; v_min_ant numeric; comp record; v_costo numeric;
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
    raise exception 'La venta está $% debajo del mínimo global', round(v_minimo - v_total, 2);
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

  v_codigo := to_char(now() at time zone 'America/Mexico_City','YYMMDD') || '-' || v_ubic || '-' || nextval('folio_venta');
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

  insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id)
  select v_id, v_ubic, v_turno, (x->>'metodo')::metodo_pago, (x->>'monto')::numeric, nullif(x->>'ultimos4',''), mi_usuario()
  from jsonb_array_elements(coalesce(p->'pagos','[]')) x where (x->>'monto')::numeric > 0;

  return jsonb_build_object('id', v_id, 'codigo', v_codigo, 'total', v_total, 'pagado', v_pagado, 'extra', v_total - v_minimo);
end $$;

-- Poner los asesores después de la venta. Si la venta ya tenía asesores, solo gerente o admin los cambian.
create or replace function asignar_asesores(p_venta bigint, p_asesores jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_pct numeric;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if not exists (select 1 from ventas where id = p_venta) then raise exception 'La venta no existe'; end if;
  if exists (select 1 from venta_asesores where venta_id = p_venta) and not es_gerente() then
    raise exception 'Esta venta ya tiene asesores. Solo un gerente o administración los puede cambiar.';
  end if;
  if jsonb_array_length(coalesce(p_asesores,'[]')) = 0 then raise exception 'Elige al menos un asesor'; end if;
  select coalesce(sum((a->>'porcentaje')::numeric),0) into v_pct from jsonb_array_elements(p_asesores) a;
  if round(v_pct,2) <> 100 then raise exception 'El reparto entre asesores debe sumar 100%% (suma %)', v_pct; end if;
  delete from venta_asesores where venta_id = p_venta;
  insert into venta_asesores (venta_id, usuario_id, porcentaje)
  select p_venta, (a->>'usuario_id')::uuid, (a->>'porcentaje')::numeric from jsonb_array_elements(p_asesores) a;
end $$;

-- ───────── Conteo de inventario obligatorio al abrir y cerrar el día ─────────
create table if not exists conteos_inventario (
  id bigserial primary key,
  turno_id int not null references turnos on delete cascade,
  ubicacion_id int not null references ubicaciones,
  momento text not null check (momento in ('apertura','cierre')),
  producto_id int not null references productos,
  sistema int not null,
  contado int not null check (contado >= 0),
  diferencia int generated always as (contado - sistema) stored,
  comentario text,
  usuario_id uuid references usuarios,
  creado timestamptz default now(),
  estatus text not null default 'pendiente' check (estatus in ('sin_diferencia','pendiente','ajustado','descartado')),
  resuelto_por uuid references usuarios,
  resuelto timestamptz
);
create index if not exists conteos_ubic_idx on conteos_inventario (ubicacion_id, estatus);
alter table conteos_inventario enable row level security;
drop policy if exists "leer autenticados" on conteos_inventario;
create policy "leer autenticados" on conteos_inventario for select to authenticated using (true);
grant select on conteos_inventario to authenticated;
grant usage, select on sequence conteos_inventario_id_seq to authenticated;

-- Valida y guarda un conteo: deben venir TODOS los productos de la sucursal; los faltantes necesitan explicación
create or replace function guardar_conteo(p_turno int, p_ubic int, p_momento text, p_conteo jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare r record; c jsonb; v_falt int := 0;
begin
  for r in select i.producto_id, i.cantidad, p.nombre from inventario i join productos p on p.id = i.producto_id
           where i.ubicacion_id = p_ubic and not p.es_paquete loop
    select x.value into c from jsonb_array_elements(coalesce(p_conteo,'[]')) x where (x.value->>'producto_id')::int = r.producto_id limit 1;
    if c is null or c->>'contado' is null or c->>'contado' = '' then
      raise exception 'Falta contar: %', r.nombre; end if;
    if (c->>'contado')::int < r.cantidad then
      v_falt := v_falt + 1;
      if length(trim(coalesce(c->>'comentario',''))) < 3 then
        raise exception 'Explica por qué faltan piezas de %', r.nombre; end if;
    end if;
    insert into conteos_inventario (turno_id, ubicacion_id, momento, producto_id, sistema, contado, comentario, usuario_id, estatus)
    values (p_turno, p_ubic, p_momento, r.producto_id, r.cantidad, (c->>'contado')::int, nullif(trim(c->>'comentario'),''), mi_usuario(),
            case when (c->>'contado')::int = r.cantidad then 'sin_diferencia' else 'pendiente' end);
  end loop;
  return v_falt;
end $$;
revoke all on function guardar_conteo(int, int, text, jsonb) from public, anon, authenticated;

drop function if exists abrir_turno(int, numeric, text);
create or replace function abrir_turno(p_ubicacion int, p_efectivo numeric, p_notas text default null, p_conteo jsonb default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_id int;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select id into v_id from turnos where ubicacion_id = p_ubicacion and cerrado is null;
  if v_id is not null then return v_id; end if;
  insert into turnos (ubicacion_id, fecha, abierto_por, efectivo_inicial, notas)
  values (p_ubicacion, (now() at time zone 'America/Mexico_City')::date, mi_usuario(), p_efectivo, p_notas)
  returning id into v_id;
  perform guardar_conteo(v_id, p_ubicacion, 'apertura', p_conteo);
  return v_id;
end $$;

drop function if exists cerrar_turno(int, numeric, numeric, text);
create or replace function cerrar_turno(p_turno int, p_contado numeric, p_retiro numeric, p_notas text default null, p_conteo jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sistema numeric; v_ubic int; v_falt int;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_contado is null then raise exception 'Hay que contar el efectivo para cerrar'; end if;
  select ubicacion_id into v_ubic from turnos where id = p_turno and cerrado is null;
  if v_ubic is null then raise exception 'El turno ya estaba cerrado'; end if;
  v_falt := guardar_conteo(p_turno, v_ubic, 'cierre', p_conteo);
  v_sistema := efectivo_en_caja(p_turno);
  update turnos set cerrado = now(), cerrado_por = mi_usuario(), efectivo_contado = p_contado,
         efectivo_sistema = v_sistema, retiro = coalesce(p_retiro,0),
         notas = concat_ws(' | ', notas, p_notas)
   where id = p_turno and cerrado is null;
  return jsonb_build_object('sistema', v_sistema, 'contado', p_contado, 'diferencia', p_contado - v_sistema, 'faltantes', v_falt);
end $$;

-- Tom, Yuval o Gustavo deciden: ajustar el inventario al conteo o descartar la diferencia
create or replace function resolver_conteo(p_id bigint, p_ajustar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare c record;
begin
  if not puede_asignar() then raise exception 'Solo Tom, Yuval o Gustavo resuelven diferencias de inventario'; end if;
  select * into c from conteos_inventario where id = p_id and estatus = 'pendiente';
  if c is null then raise exception 'Esa diferencia ya estaba resuelta'; end if;
  if p_ajustar then
    perform mover_inventario(c.ubicacion_id, c.producto_id, c.diferencia, 'conteo_ajuste', 'CONTEO-' || c.id, c.comentario);
  end if;
  -- Esta y las anteriores pendientes del mismo producto en la sucursal quedan resueltas
  update conteos_inventario set estatus = case when id = p_id then (case when p_ajustar then 'ajustado' else 'descartado' end) else 'descartado' end,
         resuelto_por = mi_usuario(), resuelto = now()
   where ubicacion_id = c.ubicacion_id and producto_id = c.producto_id and estatus = 'pendiente' and id <= p_id;
end $$;

-- ───────── Videos para mostrar al cliente ─────────
create table if not exists videos (
  id serial primary key,
  titulo text not null,
  url text not null,
  categoria text,
  orden int not null default 0,
  activo boolean not null default true,
  creado timestamptz default now()
);
alter table videos enable row level security;
drop policy if exists "leer autenticados" on videos;
drop policy if exists "admin todo" on videos;
create policy "leer autenticados" on videos for select to authenticated using (true);
create policy "admin todo" on videos for all to authenticated using (es_admin()) with check (es_admin());
grant select, insert, update, delete on videos to authenticated;
grant usage, select on sequence videos_id_seq to authenticated;

grant execute on function registrar_venta(jsonb), asignar_asesores(bigint, jsonb),
  abrir_turno(int, numeric, text, jsonb), cerrar_turno(int, numeric, numeric, text, jsonb), resolver_conteo(bigint, boolean) to authenticated;
