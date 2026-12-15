-- 15-dic-2026: el dashboard incluye la venta histórica de MasterPOS y agrega histórico/crecimiento
create index if not exists pagos_fecha on pagos (fecha);
create index if not exists pagos_ubic_fecha on pagos (ubicacion_id, fecha);

create or replace function dashboard(p_desde date, p_hasta date, p_zona text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r jsonb; v_mes_ini date := date_trunc('month', p_hasta)::date; v_anio_ini date := date_trunc('year', p_hasta)::date;
begin
  if not es_admin() then raise exception 'Solo administradores'; end if;
  with ub as (select id, nombre, zona, activa from ubicaciones where tipo <> 'bodega' and (p_zona is null or zona = p_zona)),
  pg as (select p.*, (p.fecha at time zone 'America/Mexico_City')::date as dia from pagos p where p.ubicacion_id in (select id from ub)),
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
        from ub left join pg on pg.ubicacion_id = ub.id and pg.dia between p_desde and p_hasta group by ub.nombre, ub.zona, ub.activa
        having ub.activa or coalesce(sum(pg.monto),0) <> 0) x),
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

-- Histórico de venta (cobrado) por año, mes y sucursal. Incluye MasterPOS desde 2016.
create or replace function historico_ventas(p_zona text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'Solo administradores'; end if;
  with ub as (select id, nombre from ubicaciones where tipo <> 'bodega' and (p_zona is null or zona = p_zona)),
  pg as (select p.ubicacion_id, p.venta_id, p.monto, (p.fecha at time zone 'America/Mexico_City')::date as dia
         from pagos p where p.ubicacion_id in (select id from ub)),
  m as (select extract(year from dia)::int as anio, extract(month from dia)::int as mes,
               sum(monto) as total, count(distinct venta_id) as tickets
        from pg group by 1, 2)
  select jsonb_build_object(
    'mensual', (select coalesce(jsonb_agg(m order by anio, mes), '[]') from m),
    'sucursal_anual', (select coalesce(jsonb_agg(x order by x.anio, x.total desc), '[]') from (
        select ub.nombre as sucursal, extract(year from pg.dia)::int as anio, sum(pg.monto) as total
        from pg join ub on ub.id = pg.ubicacion_id group by 1, 2) x),
    'hasta', (select max(dia) from pg),
    'comparables', (select jsonb_build_object(
        'anio_actual', coalesce(sum(monto) filter (where dia between date_trunc('year', h)::date and h),0),
        'anio_anterior', coalesce(sum(monto) filter (where dia between (date_trunc('year', h) - interval '1 year')::date and (h - interval '1 year')::date),0),
        'mes_actual', coalesce(sum(monto) filter (where dia between date_trunc('month', h)::date and h),0),
        'mes_anterior_anio', coalesce(sum(monto) filter (where dia between (date_trunc('month', h) - interval '1 year')::date and (h - interval '1 year')::date),0))
      from pg, (select coalesce(max(dia), current_date) as h from pg) hh)
  ) into r;
  return r;
end $$;
grant execute on function historico_ventas(text) to authenticated;
