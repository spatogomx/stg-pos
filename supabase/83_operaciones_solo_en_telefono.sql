-- STG POS · Migración 83: Operaciones solo en su teléfono autorizado (31-dic-2026, pedido de Tom para Joseph).
-- La persona sigue siendo asesor en todas partes (ventas, comisiones, metas). Con usuarios.ve_operaciones puede pedir que SU teléfono
-- vea Operaciones; Tom o Yuval lo autorizan. En una caja, aunque entre con su contraseña, la base la trata como asesor.
set search_path = public;

alter table usuarios add column if not exists ve_operaciones boolean not null default false;

create table if not exists equipos_operaciones (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references usuarios(id) on delete cascade,
  huella text not null,                    -- sha256 de la llave que vive solo en ese equipo
  nombre text not null,
  estatus text not null default 'pendiente' check (estatus in ('pendiente', 'autorizado', 'quitado')),
  pedido timestamptz not null default now(),
  resuelto timestamptz, resuelto_por uuid references usuarios(id),
  ultimo timestamptz,
  unique (usuario_id, huella)
);
create table if not exists sesiones_operaciones (
  sesion uuid primary key,
  equipo_id bigint not null references equipos_operaciones(id) on delete cascade,
  creada timestamptz not null default now()
);
create index if not exists sesiones_operaciones_equipo on sesiones_operaciones (equipo_id);
alter table equipos_operaciones enable row level security;
alter table sesiones_operaciones enable row level security;
revoke all on equipos_operaciones, sesiones_operaciones from anon, authenticated;

create or replace function sesion_actual() returns uuid language sql stable set search_path = public as
$$ select nullif(auth.jwt()->>'session_id', '')::uuid $$;

create or replace function mi_rol() returns text language sql stable security definer set search_path = public as $$
  select case when u.ve_operaciones and u.rol::text = 'asesor' and exists (
      select 1 from sesiones_operaciones s join equipos_operaciones e on e.id = s.equipo_id
      where s.sesion = sesion_actual() and e.usuario_id = u.id and e.estatus = 'autorizado')
    then 'operaciones' else u.rol::text end
  from usuarios u where u.auth_id = auth.uid() and u.activo $$;

create or replace function puede_rh() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(mi_rol() in ('admin', 'rrhh', 'operaciones'), false)
      or exists (select 1 from usuarios where auth_id = auth.uid() and activo and ve_rh) $$;

-- Al abrir la app: ¿este equipo está autorizado? Si lo está, liga la sesión. Devuelve autorizado | pendiente | quitado | nuevo
create or replace function entrar_equipo_operaciones(p_llave text) returns text
language plpgsql security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); e equipos_operaciones; v_s uuid := sesion_actual();
begin
  if not exists (select 1 from usuarios where id = v_yo and ve_operaciones and rol::text = 'asesor') then return 'nuevo'; end if;
  select * into e from equipos_operaciones where usuario_id = v_yo and huella = encode(sha256(convert_to(coalesce(p_llave, ''), 'UTF8')), 'hex');
  if e.id is null then return 'nuevo'; end if;
  if e.estatus = 'autorizado' and v_s is not null then
    insert into sesiones_operaciones (sesion, equipo_id) values (v_s, e.id) on conflict (sesion) do update set equipo_id = excluded.equipo_id;
    update equipos_operaciones set ultimo = now() where id = e.id;
  end if;
  return e.estatus;
end $$;

create or replace function pedir_equipo_operaciones(p_llave text, p_nombre text) returns text
language plpgsql security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); v_est text;
begin
  if not exists (select 1 from usuarios where id = v_yo and ve_operaciones and rol::text = 'asesor') then raise exception 'Tu usuario no tiene Operaciones'; end if;
  if length(coalesce(p_llave, '')) < 32 then raise exception 'No se pudo identificar este equipo'; end if;
  if (select count(*) from equipos_operaciones where usuario_id = v_yo and estatus = 'pendiente') >= 5 then raise exception 'Ya tienes varias solicitudes. Espera a que administración las revise.'; end if;
  insert into equipos_operaciones (usuario_id, huella, nombre) values (v_yo, encode(sha256(convert_to(p_llave, 'UTF8')), 'hex'), left(coalesce(nullif(trim(p_nombre), ''), 'Equipo'), 60))
    on conflict (usuario_id, huella) do update set estatus = case when equipos_operaciones.estatus = 'quitado' then 'pendiente' else equipos_operaciones.estatus end, pedido = now(), nombre = excluded.nombre
    returning estatus into v_est;
  return v_est;
end $$;

create or replace function lista_equipos_operaciones() returns table (id bigint, persona text, nombre text, estatus text, pedido timestamptz, ultimo timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, u.nombre, e.nombre, e.estatus, e.pedido, e.ultimo from equipos_operaciones e join usuarios u on u.id = e.usuario_id
  where es_admin() and e.estatus <> 'quitado' order by e.estatus = 'pendiente' desc, e.pedido desc $$;

create or replace function resolver_equipo_operaciones(p_id bigint, p_autorizar boolean) returns void
language plpgsql security definer set search_path = public as $$
declare e equipos_operaciones;
begin
  if not es_admin() then raise exception 'Solo administración autoriza equipos'; end if;
  update equipos_operaciones set estatus = case when p_autorizar then 'autorizado' else 'quitado' end, resuelto = now(), resuelto_por = mi_usuario() where id = p_id returning * into e;
  if e.id is null then raise exception 'Ese equipo ya no existe'; end if;
  if not p_autorizar then delete from sesiones_operaciones where equipo_id = e.id; delete from push_subs where usuario_id = e.usuario_id; end if;
  perform anotar(case when p_autorizar then 'equipo_operaciones_autorizado' else 'equipo_operaciones_quitado' end, null, e.nombre, jsonb_build_object('usuario_id', e.usuario_id, 'equipo', e.nombre));
end $$;

revoke execute on function sesion_actual(), entrar_equipo_operaciones(text), pedir_equipo_operaciones(text, text), lista_equipos_operaciones(), resolver_equipo_operaciones(bigint, boolean) from public, anon;
grant execute on function sesion_actual(), entrar_equipo_operaciones(text), pedir_equipo_operaciones(text, text), lista_equipos_operaciones(), resolver_equipo_operaciones(bigint, boolean) to authenticated;
