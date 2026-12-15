-- 15-dic-2026: metas por sucursal en vivo (meta del día, avance, ranking y alerta a las 2 pm)
set search_path = public;

create table if not exists metas_sucursal (
  ubicacion_id int not null references ubicaciones,
  mes date not null,                       -- primer día del mes
  meta numeric(12,2) not null check (meta >= 0),
  actualizado timestamptz default now(),
  primary key (ubicacion_id, mes)
);
alter table metas_sucursal enable row level security;
drop policy if exists "metas sucursal ver" on metas_sucursal;
create policy "metas sucursal ver" on metas_sucursal for select to authenticated using (true);
drop policy if exists "metas sucursal admin" on metas_sucursal;
create policy "metas sucursal admin" on metas_sucursal for all to authenticated using (es_admin()) with check (es_admin());

insert into config (clave, valor) values ('alerta_meta_pct', '35'::jsonb) on conflict (clave) do nothing;

-- Meta del día = meta del mes repartida según lo que normalmente vende cada día de la semana (últimas 12 semanas)
create or replace function meta_dia(p_ubic int, p_dia date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare v_mes date := date_trunc('month', p_dia)::date; v_meta numeric; v_total_peso numeric; v_peso numeric;
begin
  select meta into v_meta from metas_sucursal where ubicacion_id = p_ubic and mes = v_mes;
  if v_meta is null then return null; end if;
  with hist as (
    select extract(isodow from (fecha at time zone 'America/Mexico_City'))::int as dow, sum(monto) as total
    from pagos where ubicacion_id = p_ubic and fecha >= now() - interval '84 days' group by 1),
  pesos as (select d.dow, coalesce(h.total, 0) + 1 as peso from generate_series(1,7) d(dow) left join hist h on h.dow = d.dow),
  dias as (select extract(isodow from g)::int as dow from generate_series(v_mes, (v_mes + interval '1 month - 1 day')::date, interval '1 day') g)
  select (select sum(p.peso) from dias join pesos p using (dow)),
         (select peso from pesos where dow = extract(isodow from p_dia)::int)
    into v_total_peso, v_peso;
  return round(v_meta * v_peso / nullif(v_total_peso, 0), 2);
end $$;

-- Lo que ve la caja: su meta de hoy y del mes, y el ranking de sucursales por % de avance del día
create or replace function metas_en_vivo(p_ubic int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_hoy date := (now() at time zone 'America/Mexico_City')::date; v_mes date := date_trunc('month', (now() at time zone 'America/Mexico_City'))::date;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  return (
    with ub as (select id, nombre from ubicaciones where activa and tipo <> 'bodega'),
    v as (select ub.id, ub.nombre, meta_dia(ub.id, v_hoy) as meta_hoy,
                 (select meta from metas_sucursal m where m.ubicacion_id = ub.id and m.mes = v_mes) as meta_mes,
                 (select coalesce(sum(monto),0) from pagos p where p.ubicacion_id = ub.id and (p.fecha at time zone 'America/Mexico_City')::date = v_hoy) as hoy,
                 (select coalesce(sum(monto),0) from pagos p where p.ubicacion_id = ub.id and (p.fecha at time zone 'America/Mexico_City')::date between v_mes and v_hoy) as mes
          from ub)
    select jsonb_build_object(
      'hoy', v_hoy,
      'mia', (select to_jsonb(v) from v where id = p_ubic),
      'ranking', (select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'pct', round(100 * hoy / nullif(meta_hoy,0), 1),
                    'pct_mes', round(100 * mes / nullif(meta_mes,0), 1)) || case when es_gerente() or id = p_ubic then jsonb_build_object('hoy', hoy, 'meta_hoy', meta_hoy) else '{}'::jsonb end
                    order by hoy / nullif(meta_hoy,0) desc nulls last), '[]') from v where meta_hoy is not null)
    ));
end $$;
grant execute on function metas_en_vivo(int) to authenticated;
revoke execute on function meta_dia(int, date) from public, anon;
grant execute on function meta_dia(int, date) to authenticated;
