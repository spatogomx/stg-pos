-- STG POS · Migración 70: interruptores por etapa, avisos de errores y respaldo diario comprobado
-- Todo lo nuevo llega APAGADO: administración lo prende en Configuración → Sistema.
set search_path = public;

insert into config (clave, valor) values ('funciones', '{}') on conflict (clave) do nothing;

create or replace function funcion_activa(p text) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select (valor ->> p)::boolean from config where clave = 'funciones'), false) $$;

create or replace function prender_funcion(p_funcion text, p_activa boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not es_admin() then raise exception 'Solo administración prende o apaga funciones'; end if;
  if p_funcion not in ('sin_internet','cambios','conciliacion','alertas','rescate','recompra','sugerencias','resumen') then raise exception 'Función desconocida'; end if;
  update config set valor = valor || jsonb_build_object(p_funcion, coalesce(p_activa, false)), actualizado = now() where clave = 'funciones' returning valor into v;
  perform anotar('funcion_' || case when p_activa then 'prendida' else 'apagada' end, null, p_funcion, '{}');
  return v;
end $$;

create or replace function funciones_activas() returns jsonb language sql stable security definer set search_path = public as
$$ select case when mi_usuario() is null then '{}'::jsonb else coalesce((select valor from config where clave = 'funciones'), '{}') end $$;

-- ───────── Errores de la app ─────────
create table if not exists errores_app (
  id bigserial primary key,
  dia date not null, huella text not null,
  mensaje text not null, pantalla text, detalle text, version text,
  veces int not null default 1,
  primera timestamptz not null default now(), ultima timestamptz not null default now(),
  usuario_id uuid references usuarios, ubicacion_id int references ubicaciones,
  resuelto timestamptz, resuelto_por uuid references usuarios,
  unique (dia, huella)
);
alter table errores_app enable row level security;
revoke all on errores_app from anon, authenticated;

-- La app avisa cuando algo truena. El mismo error del mismo día se junta en un renglón.
create or replace function registrar_error(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_dia date := (now() at time zone 'America/Mexico_City')::date; v_msj text := left(coalesce(nullif(trim(p->>'mensaje'), ''), 'Error sin mensaje'), 500);
        v_pan text := left(p->>'pantalla', 200); v_h text; v_id bigint; v_veces int;
begin
  if mi_usuario() is null then return null; end if;
  v_h := md5(regexp_replace(v_msj, '\d+', '#', 'g') || '|' || coalesce(v_pan, ''));
  if (select count(*) from errores_app where dia = v_dia) >= 300 and not exists (select 1 from errores_app where dia = v_dia and huella = v_h) then return null; end if;
  insert into errores_app (dia, huella, mensaje, pantalla, detalle, version, usuario_id, ubicacion_id)
  values (v_dia, v_h, v_msj, v_pan, left(p->>'detalle', 2000), left(p->>'version', 40), mi_usuario(),
          (select id from ubicaciones where id = nullif(p->>'ubicacion_id', '')::int))
  on conflict (dia, huella) do update set veces = errores_app.veces + 1, ultima = now(), resuelto = null, resuelto_por = null
  returning id, veces into v_id, v_veces;
  return jsonb_build_object('id', v_id, 'nuevo', v_veces = 1);
end $$;

create or replace function resolver_error(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  update errores_app set resuelto = now(), resuelto_por = mi_usuario() where id = p_id;
end $$;

-- ───────── Respaldos ─────────
create table if not exists respaldos (
  id bigserial primary key,
  inicio timestamptz not null default now(), fin timestamptz,
  estatus text not null default 'en_proceso' check (estatus in ('en_proceso', 'comprobado', 'fallo')),
  archivo text, bytes bigint, tablas int, renglones bigint, detalle jsonb, error text
);
alter table respaldos enable row level security;
revoke all on respaldos from anon, authenticated;
insert into storage.buckets (id, name, public) values ('respaldos', 'respaldos', false) on conflict (id) do update set public = false;

-- Solo el servidor: qué tablas hay que respaldar y cuántos renglones tienen
create or replace function respaldo_tablas() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r record; n bigint; v jsonb := '[]';
begin
  for r in select c.relname as t from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where s.nspname = 'public' and c.relkind = 'r' and c.relname not in ('app_secretos', 'push_subs', 'errores_app', 'respaldos', 'notif_enviadas') order by 1 loop
    execute format('select count(*) from %I', r.t) into n;
    v := v || jsonb_build_object('tabla', r.t, 'renglones', n);
  end loop;
  return v;
end $$;

create or replace function respaldo_pagina(p_tabla text, p_desde int, p_limite int) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_ord text;
begin
  if p_tabla in ('app_secretos', 'push_subs') or not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname = p_tabla) then raise exception 'Tabla no permitida'; end if;
  select string_agg(quote_ident(a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum)) into v_ord
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
   where i.indrelid = format('public.%I', p_tabla)::regclass and i.indisprimary;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from (select * from %I order by %s offset %s limit %s) x',
                 p_tabla, coalesce(v_ord, 'ctid'), greatest(p_desde, 0), least(greatest(p_limite, 1), 10000)) into v;
  return v;
end $$;

-- Pantalla Sistema (administración)
create or replace function estado_sistema() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return jsonb_build_object(
    'funciones', coalesce((select valor from config where clave = 'funciones'), '{}'),
    'politica_cambios', (select valor from config where clave = 'politica_cambios'),
    'errores', (select coalesce(jsonb_agg(x order by x.ultima desc), '[]') from (
        select e.id, e.mensaje, e.pantalla, e.detalle, e.veces, e.primera, e.ultima, e.resuelto, u.nombre as quien, ub.nombre as sucursal
          from errores_app e left join usuarios u on u.id = e.usuario_id left join ubicaciones ub on ub.id = e.ubicacion_id
         where e.resuelto is null and e.dia > (now() at time zone 'America/Mexico_City')::date - 14 order by e.ultima desc limit 100) x),
    'respaldos', (select coalesce(jsonb_agg(x order by x.inicio desc), '[]') from (
        select id, inicio, fin, estatus, archivo, bytes, tablas, renglones, error from respaldos order by inicio desc limit 15) x),
    'base_mb', round(pg_database_size(current_database()) / 1048576.0, 1));
end $$;

revoke execute on function respaldo_tablas(), respaldo_pagina(text, int, int) from public, anon, authenticated;
grant execute on function respaldo_tablas(), respaldo_pagina(text, int, int) to service_role;
revoke execute on function funcion_activa(text), prender_funcion(text, boolean), funciones_activas(), registrar_error(jsonb), resolver_error(bigint), estado_sistema() from public, anon;
grant execute on function funcion_activa(text), prender_funcion(text, boolean), funciones_activas(), registrar_error(jsonb), resolver_error(bigint), estado_sistema() to authenticated;
grant all on respaldos, errores_app to service_role;
grant usage, select on sequence respaldos_id_seq, errores_app_id_seq to service_role;

-- Todos los días a las 3:10 am (CDMX)
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'respaldo_diario';
  perform cron.schedule('respaldo_diario', '10 9 * * *',
    $c$select net.http_get(url := 'https://stg-pos.vercel.app/api/cron/respaldo',
                           headers := jsonb_build_object('x-cron-token', (select valor from public.app_secretos where clave = 'cron_token')), timeout_milliseconds := 280000)$c$);
exception when others then raise notice 'Programación del respaldo: %', sqlerrm;
end $$;

select 'MIGRACIÓN 70 LISTA: etapas, errores y respaldo' as resultado;
