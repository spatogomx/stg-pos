-- 15-dic-2026: pantalla "Ventas" (historial completo tipo MasterPOS) y comparativos entre periodos
create index if not exists ventas_fecha on ventas (fecha);
create index if not exists ventas_ubic_fecha on ventas (ubicacion_id, fecha);
create index if not exists venta_items_venta on venta_items (venta_id);
create index if not exists venta_asesores_usuario on venta_asesores (usuario_id);

-- Lista de ventas con filtros, paginada, con totales del filtro
create or replace function buscar_ventas(
  p_desde date, p_hasta date, p_ubicacion int default null, p_asesor uuid default null,
  p_tipo text default null, p_estatus text default null, p_texto text default null,
  p_limite int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; t text := nullif(trim(coalesce(p_texto,'')), '');
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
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

-- Comparativo de dos periodos: total cobrado por sucursal, por asesor y productos vendidos
create or replace function comparar_ventas(a_desde date, a_hasta date, b_desde date, b_hasta date, p_zona text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  with ub as (select id, nombre from ubicaciones where tipo <> 'bodega' and (p_zona is null or zona = p_zona)),
  pg as (select p.*, (p.fecha at time zone 'America/Mexico_City')::date as dia,
                case when (p.fecha at time zone 'America/Mexico_City')::date between a_desde and a_hasta then 'a'
                     when (p.fecha at time zone 'America/Mexico_City')::date between b_desde and b_hasta then 'b' end as per
         from pagos p
         where p.ubicacion_id in (select id from ub)
           and ((p.fecha at time zone 'America/Mexico_City')::date between a_desde and a_hasta
             or (p.fecha at time zone 'America/Mexico_City')::date between b_desde and b_hasta)),
  vt as (select v.id, case when (v.fecha at time zone 'America/Mexico_City')::date between a_desde and a_hasta then 'a' else 'b' end as per
         from ventas v where v.ubicacion_id in (select id from ub) and v.estatus <> 'cancelada'
           and ((v.fecha at time zone 'America/Mexico_City')::date between a_desde and a_hasta
             or (v.fecha at time zone 'America/Mexico_City')::date between b_desde and b_hasta))
  select jsonb_build_object(
    'totales', (select jsonb_build_object(
        'a', coalesce(sum(monto) filter (where per = 'a'),0), 'b', coalesce(sum(monto) filter (where per = 'b'),0),
        'tickets_a', count(distinct venta_id) filter (where per = 'a'), 'tickets_b', count(distinct venta_id) filter (where per = 'b')) from pg),
    'por_sucursal', (select coalesce(jsonb_agg(x order by x.a desc, x.b desc), '[]') from (
        select ub.nombre, coalesce(sum(pg.monto) filter (where pg.per = 'a'),0) as a, coalesce(sum(pg.monto) filter (where pg.per = 'b'),0) as b,
               count(distinct pg.venta_id) filter (where pg.per = 'a') as tickets_a, count(distinct pg.venta_id) filter (where pg.per = 'b') as tickets_b
        from pg join ub on ub.id = pg.ubicacion_id group by ub.nombre) x),
    'por_asesor', (select coalesce(jsonb_agg(x order by x.a desc, x.b desc), '[]') from (
        select u.nombre, round(coalesce(sum(pg.monto * va.porcentaje / 100) filter (where pg.per = 'a'),0),2) as a,
               round(coalesce(sum(pg.monto * va.porcentaje / 100) filter (where pg.per = 'b'),0),2) as b
        from pg join venta_asesores va on va.venta_id = pg.venta_id join usuarios u on u.id = va.usuario_id group by u.nombre) x),
    'por_producto', (select coalesce(jsonb_agg(x order by x.importe_a desc, x.importe_b desc), '[]') from (
        select p.nombre, coalesce(sum(vi.cantidad) filter (where vt.per = 'a'),0) as piezas_a, coalesce(sum(vi.cantidad) filter (where vt.per = 'b'),0) as piezas_b,
               coalesce(sum(vi.cantidad * vi.precio_unitario) filter (where vt.per = 'a'),0) as importe_a,
               coalesce(sum(vi.cantidad * vi.precio_unitario) filter (where vt.per = 'b'),0) as importe_b
        from vt join venta_items vi on vi.venta_id = vt.id join productos p on p.id = vi.producto_id
        group by p.nombre order by 4 desc, 5 desc limit 40) x)
  ) into r;
  return r;
end $$;
grant execute on function comparar_ventas(date, date, date, date, text) to authenticated;
