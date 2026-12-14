-- STG POS · Migración 13 (14-dic-2026): importar el historial de ventas y apartados de MasterPOS (2016 → hoy)
-- No mueve inventario ni turnos. Los pagos se guardan como 'migracion' para no afectar comisiones ni metas.

create index if not exists ventas_masterpos_idx on ventas (masterpos_id);
create index if not exists clientes_masterpos_idx on clientes (masterpos_id);
create index if not exists clientes_nombre_lower_idx on clientes (lower(nombre));
create index if not exists productos_nombre_lower_idx on productos (lower(nombre));

create or replace function importar_historial(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  r jsonb; it jsonb; a text; v_id bigint; v_ubic int; v_cli int; v_prod int; v_u uuid;
  v_n int := 0; v_nase int; v_fecha timestamptz; v_codigo text; v_ases uuid[];
begin
  if not es_admin() then raise exception 'Solo administradores'; end if;
  for r in select * from jsonb_array_elements(p) loop
    v_fecha := (r->>'fecha')::timestamp at time zone 'America/Mexico_City';

    -- Asesores: por usuario o nombre; si ya no trabaja, se crea inactivo
    v_ases := '{}';
    for a in select trim(x) from jsonb_array_elements_text(coalesce(r->'ases','[]')) x where trim(x) <> '' loop
      select id into v_u from usuarios where lower(usuario) = lower(a) or lower(nombre) = lower(a) limit 1;
      if v_u is null then
        insert into usuarios (usuario, nombre, activo) values (lower(regexp_replace(a, '\s+', '', 'g')), a, false)
        on conflict (usuario) do update set usuario = excluded.usuario returning id into v_u;
      end if;
      if not v_u = any(v_ases) then v_ases := v_ases || v_u; end if;
    end loop;
    v_nase := coalesce(array_length(v_ases, 1), 0);

    -- ¿Ya existe (apartado abierto importado antes)? Solo completar asesores y cliente
    select id into v_id from ventas where masterpos_id = (r->>'mid')::int limit 1;
    if v_id is not null then
      if v_nase > 0 and not exists (select 1 from venta_asesores where venta_id = v_id) then
        insert into venta_asesores (venta_id, usuario_id, porcentaje)
        select v_id, u, round(100.0 / v_nase, 2) from unnest(v_ases) u on conflict do nothing;
      end if;
      continue;
    end if;

    -- Sucursal (las cerradas se crean inactivas)
    select id into v_ubic from ubicaciones where masterpos_id = nullif(r->>'ubic_mp','')::int;
    if v_ubic is null then
      select id into v_ubic from ubicaciones where lower(nombre) = lower(r->>'suc') limit 1;
    end if;
    if v_ubic is null then
      insert into ubicaciones (nombre, tipo, masterpos_id, activa)
      values (r->>'suc', 'isla', nullif(r->>'ubic_mp','')::int, false) returning id into v_ubic;
    end if;

    -- Cliente: por id de MasterPOS, luego por nombre; si no existe se crea
    v_cli := null;
    if coalesce(trim(r->>'cli'), '') <> '' then
      select id into v_cli from clientes where masterpos_id = nullif(r->>'cli_mid','')::int limit 1;
      if v_cli is null then
        select id into v_cli from clientes where lower(nombre) = lower(trim(r->>'cli')) limit 1;
        if v_cli is not null and nullif(r->>'cli_mid','') is not null then
          update clientes set masterpos_id = (r->>'cli_mid')::int where id = v_cli and masterpos_id is null;
        end if;
      end if;
      if v_cli is null then
        insert into clientes (nombre, telefono, email, masterpos_id)
        values (trim(r->>'cli'), nullif(r->>'tel',''), nullif(r->>'email',''), nullif(r->>'cli_mid','')::int)
        returning id into v_cli;
      elsif nullif(r->>'tel','') is not null then
        update clientes set telefono = r->>'tel' where id = v_cli and coalesce(telefono, '') = '';
      end if;
    end if;

    v_codigo := r->>'codigo';
    if exists (select 1 from ventas where codigo = v_codigo) then v_codigo := v_codigo || '-' || (r->>'mid'); end if;
    insert into ventas (codigo, ubicacion_id, fecha, cliente_id, cliente_nombre, tipo, estatus, total, pagado, comentarios, masterpos_id)
    values (v_codigo, v_ubic, v_fecha, v_cli, nullif(trim(r->>'cli'), ''), (r->>'tipo')::tipo_venta, (r->>'estatus')::estatus_venta,
            (r->>'total')::numeric, (r->>'pagado')::numeric, nullif(r->>'com', ''), (r->>'mid')::int)
    returning id into v_id;

    -- Productos (los que ya no se manejan se crean inactivos)
    for it in select * from jsonb_array_elements(coalesce(r->'items', '[]')) loop
      if coalesce((it->>1)::int, 0) <= 0 then continue; end if;
      select id into v_prod from productos where lower(nombre) = lower(trim(it->>0)) order by activo desc limit 1;
      if v_prod is null then
        insert into productos (sku, nombre, activo) values ('HIST-' || substr(md5(lower(trim(it->>0))), 1, 10), trim(it->>0), false)
        on conflict (sku) do update set sku = excluded.sku returning id into v_prod;
      end if;
      insert into venta_items (venta_id, producto_id, cantidad, precio_lista, precio_unitario, precio_minimo, costo)
      select v_id, v_prod, (it->>1)::int, greatest((it->>2)::numeric, 0), greatest((it->>2)::numeric, 0), 0, coalesce(pr.costo, 0)
      from productos pr where pr.id = v_prod;
    end loop;

    if v_nase > 0 then
      insert into venta_asesores (venta_id, usuario_id, porcentaje)
      select v_id, u, round(100.0 / v_nase, 2) from unnest(v_ases) u on conflict do nothing;
    end if;

    if (r->>'pagado')::numeric > 0 then
      insert into pagos (venta_id, ubicacion_id, fecha, metodo, monto)
      values (v_id, v_ubic, v_fecha, 'migracion', (r->>'pagado')::numeric);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
grant execute on function importar_historial(jsonb) to authenticated;

-- ───────── Pestaña Clientes (gerentes y administración) ─────────
create or replace function clientes_resumen(p_q text default null, p_orden text default 'ultima', p_limite int default 50, p_offset int default 0)
returns table (cliente_id int, nombre text, telefono text, email text, primera_compra timestamptz, ultima_compra timestamptz,
               compras bigint, total_comprado numeric, saldo_apartados numeric, asesores text, total_filas bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_q text := nullif(trim(coalesce(p_q, '')), ''); v_dig text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  if not es_gerente() then raise exception 'Solo gerentes y administración'; end if;
  return query
  with base as (
    select c.id, c.nombre, c.telefono, c.email,
           min(v.fecha) as primera, max(v.fecha) as ultima,
           count(v.id) filter (where v.estatus not in ('cancelada','devuelta')) as n,
           coalesce(sum(v.total) filter (where v.estatus not in ('cancelada','devuelta')), 0) as tot,
           coalesce(sum(v.total - v.pagado) filter (where v.tipo = 'apartado' and v.estatus = 'abierta'), 0) as saldo
    from clientes c join ventas v on v.cliente_id = c.id
    where v_q is null or c.nombre ilike '%' || v_q || '%' or (length(v_dig) >= 4 and c.telefono like '%' || v_dig || '%')
    group by c.id
  )
  select b.id, b.nombre, b.telefono, b.email, b.primera, b.ultima, b.n, b.tot, b.saldo,
         (select string_agg(distinct u.nombre, ', ') from ventas v2 join venta_asesores va on va.venta_id = v2.id
            join usuarios u on u.id = va.usuario_id where v2.cliente_id = b.id),
         count(*) over ()
  from base b
  order by
    case when p_orden = 'antiguos' then b.primera end asc,
    case when p_orden = 'nuevos' then b.primera end desc,
    case when p_orden = 'mayor' then b.tot end desc,
    case when p_orden = 'nombre' then b.nombre end asc,
    b.ultima desc
  limit least(p_limite, 200) offset p_offset;
end $$;

-- Historial de compras con los asesores de cada venta (los nombres solo los ve gerencia)
drop function if exists historial_cliente(int);
create or replace function historial_cliente(p_cliente int)
returns table (venta_id bigint, codigo text, fecha timestamptz, sucursal text, tipo tipo_venta, estatus estatus_venta,
               total numeric, pagado numeric, productos text, mia boolean, asesores text, comentarios text)
language plpgsql stable security definer set search_path = public as $$
declare v_ger boolean := es_gerente();
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if not v_ger and not exists (
    select 1 from venta_asesores va join ventas v on v.id = va.venta_id
    where v.cliente_id = p_cliente and va.usuario_id = mi_usuario()) then
    raise exception 'Solo puedes ver el historial de tus clientes';
  end if;
  return query
  select v.id, v.codigo, v.fecha, u.nombre, v.tipo, v.estatus, v.total, v.pagado,
         (select string_agg(vi.cantidad || ' × ' || p.nombre, ', ' order by p.nombre)
            from venta_items vi join productos p on p.id = vi.producto_id where vi.venta_id = v.id),
         exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = mi_usuario()),
         case when v_ger then (select string_agg(us.nombre, ', ') from venta_asesores va join usuarios us on us.id = va.usuario_id where va.venta_id = v.id) end,
         v.comentarios
  from ventas v join ubicaciones u on u.id = v.ubicacion_id
  where v.cliente_id = p_cliente
  order by v.fecha desc;
end $$;

grant execute on function clientes_resumen(text, text, int, int), historial_cliente(int) to authenticated;
