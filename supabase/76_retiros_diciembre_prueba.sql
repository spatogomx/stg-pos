-- STG POS · Migración 76: diciembre de 2026 en la bitácora de retiros, en modo prueba
-- No toca la conciliación ni se mezcla con lo pendiente de enero.
set search_path = public;

alter table retiros drop constraint if exists retiros_dia_check;
alter table retiros add constraint retiros_dia_check check (dia >= date '2026-12-01');

-- Total de efectivo por día según el reporte del mes (pestaña EFECTIVO), para comparar contra lo capturado
create table if not exists retiros_efectivo_dia (dia date primary key, total numeric(12,2) not null);
alter table retiros_efectivo_dia enable row level security;
revoke all on retiros_efectivo_dia from anon, authenticated;

create or replace function retiros_sobres(p_desde date, p_hasta date)
returns table (dia date, ubicacion_id int, cerrado boolean, automatico boolean, monto_pos numeric, monto_manual numeric, monto numeric, divisas jsonb,
               estado text, por text, recibido numeric, nota text, hay_sobre boolean) language sql stable security definer set search_path = public as $$
  select s.*, (coalesce(s.monto, 0) > 0 or s.divisas is not null or s.estado <> 'en_sucursal') from (
    select coalesce(t.fecha, r.dia), coalesce(t.ubicacion_id, r.ubicacion_id), coalesce(t.cerrado, false), coalesce(t.automatico, false),
           t.monto as monto_pos, r.monto_manual,
           coalesce(r.monto_manual, t.monto) as monto,
           (select jsonb_object_agg(d.key, d.value) from jsonb_each_text(case when jsonb_typeof(t.divisas_contadas) = 'object' then t.divisas_contadas else '{}' end) d
             where t.cerrado and d.value ~ '^[0-9.]+$' and d.value::numeric > 0) as divisas,
           coalesce(r.estado, 'en_sucursal') as estado, r.por, r.recibido, r.nota
      from (
        -- Desde enero: lo que se guardó en el sobre al cerrar
        select x.fecha, x.ubicacion_id, x.cerrado is not null as cerrado, x.cierre_automatico as automatico, x.divisas_contadas,
               case when x.cerrado is not null and not x.cierre_automatico then coalesce(x.retiro, 0) end as monto
          from turnos x where x.fecha between greatest(p_desde, date '2027-01-01') and p_hasta
        union all
        -- Diciembre (prueba): el efectivo cobrado en STG POS ese día
        select coalesce(x.fecha, c.dia), coalesce(x.ubicacion_id, c.ubicacion_id), x.id is null or x.cerrado is not null, false, x.divisas_contadas,
               case when c.total is not null then greatest(c.total, 0) when x.cerrado is not null and not x.cierre_automatico then 0 end
          from (select * from turnos where fecha between greatest(p_desde, date '2026-12-01') and least(p_hasta, date '2026-12-31')) x
          full join (select dia_mx(p.fecha) as dia, p.ubicacion_id, sum(p.monto) as total from pagos p
                      where p.metodo = 'efectivo' and p.moneda = 'MXN' and dia_mx(p.fecha) between greatest(p_desde, date '2026-12-01') and least(p_hasta, date '2026-12-31') group by 1, 2) c
            on c.dia = x.fecha and c.ubicacion_id = x.ubicacion_id) t
      full join (select * from retiros where retiros.dia between p_desde and p_hasta) r on r.dia = t.fecha and r.ubicacion_id = t.ubicacion_id) s;
$$;
revoke all on function retiros_sobres(date, date) from public, anon, authenticated;

create or replace function retiros_mes(p_mes date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_ini date := date_trunc('month', p_mes)::date; v_fin date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return jsonb_build_object(
    'prueba', v_ini < date '2027-01-01',
    'efectivo_dia', (select coalesce(jsonb_object_agg(e.dia, e.total), '{}') from retiros_efectivo_dia e where e.dia between v_ini and v_fin),
    'sucursales', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.nombre), '[]') from ubicaciones u
                    where (u.activa and u.tipo <> 'bodega') or exists (select 1 from retiros_sobres(v_ini, v_fin) s where s.ubicacion_id = u.id and s.hay_sobre)),
    'sobres', (select coalesce(jsonb_agg(to_jsonb(s) order by s.dia, s.ubicacion_id), '[]') from retiros_sobres(v_ini, v_fin) s),
    -- Todo lo que falta por recibir, también de meses anteriores
    'pendientes', (select coalesce(jsonb_agg(to_jsonb(s) order by s.dia, s.ubicacion_id), '[]') from retiros_sobres(case when v_ini < date '2027-01-01' then v_ini else date '2027-01-01' end, case when v_ini < date '2027-01-01' then v_fin else hoy_mx() end) s
                    where s.hay_sobre and s.estado in ('en_sucursal', 'no_retirado', 'retirado')));
end $$;

create or replace function retiros_marcar(p_sobres jsonb, p_estado text, p_por text default null, p_recibido numeric default null, p_nota text default null, p_monto numeric default null)
returns int language plpgsql security definer set search_path = public as $$
declare x record; s record; v_por text := nullif(trim(p_por), ''); v_nota text := nullif(trim(p_nota), ''); v_monto numeric; v_rec numeric; v_n int := 0;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  if p_estado is null or p_estado not in ('en_sucursal', 'no_retirado', 'retirado', 'recibido', 'robo') then raise exception 'Etapa no válida'; end if;
  if jsonb_typeof(p_sobres) is distinct from 'array' or jsonb_array_length(p_sobres) = 0 then raise exception 'Elige al menos un sobre'; end if;
  if jsonb_array_length(p_sobres) > 1 and (p_recibido is not null or p_monto is not null) then raise exception 'El monto se captura sobre por sobre'; end if;
  if p_estado = 'retirado' and v_por is null then raise exception 'Falta quién lo retiró'; end if;
  if p_recibido < 0 or p_monto < 0 then raise exception 'El monto no puede ser negativo'; end if;
  for x in select distinct (e->>'dia')::date as dia, (e->>'ubicacion_id')::int as ubic from jsonb_array_elements(p_sobres) e loop
    if x.dia < date '2026-12-01' then raise exception 'La bitácora empieza en diciembre de 2026'; end if;
    if x.dia > hoy_mx() then raise exception 'Ese día todavía no llega'; end if;
    select * into s from retiros_sobres(x.dia, x.dia) z where z.ubicacion_id = x.ubic;
    v_monto := coalesce(p_monto, s.monto);
    if v_monto is null and s.divisas is null then raise exception 'El sobre del % no tiene monto: escríbelo primero', to_char(x.dia, 'DD/MM'); end if;
    v_rec := case p_estado when 'recibido' then coalesce(p_recibido, case when s.estado = 'recibido' and p_monto is null then s.recibido end, v_monto, 0) end;
    insert into retiros as r (dia, ubicacion_id, estado, por, monto_manual, recibido, nota, usuario_id)
    values (x.dia, x.ubic, p_estado, case when p_estado in ('retirado', 'recibido', 'robo') then coalesce(v_por, s.por) end,
            case when p_monto is not null and p_monto is distinct from s.monto_pos then p_monto when p_monto is null then s.monto_manual end, v_rec, coalesce(v_nota, s.nota), mi_usuario())
    on conflict (dia, ubicacion_id) do update set estado = excluded.estado, por = excluded.por, monto_manual = excluded.monto_manual, recibido = excluded.recibido,
           nota = excluded.nota, usuario_id = excluded.usuario_id, actualizado = now();
    -- Lo recibido pasa solo a la conciliación del efectivo; si se regresa de etapa, se quita
    if x.dia < date '2027-01-01' then null;   -- la prueba de diciembre no toca la conciliación
    elsif p_estado in ('recibido', 'robo') then
      insert into conciliaciones (dia, ubicacion_id, medio, recibido, nota, usuario_id)
      values (x.dia, x.ubic, 'efectivo', coalesce(v_rec, 0), concat_ws(': ', case p_estado when 'robo' then 'Robo confirmado' else 'Bitácora de retiros' end, v_nota), mi_usuario())
      on conflict (dia, ubicacion_id, medio) do update set recibido = excluded.recibido, nota = excluded.nota, usuario_id = excluded.usuario_id, actualizado = now();
    elsif s.estado in ('recibido', 'robo') then
      delete from conciliaciones where dia = x.dia and ubicacion_id = x.ubic and medio = 'efectivo';
    end if;
    perform anotar('retiro_efectivo', x.ubic, 'R-' || x.ubic || '-' || x.dia,
      jsonb_strip_nulls(jsonb_build_object('estado', p_estado, 'antes', s.estado, 'por', v_por, 'monto', v_monto, 'recibido', v_rec, 'nota', v_nota)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

insert into retiros_efectivo_dia (dia, total) values
  ('2026-12-01', 10950), ('2026-12-02', 3550), ('2026-12-03', 2650), ('2026-12-04', 5350), ('2026-12-05', 3100), ('2026-12-06', 800), ('2026-12-07', 14180), ('2026-12-08', 10150), ('2026-12-09', 1450), ('2026-12-10', 6355.17), ('2026-12-11', 16300), ('2026-12-12', 7950), ('2026-12-13', 6950), ('2026-12-14', 11860), ('2026-12-15', 9000), ('2026-12-16', 4700), ('2026-12-17', 1350), ('2026-12-18', 1800)
on conflict (dia) do nothing;

-- Lo que la hoja «BITACORA DE RETIRO» marca como Recibido (la hoja no trae montos)
insert into retiros (dia, ubicacion_id, estado)
select v.dia::date, u.id, 'recibido' from (values
  ('2026-12-01', 'Toreo 1'), ('2026-12-01', 'Delta'), ('2026-12-01', 'Lindavista 1'), ('2026-12-01', 'Lindavista 2'), ('2026-12-01', 'Tepeyac'), ('2026-12-01', 'STG Satélite'),
  ('2026-12-02', 'Tlalne'), ('2026-12-02', 'Satélite 1'), ('2026-12-02', 'Delta'), ('2026-12-02', 'Lindavista 1'), ('2026-12-02', 'Tepeyac'),
  ('2026-12-03', 'Tlalne'), ('2026-12-03', 'Toreo 1'), ('2026-12-03', 'Lindavista 1'), ('2026-12-03', 'Tepeyac'),
  ('2026-12-04', 'Satélite 1'), ('2026-12-04', 'Delta'), ('2026-12-04', 'Lindavista 2'),
  ('2026-12-05', 'Toreo 1'), ('2026-12-05', 'Lindavista 1'), ('2026-12-05', 'Tepeyac'),
  ('2026-12-06', 'Lindavista 1'), ('2026-12-06', 'Tepeyac'),
  ('2026-12-07', 'Tlalne'), ('2026-12-07', 'Lindavista 2'), ('2026-12-07', 'Tepeyac'),
  ('2026-12-08', 'Tlalne'), ('2026-12-08', 'Lindavista 2'),
  ('2026-12-10', 'Satélite 1'), ('2026-12-10', 'Lindavista 2'),
  ('2026-12-11', 'Tlalne'), ('2026-12-11', 'STG Satélite'),
  ('2026-12-12', 'Satélite 1'), ('2026-12-12', 'Delta'),
  ('2026-12-13', 'Lindavista 2'),
  ('2026-12-14', 'Delta'), ('2026-12-14', 'Lindavista 2')) v (dia, nombre) join ubicaciones u on u.nombre = v.nombre
on conflict (dia, ubicacion_id) do nothing;

select 'MIGRACIÓN 76 LISTA' as resultado, (select count(*) from retiros where dia < date '2027-01-01') || ' de 37' as recibidos;
