-- STG POS · Migración 14 (14-dic-2026): ajustes de Tom
-- Zonas: solo "Tiendas" queda; las agrupaciones de islas se deciden después
update ubicaciones set zona = null where zona in ('Zona 1 - EDOMEX', 'Zona 3 - CDMX');

-- Teléfono de corporativo para faltantes en el conteo
insert into config values ('telefono_corporativo', '""') on conflict (clave) do nothing;

-- Conteo: el faltante ya no pide explicación escrita; se revisa con gerente o corporativo
create or replace function guardar_conteo(p_turno int, p_ubic int, p_momento text, p_conteo jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare r record; c jsonb; v_falt int := 0; v_oblig boolean;
begin
  select coalesce((valor::text)::boolean, true) into v_oblig from config where clave = 'conteo_obligatorio';
  if not coalesce(v_oblig, true) and jsonb_array_length(coalesce(p_conteo, '[]')) = 0 then return 0; end if;
  for r in select i.producto_id, i.cantidad, p.nombre from inventario i join productos p on p.id = i.producto_id
           where i.ubicacion_id = p_ubic and not p.es_paquete loop
    select x.value into c from jsonb_array_elements(coalesce(p_conteo,'[]')) x where (x.value->>'producto_id')::int = r.producto_id limit 1;
    if c is null or c->>'contado' is null or c->>'contado' = '' then
      raise exception 'Falta contar: %', r.nombre; end if;
    if (c->>'contado')::int < r.cantidad then v_falt := v_falt + 1; end if;
    insert into conteos_inventario (turno_id, ubicacion_id, momento, producto_id, sistema, contado, comentario, usuario_id, estatus)
    values (p_turno, p_ubic, p_momento, r.producto_id, r.cantidad, (c->>'contado')::int, nullif(trim(c->>'comentario'),''), mi_usuario(),
            case when (c->>'contado')::int = r.cantidad then 'sin_diferencia' else 'pendiente' end);
  end loop;
  return v_falt;
end $$;
revoke all on function guardar_conteo(int, int, text, jsonb) from public, anon, authenticated;

-- Clientes: todo el equipo puede buscar a cualquier cliente (para liquidar apartados); los asesores de cada venta solo los ve gerencia
create or replace function clientes_resumen(p_q text default null, p_orden text default 'ultima', p_limite int default 50, p_offset int default 0)
returns table (cliente_id int, nombre text, telefono text, email text, primera_compra timestamptz, ultima_compra timestamptz,
               compras bigint, total_comprado numeric, saldo_apartados numeric, asesores text, total_filas bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_q text := nullif(trim(coalesce(p_q, '')), ''); v_dig text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g'); v_ger boolean := es_gerente();
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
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

drop function if exists historial_cliente(int);
create or replace function historial_cliente(p_cliente int)
returns table (venta_id bigint, codigo text, fecha timestamptz, sucursal text, tipo tipo_venta, estatus estatus_venta,
               total numeric, pagado numeric, productos text, mia boolean, asesores text, comentarios text, items jsonb)
language plpgsql stable security definer set search_path = public as $$
declare v_ger boolean := es_gerente();
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  return query
  select v.id, v.codigo, v.fecha, u.nombre, v.tipo, v.estatus, v.total, v.pagado,
         (select string_agg(vi.cantidad || ' × ' || p.nombre, ', ' order by p.nombre)
            from venta_items vi join productos p on p.id = vi.producto_id where vi.venta_id = v.id),
         exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = mi_usuario()),
         case when v_ger then (select string_agg(us.nombre, ', ') from venta_asesores va join usuarios us on us.id = va.usuario_id where va.venta_id = v.id) end,
         v.comentarios,
         coalesce((select jsonb_agg(jsonb_build_object('n', p.nombre, 'q', vi.cantidad, 'p', vi.precio_unitario) order by vi.precio_unitario desc)
            from venta_items vi join productos p on p.id = vi.producto_id where vi.venta_id = v.id), '[]'::jsonb)
  from ventas v join ubicaciones u on u.id = v.ubicacion_id
  where v.cliente_id = p_cliente
  order by v.fecha desc;
end $$;
grant execute on function clientes_resumen(text, text, int, int), historial_cliente(int) to authenticated;

-- Citas de prueba: Juanita Pérez hoy a las 5 pm en cada sucursal (para practicar confirmar y marcar asistencia)
insert into citas (ubicacion_id, cabina, inicio, duracion_min, cliente_nombre, telefono, servicio, notas)
select u.id, 1, ((now() at time zone 'America/Mexico_City')::date + time '17:00') at time zone 'America/Mexico_City', 60,
       'Juanita Pérez (PRUEBA)', '5500000000', 'Facial de prueba', 'Cita de prueba para practicar. Se puede borrar.'
from ubicaciones u
where u.activa and u.tipo <> 'bodega'
  and not exists (select 1 from citas c where c.ubicacion_id = u.id and c.cliente_nombre = 'Juanita Pérez (PRUEBA)');
