-- STG POS · Migración 05 (11-dic-2026): la comisión depende de DÓNDE se vendió.
--  · Isla: escala diaria de islas sobre el TOTAL con IVA (no se descuenta IVA).
--  · Tienda, fijos de tienda: escala semanal de tienda sobre venta ÷1.16.
--  · Tienda, Brandon y LeoM (híbrido): escala diaria de islas sobre ÷1.08.
--  · Tienda, cualquier otro asesor: escala diaria de islas sobre ÷1.16.
--  · Especial (Alan): escala semanal sumando todas las sucursales; en isla sobre total, en tienda ÷1.16.
-- El tramo siempre se mide con la venta con IVA.

drop function if exists comisiones(date, date);

create or replace function comisiones(p_desde date, p_hasta date)
returns table (usuario_id uuid, nombre text, nivel text, esquema esquema_comision, sucursal text, periodo date,
               venta_con_iva numeric, porcentaje numeric, base_comision numeric, comision numeric)
language sql stable security definer set search_path = public as $$
with cobrado as (
  select va.usuario_id, pg.ubicacion_id, ub.nombre as sucursal, ub.tipo,
         (pg.fecha at time zone 'America/Mexico_City')::date as dia,
         pg.monto * va.porcentaje / 100 as monto
  from pagos pg
  join venta_asesores va on va.venta_id = pg.venta_id
  join ubicaciones ub on ub.id = pg.ubicacion_id
  where pg.metodo <> 'migracion'
    and (pg.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
),
base as (
  select c.*, u.nombre, coalesce(nullif(u.nivel,''),'N1') as nivel, u.esquema,
         -- divisor de IVA según sucursal y esquema
         case when c.tipo <> 'tienda' then 1.0
              when u.esquema = 'hibrido_medio_iva' then 1.08
              else 1.16 end as divisor,
         -- qué escala aplica
         case when u.esquema = 'especial_semanal' then 'especial_semanal'
              when u.esquema = 'tienda_semanal' and c.tipo = 'tienda' then 'tienda_semanal'
              else 'islas_diario' end as escala
  from cobrado c join usuarios u on u.id = c.usuario_id
),
grupos as (
  -- Especial: semana completa, todas las sucursales juntas
  select usuario_id, nombre, nivel, esquema, escala, 'Todas'::text as sucursal,
         date_trunc('week', dia)::date as periodo, sum(monto) as venta, sum(monto / divisor) as base_c
  from base where escala = 'especial_semanal'
  group by 1,2,3,4,5,6,7
  union all
  -- Fijos de tienda: semana por tienda
  select usuario_id, nombre, nivel, esquema, escala, sucursal,
         date_trunc('week', dia)::date, sum(monto), sum(monto / divisor)
  from base where escala = 'tienda_semanal'
  group by 1,2,3,4,5,6,7
  union all
  -- Escala diaria de islas: día por sucursal
  select usuario_id, nombre, nivel, esquema, escala, sucursal,
         dia, sum(monto), sum(monto / divisor)
  from base where escala = 'islas_diario'
  group by 1,2,3,4,5,6,7
)
select g.usuario_id, g.nombre, g.nivel, g.esquema, g.sucursal, g.periodo,
       round(g.venta, 2), t.porcentaje, round(g.base_c, 2), round(g.base_c * t.porcentaje / 100, 2)
from grupos g
left join lateral (
  select ct.porcentaje from comision_tramos ct
  where ct.esquema = g.escala::esquema_comision
    and ct.nivel = case when g.escala = 'especial_semanal' then 'ESP' else g.nivel end
    and ct.desde <= g.venta
  order by ct.desde desc limit 1
) t on true
order by g.nombre, g.periodo, g.sucursal
$$;

grant execute on function comisiones(date, date) to authenticated;
