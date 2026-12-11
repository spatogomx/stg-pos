-- STG POS · Migración 06 (11-dic-2026): "Mi mundo" — cada asesor ve solo sus comisiones, ventas y clientes.
-- Las comisiones de todos solo las ven los administradores.

drop function if exists comisiones(date, date);

-- Cálculo interno: nadie lo llama directo desde la app
create or replace function calcular_comisiones(p_desde date, p_hasta date)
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


revoke all on function calcular_comisiones(date, date) from public, anon, authenticated;

-- Todas las comisiones: solo administradores (para pagar nómina)
create or replace function comisiones(p_desde date, p_hasta date)
returns table (usuario_id uuid, nombre text, nivel text, esquema esquema_comision, sucursal text, periodo date,
               venta_con_iva numeric, porcentaje numeric, base_comision numeric, comision numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administradores pueden ver las comisiones de todos'; end if;
  return query select * from calcular_comisiones(p_desde, p_hasta);
end $$;

-- Mis comisiones: solo las del usuario con sesión
create or replace function mis_comisiones(p_desde date, p_hasta date)
returns table (usuario_id uuid, nombre text, nivel text, esquema esquema_comision, sucursal text, periodo date,
               venta_con_iva numeric, porcentaje numeric, base_comision numeric, comision numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  return query select * from calcular_comisiones(p_desde, p_hasta) c where c.usuario_id = mi_usuario();
end $$;

-- Mis ventas del periodo (mi parte de cada venta y lo cobrado)
create or replace function mis_ventas(p_desde date, p_hasta date)
returns table (venta_id bigint, codigo text, fecha timestamptz, sucursal text, tipo tipo_venta, estatus estatus_venta,
               cliente text, total numeric, pagado numeric, mi_porcentaje numeric, mi_parte numeric)
language sql stable security definer set search_path = public as $$
  select v.id, v.codigo, v.fecha, u.nombre, v.tipo, v.estatus, coalesce(c.nombre, v.cliente_nombre),
         v.total, v.pagado, va.porcentaje, round(v.total * va.porcentaje / 100, 2)
  from ventas v
  join venta_asesores va on va.venta_id = v.id and va.usuario_id = mi_usuario()
  join ubicaciones u on u.id = v.ubicacion_id
  left join clientes c on c.id = v.cliente_id
  where (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
  order by v.fecha desc
$$;

-- Mis clientes: a quienes les he vendido, con su última compra y saldo de apartados
create or replace function mis_clientes()
returns table (cliente_id int, nombre text, telefono text, compras bigint, total_comprado numeric,
               ultima_compra timestamptz, saldo_apartados numeric)
language sql stable security definer set search_path = public as $$
  select c.id, c.nombre, c.telefono, count(distinct v.id), round(sum(v.total * va.porcentaje / 100), 2),
         max(v.fecha), coalesce(sum(v.total - v.pagado) filter (where v.tipo = 'apartado' and v.estatus = 'abierta'), 0)
  from venta_asesores va
  join ventas v on v.id = va.venta_id
  join clientes c on c.id = v.cliente_id
  where va.usuario_id = mi_usuario()
  group by c.id, c.nombre, c.telefono
  order by max(v.fecha) desc
$$;

grant execute on function comisiones(date, date), mis_comisiones(date, date), mis_ventas(date, date), mis_clientes() to authenticated;
