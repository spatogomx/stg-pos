-- 63: Recibos para seguimiento (30-dic-2026, pedido de Tom para Sandra)
-- Todas las ventas y apartados de todas las sucursales, con lo necesario para dar seguimiento.
-- Lo ven administración, operaciones y la gerente de call center. Sin costos.
create or replace function recibos_seguimiento(p_desde date, p_hasta date, p_ubic int default null,
  p_q text default null, p_tipo text default null, p_solo_saldo boolean default false)
returns table (id bigint, codigo text, fecha timestamptz, sucursal text, tipo text, estatus text,
  total numeric, pagado numeric, saldo numeric, cliente_id int, cliente text, telefono text,
  productos text, asesores text, comentarios text, fecha_limite date, origen text)
language plpgsql stable security definer set search_path = public as $$
declare v_q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if coalesce(mi_rol(), '') not in ('admin', 'operaciones', 'cc_gerente') then
    raise exception 'No tienes acceso a esta vista';
  end if;
  return query
  select v.id, v.codigo, v.fecha, u.nombre, v.tipo::text, v.estatus::text,
         v.total, v.pagado, greatest(v.total - v.pagado, 0),
         v.cliente_id, coalesce(c.nombre, v.cliente_nombre), c.telefono,
         (select string_agg(vi.cantidad || ' × ' || p.nombre, ', ' order by p.nombre)
            from venta_items vi join productos p on p.id = vi.producto_id where vi.venta_id = v.id),
         (select string_agg(us.nombre, ', ' order by us.nombre)
            from venta_asesores va join usuarios us on us.id = va.usuario_id where va.venta_id = v.id),
         v.comentarios, v.fecha_limite,
         case when v.masterpos_id is not null then 'MasterPOS' else 'POS' end
  from ventas v
  join ubicaciones u on u.id = v.ubicacion_id
  left join clientes c on c.id = v.cliente_id
  where (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
    and (p_ubic is null or v.ubicacion_id = p_ubic)
    and (p_tipo is null or v.tipo::text = p_tipo)
    and (not p_solo_saldo or (v.tipo = 'apartado' and v.estatus = 'abierta' and v.total > v.pagado))
    and (v_q is null or v.codigo ilike '%' || v_q || '%'
         or coalesce(c.nombre, v.cliente_nombre, '') ilike '%' || v_q || '%'
         or coalesce(c.telefono, '') like '%' || regexp_replace(v_q, '\D', '', 'g') || '%' and length(regexp_replace(v_q, '\D', '', 'g')) >= 4)
  order by v.fecha desc
  limit 3000;
end $$;
grant execute on function recibos_seguimiento(date, date, int, text, text, boolean) to authenticated;

select 'RECIBOS PARA SEGUIMIENTO: LISTO' as resultado;
