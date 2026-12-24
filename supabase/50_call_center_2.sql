-- STG POS · Migración 50 (24-dic-2026): call center, segunda parte
-- 1) Huecos libres para agendar faciales.  2) Carga automática diaria de la cola.
-- 3) Avisos al celular (cita sin confirmar, agente sin actividad, faciales sin marcar) cada 15 min.
set search_path = public;

-- ───────── 1. Huecos libres por sucursal ─────────
insert into config (clave, valor) values ('horario_faciales', '{"inicio":"11:00","fin":"20:00","paso":30}'::jsonb) on conflict (clave) do nothing;

create or replace function crm_huecos(p_ubic int, p_desde date, p_dias int, p_dur int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare h jsonb := coalesce((select valor from config where clave = 'horario_faciales'), '{"inicio":"11:00","fin":"20:00","paso":30}'::jsonb);
  v_cab int; d date; t time; v_ini timestamptz; libres jsonb; res jsonb := '[]'::jsonb;
  v_paso int := coalesce((h->>'paso')::int, 30); v_dur int := greatest(coalesce(p_dur, 60), 15);
begin
  if not (puede_crm() or es_gerente()) then raise exception 'Sin permiso'; end if;
  select cabinas into v_cab from ubicaciones where id = p_ubic and activa;
  if coalesce(v_cab, 0) < 1 then return '[]'::jsonb; end if;
  for d in select generate_series(greatest(p_desde, hoy_mx()), greatest(p_desde, hoy_mx()) + least(greatest(p_dias, 1), 14) - 1, interval '1 day')::date loop
    libres := '[]'::jsonb;
    t := (h->>'inicio')::time;
    while t + make_interval(mins => v_dur) <= (h->>'fin')::time loop
      v_ini := (d + t) at time zone 'America/Mexico_City';
      if v_ini > now() + interval '30 minutes' and
         (select count(*) from citas x where x.ubicacion_id = p_ubic and x.estatus <> 'cancelada'
            and tstzrange(x.inicio, x.inicio + make_interval(mins => x.duracion_min)) && tstzrange(v_ini, v_ini + make_interval(mins => v_dur))) < v_cab then
        libres := libres || to_jsonb(to_char(t, 'HH24:MI'));
      end if;
      t := t + make_interval(mins => v_paso);
    end loop;
    res := res || jsonb_build_object('dia', d, 'libres', libres);
  end loop;
  return res;
end $$;
grant execute on function crm_huecos(int, date, int, int) to authenticated;

-- ───────── 2. Carga automática diaria ─────────
insert into config (clave, valor) values ('crm_carga_diaria', '{"activa":false,"por_agente":100,"jefes":false}'::jsonb) on conflict (clave) do nothing;

-- Llena la cola de cada agente hasta N pendientes para hoy: primero clientela reciente, luego activación y reactivación; dentro de cada una, quien más ha comprado
create or replace function crm_carga_automatica(p_forzar boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c jsonb := coalesce((select valor from config where clave = 'crm_carga_diaria'), '{}'::jsonb); a record; v_tiene int; v_n int; res jsonb := '{}'::jsonb;
begin
  if not p_forzar and not coalesce((c->>'activa')::boolean, false) then return jsonb_build_object('activa', false); end if;
  for a in select id, nombre from usuarios where activo and (crm_rol = 'agente' or (crm_rol = 'jefe' and coalesce((c->>'jefes')::boolean, false))) order by nombre loop
    select count(*) into v_tiene from crm_oportunidades where cerrada is null and asignado_a = a.id and siguiente <= hoy_mx();
    v_n := greatest(coalesce((c->>'por_agente')::int, 100) - v_tiene, 0);
    if v_n > 0 then
      insert into crm_oportunidades (cliente_id, embudo, asignado_a, siguiente)
      select d.cliente_id, d.cartera, a.id, hoy_mx() from crm_disponibles(null) d
       order by case d.cartera when 'reciente' then 0 when 'activacion' then 1 else 2 end, d.total desc, d.ultima desc
       limit v_n
      on conflict do nothing;
      get diagnostics v_n = row_count;
    end if;
    res := res || jsonb_build_object(a.nombre, v_n);
  end loop;
  return jsonb_build_object('activa', true, 'cargados', res);
end $$;
revoke all on function crm_carga_automatica(boolean) from public, anon, authenticated;

-- Para la pantalla de Carteras (gerente de call center y administración)
create or replace function crm_carga_config(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not es_jefe_crm() then raise exception 'Solo la gerente de call center o administración'; end if;
  if p is not null then
    if coalesce((p->>'por_agente')::int, 0) not between 1 and 500 then raise exception 'Entre 1 y 500 clientes por persona'; end if;
    insert into config (clave, valor) values ('crm_carga_diaria', jsonb_build_object('activa', coalesce((p->>'activa')::boolean, false), 'por_agente', (p->>'por_agente')::int, 'jefes', coalesce((p->>'jefes')::boolean, false)))
    on conflict (clave) do update set valor = excluded.valor;
    perform anotar('crm_carga_diaria', null, null, p);
  end if;
  return (select valor from config where clave = 'crm_carga_diaria');
end $$;
create or replace function crm_cargar_ahora() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not es_jefe_crm() then raise exception 'Solo la gerente de call center o administración'; end if;
  return crm_carga_automatica(true);
end $$;
grant execute on function crm_carga_config(jsonb), crm_cargar_ahora() to authenticated;

-- ───────── 3. Avisos (los manda el servidor de la app) ─────────
insert into app_secretos (clave, valor) values ('cron_token', md5(random()::text || clock_timestamp()::text) || md5(random()::text)) on conflict (clave) do nothing;

-- Faciales de hoy que ya pasaron y nadie marcó, por sucursal (para el cierre del día)
create or replace function citas_sin_marcar(p_ubic int) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'inicio', c.inicio, 'cliente', c.cliente_nombre, 'estatus', c.estatus) order by c.inicio), '[]')
    from citas c where c.ubicacion_id = p_ubic and dia_mx(c.inicio) = hoy_mx() and c.inicio < now() and c.estatus in ('agendada','confirmada') and mi_usuario() is not null;
$$;
grant execute on function citas_sin_marcar(int) to authenticated;

-- Programación: carga diaria 8:30 am (lun a sáb) y avisos cada 15 min de 9 am a 9 pm (hora de CDMX)
do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname in ('crm_carga_diaria', 'crm_avisos');
  perform cron.schedule('crm_carga_diaria', '30 14 * * 1-6', $c$select public.crm_carga_automatica(false)$c$);
  begin
    create extension if not exists pg_net;
    perform cron.schedule('crm_avisos', '*/15 15-23,0-3 * * *',
      $c$select net.http_get(url := 'https://stg-pos.vercel.app/api/cron/crm-avisos',
                             headers := jsonb_build_object('x-cron-token', (select valor from public.app_secretos where clave = 'cron_token')))$c$);
  exception when others then raise notice 'Avisos: falta activar pg_net (%)', sqlerrm;
  end;
exception when others then raise notice 'Programación: %', sqlerrm;
end $$;

select 'listo' as migracion_50,
       exists (select 1 from pg_extension where extname = 'pg_cron') as carga_automatica_programada,
       exists (select 1 from pg_extension where extname = 'pg_net') as avisos_programados;
