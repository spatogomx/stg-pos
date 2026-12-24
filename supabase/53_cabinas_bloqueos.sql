-- STG POS · Migración 53 (24-dic-2026): cabinas con facialista, descansos, bloqueos y prioridad al agendar
set search_path = public;

-- ───────── Configuración de cada cabina ─────────
-- tipo: facialista (tiene facialista fija) · vip (sin facialista fija, para faciales dobles o venta fuerte) · libre
create table if not exists cabinas (
  ubicacion_id int not null references ubicaciones on delete cascade,
  numero int not null check (numero between 1 and 10),
  nombre text,
  tipo text not null default 'libre' check (tipo in ('facialista','vip','libre')),
  facialista_id uuid references usuarios,
  primary key (ubicacion_id, numero)
);
alter table cabinas enable row level security;
drop policy if exists "cabinas leer" on cabinas;
create policy "cabinas leer" on cabinas for select to authenticated using (true);

-- Día de descanso de cada persona (0 = domingo … 6 = sábado)
alter table usuarios add column if not exists dias_descanso smallint[] not null default '{}';

-- Bloqueos que pone el gerente: cerrada (nadie la usa) o solo_isla (sin facialista, la atienden asesores de isla)
create table if not exists cabina_bloqueos (
  id bigserial primary key,
  ubicacion_id int not null references ubicaciones on delete cascade,
  numero int not null,
  desde timestamptz not null,
  hasta timestamptz not null,
  modo text not null check (modo in ('cerrada','solo_isla')),
  motivo text not null,
  creado_por uuid references usuarios,
  creado timestamptz not null default now(),
  check (hasta > desde)
);
create index if not exists cabina_bloqueos_ubic on cabina_bloqueos (ubicacion_id, hasta);
alter table cabina_bloqueos enable row level security;
drop policy if exists "bloqueos leer" on cabina_bloqueos;
create policy "bloqueos leer" on cabina_bloqueos for select to authenticated using (true);

-- STG Satélite: 2 cabinas de facialista y la VIP
insert into cabinas (ubicacion_id, numero, nombre, tipo)
select u.id, x.n, x.nom, x.t from ubicaciones u, (values (1, 'Cabina 1', 'facialista'), (2, 'Cabina 2', 'facialista'), (3, 'Cabina VIP', 'vip')) x(n, nom, t)
 where u.nombre = 'STG Satélite'
on conflict do nothing;

-- ───────── Estado de una cabina en un horario ─────────
-- cerrada · solo_isla (bloqueo o descanso de su facialista) · facialista · vip · libre
create or replace function cabina_estado(p_ubic int, p_num int, p_ini timestamptz, p_fin timestamptz) returns text
language plpgsql stable security definer set search_path = public as $$
declare c record; v_dow int;
begin
  if exists (select 1 from cabina_bloqueos b where b.ubicacion_id = p_ubic and b.numero = p_num and b.modo = 'cerrada'
              and tstzrange(b.desde, b.hasta) && tstzrange(p_ini, p_fin)) then return 'cerrada'; end if;
  if exists (select 1 from cabina_bloqueos b where b.ubicacion_id = p_ubic and b.numero = p_num and b.modo = 'solo_isla'
              and tstzrange(b.desde, b.hasta) && tstzrange(p_ini, p_fin)) then return 'solo_isla'; end if;
  select k.tipo, k.facialista_id, u.dias_descanso into c from cabinas k left join usuarios u on u.id = k.facialista_id
   where k.ubicacion_id = p_ubic and k.numero = p_num;
  if c.tipo is null then return 'libre'; end if;
  if c.tipo = 'facialista' and c.facialista_id is not null then
    v_dow := extract(dow from p_ini at time zone 'America/Mexico_City');
    if v_dow = any(c.dias_descanso) then return 'solo_isla'; end if;
  end if;
  return c.tipo;
end $$;

-- Mejor cabina libre: primero las de facialista, luego la que atiende isla y al final la VIP (o la VIP primero si se pide)
create or replace function cabina_libre(p_ubic int, p_ini timestamptz, p_dur int, p_vip boolean default false, p_excluir bigint default null)
returns int language sql stable security definer set search_path = public as $$
  select n from (
    select n, cabina_estado(p_ubic, n, p_ini, p_ini + make_interval(mins => p_dur)) e
      from ubicaciones u, generate_series(1, greatest(u.cabinas, 0)) n
     where u.id = p_ubic
       and not exists (select 1 from citas x where x.ubicacion_id = p_ubic and x.cabina = n and x.estatus <> 'cancelada'
                         and x.id is distinct from p_excluir
                         and tstzrange(x.inicio, x.inicio + make_interval(mins => x.duracion_min)) && tstzrange(p_ini, p_ini + make_interval(mins => p_dur)))
  ) z
  where e <> 'cerrada'
  order by case when p_vip and e = 'vip' then 0 when e in ('facialista','libre') then 1 when e = 'solo_isla' then 2 else 3 end, n
  limit 1;
$$;
grant execute on function cabina_estado(int, int, timestamptz, timestamptz), cabina_libre(int, timestamptz, int, boolean, bigint) to authenticated;

-- ───────── Validación de citas: respeta bloqueos y asigna a la facialista de la cabina ─────────
create or replace function validar_cita() returns trigger language plpgsql as $$
declare v_estado text; v_fac uuid; v_motivo text;
begin
  if tg_op = 'UPDATE' and old.estatus in ('asistio','no_asistio') and new.estatus is distinct from old.estatus and not es_gerente() then
    raise exception 'La asistencia ya está marcada. Solo un gerente puede cambiarla.';
  end if;
  if new.estatus <> 'cancelada' and exists (
    select 1 from citas c
    where c.ubicacion_id = new.ubicacion_id and c.cabina = new.cabina and c.id <> coalesce(new.id, -1)
      and c.estatus <> 'cancelada'
      and tstzrange(c.inicio, c.inicio + make_interval(mins => c.duracion_min)) &&
          tstzrange(new.inicio, new.inicio + make_interval(mins => new.duracion_min))
  ) then
    raise exception 'Ya hay una cita en ese espacio a esa hora';
  end if;
  if new.estatus <> 'cancelada' and (tg_op = 'INSERT' or new.inicio is distinct from old.inicio or new.cabina is distinct from old.cabina
       or new.duracion_min is distinct from old.duracion_min or new.ubicacion_id is distinct from old.ubicacion_id) then
    v_estado := cabina_estado(new.ubicacion_id, new.cabina, new.inicio, new.inicio + make_interval(mins => new.duracion_min));
    if v_estado = 'cerrada' then
      select motivo into v_motivo from cabina_bloqueos b where b.ubicacion_id = new.ubicacion_id and b.numero = new.cabina and b.modo = 'cerrada'
        and tstzrange(b.desde, b.hasta) && tstzrange(new.inicio, new.inicio + make_interval(mins => new.duracion_min)) limit 1;
      raise exception 'Esa cabina está bloqueada a esa hora (%). Elige otra.', v_motivo;
    end if;
    if new.facialista_id is null and v_estado = 'facialista' then
      select facialista_id into v_fac from cabinas where ubicacion_id = new.ubicacion_id and numero = new.cabina;
      new.facialista_id := v_fac;
    end if;
  end if;
  if new.creado_por is null then new.creado_por := mi_usuario(); end if;
  return new;
end $$;

-- ───────── Horarios libres para el call center (respeta bloqueos y descansos) ─────────
create or replace function crm_huecos(p_ubic int, p_desde date, p_dias int, p_dur int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare h jsonb := coalesce((select valor from config where clave = 'horario_faciales'), '{"inicio":"11:00","fin":"20:00","paso":30}'::jsonb);
  v_cab int; d date; t time; v_ini timestamptz; libres jsonb; isla jsonb; res jsonb := '[]'::jsonb; v_n int; v_e text;
  v_paso int := coalesce((h->>'paso')::int, 30); v_dur int := greatest(coalesce(p_dur, 60), 15);
begin
  if not (puede_crm() or es_gerente()) then raise exception 'Sin permiso'; end if;
  select cabinas into v_cab from ubicaciones where id = p_ubic and activa;
  if coalesce(v_cab, 0) < 1 then return '[]'::jsonb; end if;
  for d in select generate_series(greatest(p_desde, hoy_mx()), greatest(p_desde, hoy_mx()) + least(greatest(p_dias, 1), 14) - 1, interval '1 day')::date loop
    libres := '[]'::jsonb; isla := '[]'::jsonb;
    t := (h->>'inicio')::time;
    while t + make_interval(mins => v_dur) <= (h->>'fin')::time loop
      v_ini := (d + t) at time zone 'America/Mexico_City';
      if v_ini > now() + interval '30 minutes' then
        v_n := cabina_libre(p_ubic, v_ini, v_dur, false, null);
        if v_n is not null then
          libres := libres || to_jsonb(to_char(t, 'HH24:MI'));
          v_e := cabina_estado(p_ubic, v_n, v_ini, v_ini + make_interval(mins => v_dur));
          if v_e in ('solo_isla','vip') then isla := isla || to_jsonb(to_char(t, 'HH24:MI')); end if;
        end if;
      end if;
      t := t + make_interval(mins => v_paso);
    end loop;
    res := res || jsonb_build_object('dia', d, 'libres', libres, 'sin_facialista', isla);
  end loop;
  return res;
end $$;

-- El call center agenda en la mejor cabina disponible (y en la VIP si es facial doble o venta fuerte)
do $$ declare d text; n text; begin
  d := pg_get_functiondef('crm_agendar(jsonb)'::regprocedure);
  if position('cabina_libre' in d) = 0 then
    n := regexp_replace(d, 'for i in 1\.\.u\.cabinas loop.*?end loop;',
      'v_cab := cabina_libre(u.id, v_ini, v_dur, coalesce((p->>''vip'')::boolean, false), case when o.etapa = ''cita'' then o.cita_id end);');
    if n = d then raise exception 'No se pudo ajustar crm_agendar'; end if;
    execute n;
  end if;
end $$;

-- ───────── Lo que pinta la agenda: cabinas del día ─────────
create or replace function agenda_cabinas(p_ubic int, p_dia date) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'numero', n, 'nombre', k.nombre, 'tipo', coalesce(k.tipo, 'libre'),
    'facialista_id', k.facialista_id, 'facialista', f.nombre, 'dias_descanso', coalesce(f.dias_descanso, '{}'),
    'descansa', k.tipo = 'facialista' and f.id is not null and extract(dow from p_dia)::int = any(f.dias_descanso),
    'bloqueos', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'desde', b.desde, 'hasta', b.hasta, 'modo', b.modo, 'motivo', b.motivo) order by b.desde), '[]')
                   from cabina_bloqueos b where b.ubicacion_id = p_ubic and b.numero = n
                    and tstzrange(b.desde, b.hasta) && tstzrange((p_dia::timestamp) at time zone 'America/Mexico_City', ((p_dia + 1)::timestamp) at time zone 'America/Mexico_City'))
  ) order by n), '[]')
  from ubicaciones u cross join generate_series(1, greatest(u.cabinas, 0)) n
  left join cabinas k on k.ubicacion_id = u.id and k.numero = n
  left join usuarios f on f.id = k.facialista_id
  where u.id = p_ubic and mi_usuario() is not null;
$$;
grant execute on function agenda_cabinas(int, date) to authenticated;

-- ───────── Lo que configura el gerente ─────────
create or replace function guardar_cabina(p_ubic int, p_num int, p_nombre text, p_tipo text, p_facialista uuid, p_descanso smallint[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_gerente() then raise exception 'Solo gerentes y administración configuran las cabinas'; end if;
  if p_tipo not in ('facialista','vip','libre') then raise exception 'Tipo de cabina no válido'; end if;
  if p_num < 1 or p_num > (select cabinas from ubicaciones where id = p_ubic) then raise exception 'Esa cabina no existe en la sucursal'; end if;
  insert into cabinas (ubicacion_id, numero, nombre, tipo, facialista_id)
  values (p_ubic, p_num, nullif(trim(p_nombre), ''), p_tipo, case when p_tipo = 'facialista' then p_facialista end)
  on conflict (ubicacion_id, numero) do update set nombre = excluded.nombre, tipo = excluded.tipo, facialista_id = excluded.facialista_id;
  if p_tipo = 'facialista' and p_facialista is not null then
    update usuarios set dias_descanso = coalesce(p_descanso, '{}') where id = p_facialista;
  end if;
  perform anotar('cabina_configurada', p_ubic, p_num::text, jsonb_build_object('nombre', p_nombre, 'tipo', p_tipo, 'facialista', p_facialista, 'descanso', p_descanso));
end $$;

create or replace function bloquear_cabina(p_ubic int, p_num int, p_desde timestamptz, p_hasta timestamptz, p_modo text, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_citas jsonb;
begin
  if not es_gerente() then raise exception 'Solo gerentes y administración bloquean cabinas'; end if;
  if p_modo not in ('cerrada','solo_isla') then raise exception 'Modo no válido'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo del bloqueo'; end if;
  if p_hasta <= p_desde then raise exception 'La hora final debe ser después de la inicial'; end if;
  if p_num < 1 or p_num > (select cabinas from ubicaciones where id = p_ubic) then raise exception 'Esa cabina no existe en la sucursal'; end if;
  insert into cabina_bloqueos (ubicacion_id, numero, desde, hasta, modo, motivo, creado_por)
  values (p_ubic, p_num, p_desde, p_hasta, p_modo, trim(p_motivo), mi_usuario()) returning id into v_id;
  -- Citas que ya estaban en ese horario: no se tocan, se avisan para moverlas
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'cliente', c.cliente_nombre, 'inicio', c.inicio) order by c.inicio), '[]') into v_citas
    from citas c where c.ubicacion_id = p_ubic and c.cabina = p_num and c.estatus in ('agendada','confirmada')
     and tstzrange(c.inicio, c.inicio + make_interval(mins => c.duracion_min)) && tstzrange(p_desde, p_hasta);
  perform anotar('cabina_bloqueada', p_ubic, p_num::text, jsonb_build_object('id', v_id, 'desde', p_desde, 'hasta', p_hasta, 'modo', p_modo, 'motivo', p_motivo));
  return jsonb_build_object('id', v_id, 'citas', case when p_modo = 'cerrada' then v_citas else '[]'::jsonb end);
end $$;

create or replace function quitar_bloqueo(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
declare b record;
begin
  if not es_gerente() then raise exception 'Solo gerentes y administración'; end if;
  delete from cabina_bloqueos where id = p_id returning * into b;
  if b.id is null then raise exception 'Ese bloqueo ya no existe'; end if;
  perform anotar('cabina_desbloqueada', b.ubicacion_id, b.numero::text, jsonb_build_object('motivo', b.motivo, 'desde', b.desde, 'hasta', b.hasta));
end $$;
grant execute on function guardar_cabina(int, int, text, text, uuid, smallint[]), bloquear_cabina(int, int, timestamptz, timestamptz, text, text), quitar_bloqueo(bigint) to authenticated;

select 'listo' as migracion_53, (select count(*) from cabinas) as cabinas_configuradas;
