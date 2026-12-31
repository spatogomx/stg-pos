-- STG POS · Migración 79: cada asesor ve solo a sus clientes y sus teléfonos.
-- Si la venta fue compartida, la ven todos los asesores de esa venta. Administración, operaciones y call center ven todo; el gerente, su sucursal.
-- En la Caja se sigue encontrando a cualquier cliente, pero su teléfono sale tapado (•••••• 3344).
set search_path = public;

create or replace function ve_todos_clientes() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(mi_rol()::text in ('admin','operaciones','cc_asesor','cc_gerente'), false) $$;

create or replace function es_mi_cliente(p_cliente int) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from ventas v join venta_asesores va on va.venta_id = v.id where v.cliente_id = p_cliente and va.usuario_id = mi_usuario()) $$;

create or replace function tapar_telefono(p text) returns text language sql immutable set search_path = public as $$
  select case when length(regexp_replace(coalesce(p,''), '\D', '', 'g')) >= 4 then '•••••• ' || right(regexp_replace(p, '\D', '', 'g'), 4) end $$;

-- Caja, agenda y CRM: buscar cliente
create or replace function buscar_cliente(p_q text) returns table (id int, nombre text, telefono text)
language plpgsql stable security definer set search_path = public as $$
declare v_q text := trim(coalesce(p_q, '')); v_dig text := right(regexp_replace(coalesce(p_q, ''), '\D', '', 'g'), 10); v_todo boolean := ve_todos_clientes();
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if length(v_q) < 3 then return; end if;
  return query select c.id, c.nombre, case when v_todo then c.telefono else tapar_telefono(c.telefono) end
    from clientes c
   where case when length(v_dig) >= 4 then c.telefono like (case when v_todo then '%' || v_dig || '%' else '%' || v_dig end) else c.nombre ilike '%' || v_q || '%' end
   limit 10;
end $$;

-- Alta de cliente: si el teléfono ya existe, regresa a ese cliente en vez de duplicarlo
create or replace function cliente_nuevo(p_nombres text, p_apellidos text, p_telefono text, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_tel text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'); c clientes; v_nom text := regexp_replace(trim(coalesce(p_nombres, '')), '\s+', ' ', 'g'); v_ape text := regexp_replace(trim(coalesce(p_apellidos, '')), '\s+', ' ', 'g'); v_ya boolean := true;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if v_nom = '' or v_ape = '' then raise exception 'Faltan el nombre y el apellido'; end if;
  if length(v_tel) <> 10 then raise exception 'El teléfono debe tener 10 dígitos'; end if;
  perform pg_advisory_xact_lock(hashtext('cliente' || v_tel));
  select * into c from clientes x where x.telefono like '%' || v_tel order by x.id limit 1;
  if c.id is null then
    v_ya := false;
    insert into clientes (nombre, nombres, apellidos, telefono, email) values (v_nom || ' ' || v_ape, v_nom, v_ape, v_tel, lower(trim(p_email))) returning * into c;
  end if;
  return jsonb_build_object('id', c.id, 'nombre', c.nombre, 'telefono', case when ve_todos_clientes() then c.telefono else tapar_telefono(c.telefono) end, 'existia', v_ya);
end $$;

-- Datos para mandar el recibo. El teléfono completo solo sale: a quien ve todo, a quien participó en la venta y se identificó
-- con su contraseña (p_identificado), o recién cobrada la venta (15 minutos), para poder mandar el recibo en ese momento.
create or replace function contacto_de_venta(p_venta bigint, p_identificado boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record; v_ok boolean;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select v.token, v.codigo, v.creado_en, coalesce(c.nombre, v.cliente_nombre) nombre, c.telefono into r
    from (select x.id, x.token, x.codigo, x.fecha as creado_en, x.cliente_id, x.cliente_nombre from ventas x where x.id = p_venta) v left join clientes c on c.id = v.cliente_id;
  if not found then return null; end if;
  v_ok := ve_todos_clientes() or r.creado_en > now() - interval '15 minutes'
    or (p_identificado and exists (select 1 from venta_asesores va where va.venta_id = p_venta and va.usuario_id = mi_usuario()));
  return jsonb_build_object('token', r.token, 'codigo', r.codigo, 'nombre', r.nombre, 'telefono', case when v_ok then r.telefono end, 'tapado', tapar_telefono(r.telefono));
end $$;

create or replace function telefono_de_cita(p_cita bigint) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tel text;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select coalesce(ci.telefono, c.telefono) into v_tel from citas ci left join clientes c on c.id = ci.cliente_id where ci.id = p_cita;
  return jsonb_build_object('telefono', case when ve_todos_clientes() then v_tel end, 'tapado', tapar_telefono(v_tel));
end $$;

-- Pantalla Clientes: antes, al buscar, un asesor veía a cualquier cliente de la empresa. Ahora solo los suyos y solo sus ventas
create or replace function clientes_resumen(p_q text default null, p_orden text default 'ultima', p_limite int default 50, p_offset int default 0, p_ubic int default null)
returns table(cliente_id int, nombre text, telefono text, email text, primera_compra timestamptz, ultima_compra timestamptz, compras bigint, total_comprado numeric, saldo_apartados numeric, asesores text, total_filas bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_q text := nullif(trim(coalesce(p_q, '')), ''); v_dig text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
        v_adm boolean := ve_todos_clientes(); v_ger boolean := es_gerente() or ve_todos_clientes(); v_yo uuid := mi_usuario();
begin
  if v_yo is null then raise exception 'Sesión no válida'; end if;
  return query
  with base as (
    select c.id, c.nombre, c.telefono, c.email,
           min(v.fecha) as primera, max(v.fecha) as ultima,
           count(v.id) filter (where v.estatus not in ('cancelada','devuelta')) as n,
           coalesce(sum(v.total) filter (where v.estatus not in ('cancelada','devuelta')), 0) as tot,
           coalesce(sum(v.total - v.pagado) filter (where v.tipo = 'apartado' and v.estatus = 'abierta'), 0) as saldo
    from clientes c join ventas v on v.cliente_id = c.id
    where (v_q is null or c.nombre ilike '%' || v_q || '%' or (length(v_dig) >= 4 and c.telefono like '%' || v_dig || '%'))
      and (v_adm
           or (v_ger and p_ubic is not null and exists (select 1 from ventas v4 where v4.cliente_id = c.id and v4.ubicacion_id = p_ubic))
           or exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = v_yo))
    group by c.id
  )
  select b.id, b.nombre, b.telefono, b.email, b.primera, b.ultima, b.n, b.tot, b.saldo,
         case when v_ger then (select string_agg(distinct u.nombre, ', ') from ventas v2 join venta_asesores va on va.venta_id = v2.id
            join usuarios u on u.id = va.usuario_id where v2.cliente_id = b.id) end,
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

do $$
declare d text; n text;
begin
  -- Historial: el asesor ve solo las compras en las que participó
  d := pg_get_functiondef('historial_cliente(int)'::regprocedure);
  if d not like '%v_ger or exists%' then
    n := replace(d, 'where v.cliente_id = p_cliente', 'where v.cliente_id = p_cliente and (v_ger or exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = mi_usuario()))');
    if n = d then raise exception 'historial_cliente cambió: revisar la migración 79'; end if;
    execute n;
  end if;
  -- Apartados: se puede buscar y cobrarle a cualquiera, pero el teléfono solo sale si es suyo
  d := pg_get_functiondef('apartados_por_cobrar(int,text)'::regprocedure);
  if d not like '%else tapar_telefono%' then
    n := replace(d, 'as cliente, c.telefono,', 'as cliente, case when not v_ase or ve_todos_clientes() or exists (select 1 from venta_asesores vx where vx.venta_id = v.id and vx.usuario_id = v_yo) then c.telefono else tapar_telefono(c.telefono) end as telefono,');
    if n = d then raise exception 'apartados_por_cobrar cambió: revisar la migración 79'; end if;
    execute n;
  end if;
end $$;

revoke all on function ve_todos_clientes(), es_mi_cliente(int), tapar_telefono(text), buscar_cliente(text), cliente_nuevo(text,text,text,text), contacto_de_venta(bigint,boolean), telefono_de_cita(bigint) from public, anon;
grant execute on function ve_todos_clientes(), es_mi_cliente(int), tapar_telefono(text), buscar_cliente(text), cliente_nuevo(text,text,text,text), contacto_de_venta(bigint,boolean), telefono_de_cita(bigint) to authenticated;
