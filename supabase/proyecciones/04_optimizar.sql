-- Proyecciones más rápidas (15-dic-2026): mismas cifras, sin cálculos repetidos
set search_path = inventario, public;

create index if not exists conteos_suc_sku_fecha on inventario.inventario_conteos (sucursal, sku, fecha_corte desc);
create index if not exists movimientos_suc_sku_fecha on inventario.movimientos (sucursal, sku, fecha);

-- Stock actual: una sola pasada por los movimientos (antes se recalculaba por cada SKU-sucursal)
create or replace view inventario.v_stock_actual as
with ultimo as (
  select distinct on (sucursal, sku) sucursal, sku, fecha_corte, stock
  from inventario.inventario_conteos order by sucursal, sku, fecha_corte desc
),
mov as (
  select m.sucursal, m.sku, m.fecha, inventario.signo_stock(m.tipo) * m.cantidad as q
  from inventario.movimientos m where m.origen <> 'masterpos_agregado'
),
llaves as (
  select sucursal, sku from ultimo
  union select sucursal, sku from mov
),
suma as (
  select k.sucursal, k.sku,
         sum(mv.q) filter (where mv.fecha > coalesce(u.fecha_corte, date '1900-01-01')) as q
  from llaves k
  left join ultimo u on u.sucursal = k.sucursal and u.sku = k.sku
  left join mov mv on mv.sucursal = k.sucursal and mv.sku = k.sku
  group by k.sucursal, k.sku
)
select s.sucursal, s.sku, coalesce(u.stock,0) + coalesce(s.q,0) as stock, u.fecha_corte as ultimo_conteo
from suma s left join ultimo u on u.sucursal = s.sucursal and u.sku = s.sku;

-- Detalle SKU-sucursal: el stock se calcula una vez
create or replace view inventario.v_detalle_sku_sucursal as
with stk as materialized (select * from inventario.v_stock_actual),
mov as (
  select sku, sucursal,
         sum(cantidad_ventana) filter (where tipo = 'venta')      as vendidas,
         sum(cantidad_ventana) filter (where tipo = 'devolucion') as devueltas,
         sum(cantidad_ventana) filter (where tipo in ('tester','regalo')) as testers
  from inventario.v_movimientos_ventana group by sku, sucursal
),
llaves as (
  select sku, sucursal from mov
  union
  select s.sku, s.sucursal from stk s join inventario.sucursales u on u.nombre = s.sucursal
   where u.tipo = 'tienda' and s.stock <> 0
),
calc as (
  select k.sku, p.nombre as producto, k.sucursal,
         coalesce(m.vendidas,0) - coalesce(m.devueltas,0) as unidades_vendidas,
         coalesce(m.testers,0) as testers,
         (coalesce(m.vendidas,0) - coalesce(m.devueltas,0) + coalesce(m.testers,0)) / pc.semanas_ventana as demanda_semanal,
         coalesce(s.stock,0) as stock_piso,
         r.nivel_riesgo, pc.umbral_riesgo_sem, pc.umbral_sobrestock_sem, pc.demanda_minima_sem
  from llaves k
  join inventario.sucursales u on u.nombre = k.sucursal and u.tipo = 'tienda'
  join inventario.productos p on p.sku = k.sku
  left join mov m on m.sku = k.sku and m.sucursal = k.sucursal
  left join stk s on s.sku = k.sku and s.sucursal = k.sucursal
  left join inventario.v_riesgo_producto r on r.sku = k.sku
  cross join inventario.v_parametros_calc pc
),
est as (
  select c.*,
         case when c.demanda_semanal = 0 then null else c.stock_piso / c.demanda_semanal end as semanas_cobertura,
         case when c.demanda_semanal = 0 and c.stock_piso = 0 then '-'
              when c.demanda_semanal = 0 then 'Sin rotación'
              when c.demanda_semanal < c.demanda_minima_sem then
                   case when c.stock_piso = 0 then 'Esporádico sin stock' else 'Esporádico' end
              when c.stock_piso = 0 then 'SIN STOCK'
              when c.stock_piso / c.demanda_semanal < c.umbral_riesgo_sem then 'Riesgo'
              when c.stock_piso / c.demanda_semanal > c.umbral_sobrestock_sem then 'Sobrestock'
              else 'OK' end as estatus
  from calc c
)
select sku, producto, sucursal, unidades_vendidas, testers,
       round(demanda_semanal, 3) as demanda_semanal, stock_piso,
       round(semanas_cobertura, 1) as semanas_cobertura, estatus, nivel_riesgo,
       case when estatus in ('SIN STOCK','Riesgo') then
              case when left(nivel_riesgo,4) = 'Alto' then 'ALTA — atender ya'
                   when left(nivel_riesgo,4) = 'Bajo' then 'Baja — el proveedor la resuelve'
                   when left(nivel_riesgo,11) = 'Sin colchón' then 'N/A — surtido directo a sucursal'
                   else 'Normal' end
            else '-' end as prioridad
from est;

-- Resumen: cada vista se calcula una sola vez
create or replace view inventario.v_resumen as
with d as materialized (select estatus, prioridad from inventario.v_detalle_sku_sucursal),
b as materialized (select pedido_sugerido, valor_pedido, valor_inventario, valor_excedente from inventario.v_bodega_colchon)
select
  (select count(*) from d where estatus = 'SIN STOCK')            as sku_sucursal_sin_stock,
  (select count(*) from d where estatus = 'Riesgo')               as sku_sucursal_en_riesgo,
  (select count(*) from d where prioridad = 'ALTA — atender ya')  as prioridad_alta,
  (select count(*) from b where pedido_sugerido > 0)              as skus_por_pedir,
  (select coalesce(sum(valor_pedido),0) from b)                   as valor_pedido_sugerido,
  (select coalesce(sum(valor_inventario),0) from b)               as valor_inventario,
  (select coalesce(sum(valor_excedente),0) from b)                as valor_excedente,
  (select count(*) from inventario.v_cuadre)                      as alertas_cuadre,
  (select inicio from inventario.v_parametros_calc) as ventana_inicio,
  (select fin from inventario.v_parametros_calc)    as ventana_fin,
  (select factor from inventario.v_factor_temporada) as factor_temporada;

grant select on all tables in schema inventario to service_role;
notify pgrst, 'reload schema';
