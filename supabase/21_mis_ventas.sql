-- 15-dic-2026: "Ventas" para asesores muestra solo sus propias ventas
create or replace function buscar_ventas(
  p_desde date, p_hasta date, p_ubicacion int default null, p_asesor uuid default null,
  p_tipo text default null, p_estatus text default null, p_texto text default null,
  p_limite int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; t text := nullif(trim(coalesce(p_texto,'')), '');
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  -- Asesores y gerentes ven solo sus propias ventas; administración ve todo
  if not es_admin() then p_asesor := mi_usuario(); end if;
  with f as (
    select v.* from ventas v
    left join clientes c on c.id = v.cliente_id
    where (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
      and (p_ubicacion is null or v.ubicacion_id = p_ubicacion)
      and (p_tipo is null or v.tipo::text = p_tipo)
      and (p_estatus is null or v.estatus::text = p_estatus)
      and (p_asesor is null or exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = p_asesor))
      and (t is null or v.codigo ilike '%' || t || '%' or v.cliente_nombre ilike '%' || t || '%'
           or c.nombre ilike '%' || t || '%' or c.telefono ilike '%' || t || '%' or v.comentarios ilike '%' || t || '%'
           or exists (select 1 from venta_items vi join productos p on p.id = vi.producto_id
                      where vi.venta_id = v.id and p.nombre ilike '%' || t || '%'))
  )
  select jsonb_build_object(
    'resumen', (select jsonb_build_object(
        'tickets', count(*),
        'ventas', count(*) filter (where tipo = 'venta' and estatus <> 'cancelada'),
        'apartados', count(*) filter (where tipo = 'apartado' and estatus <> 'cancelada'),
        'canceladas', count(*) filter (where estatus = 'cancelada'),
        'total', coalesce(sum(total) filter (where estatus <> 'cancelada'), 0),
        'pagado', coalesce(sum(pagado), 0),
        'por_cobrar', coalesce(sum(total - pagado) filter (where tipo = 'apartado' and estatus = 'abierta'), 0)) from f),
    'filas', (select coalesce(jsonb_agg(x order by x.fecha desc, x.id desc), '[]') from (
        select f.id, f.codigo, f.fecha, f.tipo, f.estatus, f.total, f.pagado,
               coalesce(c.nombre, f.cliente_nombre) as cliente_nombre, c.telefono, f.comentarios,
               jsonb_build_object('nombre', u.nombre) as ubicaciones,
               (select string_agg(us.nombre, ', ' order by va.porcentaje desc) from venta_asesores va join usuarios us on us.id = va.usuario_id where va.venta_id = f.id) as asesores,
               (f.masterpos_id is not null) as de_masterpos
        from f join ubicaciones u on u.id = f.ubicacion_id left join clientes c on c.id = f.cliente_id
        order by f.fecha desc, f.id desc limit p_limite offset p_offset) x)
  ) into r;
  return r;
end $$;
grant execute on function buscar_ventas(date, date, int, uuid, text, text, text, int, int) to authenticated;
