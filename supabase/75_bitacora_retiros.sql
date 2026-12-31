-- STG POS · Migración 75: bitácora de retiros de efectivo (solo administración), desde el 1 de enero de 2027
set search_path = public;

-- El monto del sobre sale solo del cierre del día (turnos.retiro). Aquí solo se guarda en qué va cada sobre.
create table if not exists retiros (
  dia date not null check (dia >= date '2027-01-01'),
  ubicacion_id int not null references ubicaciones,
  estado text not null default 'en_sucursal' check (estado in ('en_sucursal', 'no_retirado', 'retirado', 'recibido', 'robo')),
  por text,                                -- quién lo retiró
  monto_manual numeric(12,2) check (monto_manual >= 0),   -- solo si el POS no tiene el monto o viene mal
  recibido numeric(12,2) check (recibido >= 0),
  nota text, actualizado timestamptz not null default now(), usuario_id uuid references usuarios,
  primary key (dia, ubicacion_id)
);
alter table retiros enable row level security;
revoke all on retiros from anon, authenticated;

create or replace function retiros_sobres(p_desde date, p_hasta date)
returns table (dia date, ubicacion_id int, cerrado boolean, automatico boolean, monto_pos numeric, monto_manual numeric, monto numeric, divisas jsonb,
               estado text, por text, recibido numeric, nota text, hay_sobre boolean) language sql stable security definer set search_path = public as $$
  select s.*, (coalesce(s.monto, 0) > 0 or s.divisas is not null or s.estado <> 'en_sucursal') from (
    select coalesce(t.fecha, r.dia), coalesce(t.ubicacion_id, r.ubicacion_id), t.cerrado is not null, coalesce(t.cierre_automatico, false),
           case when t.cerrado is not null and not t.cierre_automatico then coalesce(t.retiro, 0) end, r.monto_manual,
           coalesce(r.monto_manual, case when t.cerrado is not null and not t.cierre_automatico then coalesce(t.retiro, 0) end) as monto,
           (select jsonb_object_agg(d.key, d.value) from jsonb_each_text(case when jsonb_typeof(t.divisas_contadas) = 'object' then t.divisas_contadas else '{}' end) d
             where t.cerrado is not null and d.value ~ '^[0-9.]+$' and d.value::numeric > 0) as divisas,
           coalesce(r.estado, 'en_sucursal') as estado, r.por, r.recibido, r.nota
      from (select * from turnos where fecha between greatest(p_desde, date '2027-01-01') and p_hasta) t
      full join (select * from retiros where retiros.dia between p_desde and p_hasta) r on r.dia = t.fecha and r.ubicacion_id = t.ubicacion_id) s;
$$;
revoke all on function retiros_sobres(date, date) from public, anon, authenticated;

create or replace function retiros_mes(p_mes date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_ini date := date_trunc('month', p_mes)::date; v_fin date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return jsonb_build_object(
    'sucursales', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.nombre), '[]') from ubicaciones u
                    where (u.activa and u.tipo <> 'bodega') or exists (select 1 from retiros_sobres(v_ini, v_fin) s where s.ubicacion_id = u.id and s.hay_sobre)),
    'sobres', (select coalesce(jsonb_agg(to_jsonb(s) order by s.dia, s.ubicacion_id), '[]') from retiros_sobres(v_ini, v_fin) s),
    -- Todo lo que falta por recibir, también de meses anteriores
    'pendientes', (select coalesce(jsonb_agg(to_jsonb(s) order by s.dia, s.ubicacion_id), '[]') from retiros_sobres(date '2027-01-01', hoy_mx()) s
                    where s.hay_sobre and s.estado in ('en_sucursal', 'no_retirado', 'retirado')));
end $$;

-- Mueve uno o varios sobres de etapa. p_sobres: [{"dia":"2027-01-01","ubicacion_id":1}]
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
    if x.dia < date '2027-01-01' then raise exception 'La bitácora empieza el 1 de enero de 2027'; end if;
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
    if p_estado in ('recibido', 'robo') then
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

create or replace function retiros_historia(p_dia date, p_ubic int) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('fecha', b.fecha, 'quien', u.nombre, 'detalle', b.detalle) order by b.id desc), '[]')
            from bitacora b left join usuarios u on u.id = b.usuario_id where b.accion = 'retiro_efectivo' and b.referencia = 'R-' || p_ubic || '-' || p_dia);
end $$;

revoke execute on function retiros_mes(date), retiros_marcar(jsonb, text, text, numeric, text, numeric), retiros_historia(date, int) from public, anon;
grant execute on function retiros_mes(date), retiros_marcar(jsonb, text, text, numeric, text, numeric), retiros_historia(date, int) to authenticated;

select 'MIGRACIÓN 75 LISTA' as resultado;
