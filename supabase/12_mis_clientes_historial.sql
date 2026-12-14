-- STG POS · Migración 12 (14-dic-2026): Mi STG — clientes con fecha de primera compra e historial de compras
drop function if exists mis_clientes();
create or replace function mis_clientes()
returns table (cliente_id int, nombre text, telefono text, compras bigint, total_comprado numeric,
               primera_compra timestamptz, ultima_compra timestamptz, saldo_apartados numeric)
language sql stable security definer set search_path = public as $$
  select c.id, c.nombre, c.telefono, count(distinct v.id), round(sum(v.total * va.porcentaje / 100), 2),
         min(v.fecha), max(v.fecha),
         coalesce(sum(v.total - v.pagado) filter (where v.tipo = 'apartado' and v.estatus = 'abierta'), 0)
  from venta_asesores va
  join ventas v on v.id = va.venta_id
  join clientes c on c.id = v.cliente_id
  where va.usuario_id = mi_usuario()
  group by c.id, c.nombre, c.telefono
  order by max(v.fecha) desc
$$;

-- Historial de compras de un cliente: lo ve el asesor que le ha vendido, o gerente/admin
create or replace function historial_cliente(p_cliente int)
returns table (venta_id bigint, codigo text, fecha timestamptz, sucursal text, tipo tipo_venta, estatus estatus_venta,
               total numeric, pagado numeric, productos text, mia boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if not es_gerente() and not exists (
    select 1 from venta_asesores va join ventas v on v.id = va.venta_id
    where v.cliente_id = p_cliente and va.usuario_id = mi_usuario()) then
    raise exception 'Solo puedes ver el historial de tus clientes';
  end if;
  return query
  select v.id, v.codigo, v.fecha, u.nombre, v.tipo, v.estatus, v.total, v.pagado,
         (select string_agg(vi.cantidad || ' × ' || p.nombre, ', ' order by p.nombre)
            from venta_items vi join productos p on p.id = vi.producto_id where vi.venta_id = v.id),
         exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = mi_usuario())
  from ventas v join ubicaciones u on u.id = v.ubicacion_id
  where v.cliente_id = p_cliente
  order by v.fecha desc;
end $$;

grant execute on function mis_clientes(), historial_cliente(int) to authenticated;

-- Permitir volver a abrir una sucursal el mismo día después de cerrarla (pruebas o reapertura)
alter table turnos drop constraint if exists turnos_ubicacion_id_fecha_key;
