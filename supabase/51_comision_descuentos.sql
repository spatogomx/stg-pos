-- STG POS · Migración 51 (24-dic-2026): descuentos en la base de comisión
-- 1) Venta debajo del mínimo: lo que faltó para el mínimo se resta de la base.
--    Ej.: mínimo $5,000, cobró $4,500 (faltaron $500) → la comisión se calcula sobre $4,000, en la escala que corresponda.
-- 2) Meses sin intereses: si se cobró a MSI y el extra sobre el mínimo no alcanzó a cubrir la comisión del banco,
--    se descuenta el % que administración (Yuval) ponga para ese plazo. En 0% no se descuenta nada.
-- Se aplica proporcional a cada pago (apartados incluidos) y según el % de cada asesor. Las ventas de MasterPOS no cambian.
set search_path = public;

insert into config (clave, valor) values ('comision_desc_msi', '{"3":0,"6":0,"9":0,"12":0,"18":0,"24":0}'::jsonb) on conflict (clave) do nothing;

-- Detalle del descuento de una venta (para la nómina y para explicarlo)
create or replace function comision_descuento(p_venta bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v record; v_min numeric; v_bajo numeric; v_costo numeric; v_plazo int; v_pct numeric := 0; v_desc numeric;
begin
  select id, total, masterpos_id, estatus into v from ventas where id = p_venta;
  if v.id is null or v.masterpos_id is not null or coalesce(v.total, 0) <= 0 then return null; end if;
  select coalesce(sum(vi.precio_minimo * vi.cantidad), 0) into v_min from venta_items vi where vi.venta_id = p_venta;
  v_bajo := greatest(v_min - v.total, 0);
  -- Lo que cobra el banco por los MSI de esta venta
  select coalesce(sum(p.monto * coalesce(t.tasa, 0)), 0), max(p.msi) into v_costo, v_plazo
    from pagos p left join pl_tasas t on t.terminal = p.terminal and t.msi = p.msi
   where p.venta_id = p_venta and coalesce(p.msi, 0) > 0 and p.monto > 0;
  if v_plazo is not null and (v.total - v_min) < v_costo then
    v_pct := coalesce((select (valor ->> v_plazo::text)::numeric from config where clave = 'comision_desc_msi'), 0);
  end if;
  v_desc := least(v_bajo + v.total * v_pct / 100, v.total);
  if v_desc <= 0 then return null; end if;
  return jsonb_build_object('total', v.total, 'minimo', v_min, 'bajo_minimo', v_bajo, 'msi', v_plazo, 'costo_msi', round(v_costo, 2),
                            'pct_msi', v_pct, 'descuento', round(v_desc, 2), 'factor', (v.total - v_desc) / v.total);
end $$;
revoke all on function comision_descuento(bigint) from public, anon, authenticated;

-- Factor que se aplica a lo cobrado de esa venta (1 = sin descuento)
create or replace function comision_factor(p_venta bigint) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((comision_descuento(p_venta) ->> 'factor')::numeric, 1)
$$;
revoke all on function comision_factor(bigint) from public, anon, authenticated;

-- Cálculo de comisiones: igual que antes, con lo cobrado de cada venta multiplicado por su factor
create or replace function calcular_comisiones(p_desde date, p_hasta date)
returns table (usuario_id uuid, nombre text, nivel text, esquema esquema_comision, sucursal text, periodo date,
               venta_con_iva numeric, porcentaje numeric, base_comision numeric, comision numeric)
language sql stable security definer set search_path = public as $$
with pg as (
  select pg.*, comision_factor(pg.venta_id) as factor
  from pagos pg
  where pg.metodo <> 'migracion'
    and (pg.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
),
cobrado as (
  select va.usuario_id, pg.ubicacion_id, ub.nombre as sucursal, ub.tipo,
         (pg.fecha at time zone 'America/Mexico_City')::date as dia,
         pg.monto * pg.factor * va.porcentaje / 100 as monto
  from pg
  join venta_asesores va on va.venta_id = pg.venta_id
  join ubicaciones ub on ub.id = pg.ubicacion_id
),
base as (
  select c.*, u.nombre, coalesce(nullif(u.nivel,''),'N1') as nivel, u.esquema,
         case when c.tipo <> 'tienda' then 1.0
              when u.esquema = 'hibrido_medio_iva' then 1.08
              else 1.16 end as divisor,
         case when u.esquema = 'especial_semanal' then 'especial_semanal'
              when u.esquema = 'tienda_semanal' and c.tipo = 'tienda' then 'tienda_semanal'
              else 'islas_diario' end as escala
  from cobrado c join usuarios u on u.id = c.usuario_id
),
grupos as (
  select usuario_id, nombre, nivel, esquema, escala, 'Todas'::text as sucursal,
         date_trunc('week', dia)::date as periodo, sum(monto) as venta, sum(monto / divisor) as base_c
  from base where escala = 'especial_semanal'
  group by 1,2,3,4,5,6,7
  union all
  select usuario_id, nombre, nivel, esquema, escala, sucursal,
         date_trunc('week', dia)::date, sum(monto), sum(monto / divisor)
  from base where escala = 'tienda_semanal'
  group by 1,2,3,4,5,6,7
  union all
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

-- Ventas con descuento en la semana, por asesor (para que la nómina lo explique)
create or replace function descuentos_comision(p_desde date, p_hasta date)
returns table (usuario_id uuid, venta_id bigint, codigo text, fecha date, sucursal text, total numeric, minimo numeric,
               bajo_minimo numeric, msi int, pct_msi numeric, descuento numeric, porcentaje numeric, cobrado numeric, quitado numeric)
language sql stable security definer set search_path = public as $$
  with p as (
    select pg.venta_id, sum(pg.monto) as cobrado from pagos pg
     where pg.metodo <> 'migracion' and (pg.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
     group by pg.venta_id),
  d as (select p.venta_id, p.cobrado, comision_descuento(p.venta_id) as x from p)
  select va.usuario_id, v.id, v.codigo, (v.fecha at time zone 'America/Mexico_City')::date, ub.nombre, v.total,
         (d.x->>'minimo')::numeric, (d.x->>'bajo_minimo')::numeric, (d.x->>'msi')::int, (d.x->>'pct_msi')::numeric, (d.x->>'descuento')::numeric,
         va.porcentaje, round(d.cobrado * va.porcentaje / 100, 2),
         round(d.cobrado * (1 - (d.x->>'factor')::numeric) * va.porcentaje / 100, 2)
  from d join ventas v on v.id = d.venta_id join ubicaciones ub on ub.id = v.ubicacion_id
  join venta_asesores va on va.venta_id = v.id
  where d.x is not null
$$;
revoke all on function descuentos_comision(date, date) from public, anon, authenticated;

-- La nómina trae la lista de descuentos de cada persona
do $$ declare d text; n text; begin
  d := pg_get_functiondef('calcular_nomina(date)'::regprocedure);
  if position('descuentos_comision' in d) = 0 then
    n := replace(d, '  ids as (select usuario_id from com',
      '  des as (select usuario_id, jsonb_agg(jsonb_build_object(''codigo'', codigo, ''fecha'', fecha, ''sucursal'', sucursal, ''total'', total, ''minimo'', minimo,
           ''bajo_minimo'', bajo_minimo, ''msi'', msi, ''pct_msi'', pct_msi, ''porcentaje'', porcentaje, ''cobrado'', cobrado, ''quitado'', quitado) order by fecha) as lista,
           sum(quitado) as quitado from descuentos_comision(p_lunes, p_lunes + 6) group by usuario_id),
  ids as (select usuario_id from com');
    n := replace(n, 'coalesce(com.detalle,''[]'') as detalle', 'coalesce(com.detalle,''[]'') as detalle, coalesce(des.lista,''[]'') as descuentos, round(coalesce(des.quitado,0),2) as venta_quitada');
    n := replace(n, '    left join aju on aju.usuario_id = ids.usuario_id) x', '    left join aju on aju.usuario_id = ids.usuario_id
    left join des on des.usuario_id = ids.usuario_id) x');
    if position('des.lista' in n) = 0 or position('left join des' in n) = 0 then raise exception 'No se pudo ajustar calcular_nomina'; end if;
    execute n;
  end if;
end $$;

-- Configuración de los % por plazo (solo administración)
create or replace function comision_msi_config(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  if p is not null then
    for k in select jsonb_object_keys(p) loop
      if k not in ('3','6','9','12','18','24') or (p->>k)::numeric not between 0 and 100 then raise exception 'Porcentaje inválido'; end if;
    end loop;
    insert into config (clave, valor) values ('comision_desc_msi', p) on conflict (clave) do update set valor = excluded.valor;
    perform anotar('comision_desc_msi', null, null, p);
  end if;
  return (select valor from config where clave = 'comision_desc_msi');
end $$;
grant execute on function comision_msi_config(jsonb) to authenticated;

select 'listo' as migracion_51;
