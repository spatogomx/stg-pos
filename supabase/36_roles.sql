-- STG POS · Migración 36 (24-dic-2026): roles nuevos
-- admin (solo Tom y Yuval) · gerente · asesor · rrhh · logistica · cc_asesor · cc_gerente · operaciones
set search_path = public;

alter type rol_usuario add value if not exists 'rrhh';
alter type rol_usuario add value if not exists 'logistica';
alter type rol_usuario add value if not exists 'cc_asesor';
alter type rol_usuario add value if not exists 'cc_gerente';
alter type rol_usuario add value if not exists 'operaciones';

create or replace function mi_rol() returns text language sql stable security definer set search_path = public as
$$ select rol::text from usuarios where auth_id = auth.uid() and activo $$;
grant execute on function mi_rol() to authenticated;

-- Operaciones ve los equipos como un gerente (de todas las sucursales)
create or replace function es_gerente() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(mi_rol() in ('admin','gerente','operaciones'), false) $$;

-- Quién da seguimiento al equipo de piso (métricas por asesor, piso del equipo)
create or replace function ve_equipo() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(mi_rol() in ('admin','gerente','rrhh','operaciones'), false) $$;
grant execute on function ve_equipo() to authenticated;

-- Qué roles puede crear o editar cada quien
create or replace function puede_dar_rol(p_rol text) returns boolean language sql stable security definer set search_path = public as $$
  select case mi_rol()
    when 'admin' then true
    when 'rrhh' then p_rol = 'asesor'
    when 'operaciones' then p_rol in ('asesor','gerente','logistica','cc_asesor','cc_gerente')
    else false end $$;
create or replace function puede_gestionar_usuario(p_id uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from usuarios u where u.id = p_id and puede_dar_rol(u.rol::text)) $$;
grant execute on function puede_dar_rol(text), puede_gestionar_usuario(uuid) to authenticated;

create or replace function crear_usuario(p_usuario text, p_nombre text, p_rol text default 'asesor', p_nivel text default 'N1')
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid; v_u text := lower(regexp_replace(trim(coalesce(p_usuario,'')), '\s+', '', 'g'));
begin
  if not puede_dar_rol(p_rol) then raise exception 'No puedes crear usuarios con el rol %', p_rol; end if;
  if v_u = '' or trim(coalesce(p_nombre,'')) = '' then raise exception 'Pon usuario y nombre'; end if;
  if exists (select 1 from usuarios where usuario = v_u) then raise exception 'Ya existe el usuario %', v_u; end if;
  insert into usuarios (usuario, nombre, rol, nivel, activo, fecha_ingreso)
  values (v_u, trim(p_nombre), p_rol::rol_usuario, coalesce(nullif(p_nivel,''),'N1'), true, hoy_mx()) returning id into v;
  return v;
end $$;
-- Campos que RRHH y Operaciones pueden cambiar (los permisos especiales los maneja solo administración)
create or replace function actualizar_usuario(p_id uuid, p_campo text, p_valor text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not puede_gestionar_usuario(p_id) then raise exception 'No puedes editar a este usuario'; end if;
  if p_campo = 'rol' then
    if not puede_dar_rol(p_valor) then raise exception 'No puedes asignar el rol %', p_valor; end if;
    update usuarios set rol = p_valor::rol_usuario where id = p_id;
  elsif p_campo = 'nombre' then update usuarios set nombre = trim(p_valor) where id = p_id;
  elsif p_campo = 'nivel' then update usuarios set nivel = p_valor where id = p_id;
  elsif p_campo = 'fecha_ingreso' then update usuarios set fecha_ingreso = nullif(p_valor,'')::date where id = p_id;
  elsif p_campo = 'activo' then update usuarios set activo = p_valor::boolean where id = p_id;
  else raise exception 'Ese dato solo lo cambia administración'; end if;
end $$;
grant execute on function crear_usuario(text, text, text, text), actualizar_usuario(uuid, text, text) to authenticated;

-- Call center: su rol ya les da el CRM (agente o jefe)
create or replace function usuarios_rol_cc() returns trigger language plpgsql as $$
begin
  if new.rol::text = 'cc_asesor' and new.crm_rol is null then new.crm_rol := 'agente'; end if;
  if new.rol::text = 'cc_gerente' then new.crm_rol := 'jefe'; end if;
  return new;
end $$;
drop trigger if exists trg_usuarios_rol_cc on usuarios;
create trigger trg_usuarios_rol_cc before insert or update of rol on usuarios for each row execute function usuarios_rol_cc();

-- Piso del equipo y métricas por asesor: también gerentes, RRHH y Operaciones
do $$ declare d text; begin
  d := pg_get_functiondef('crm_piso_equipo(date,date,int)'::regprocedure);
  execute replace(d, 'if not es_admin() then raise exception', 'if not ve_equipo() then raise exception');
  d := pg_get_functiondef('metricas_asesores(date,date,date,date,int)'::regprocedure);
  execute replace(d, 'if not es_admin() then raise exception', 'if not (es_admin() or mi_rol() = ''operaciones'') then raise exception');
  -- Clientes: call center y operaciones ven toda la cartera
  d := pg_get_functiondef('clientes_resumen(text,text,int,int,int)'::regprocedure);
  execute replace(d, 'v_adm boolean := es_admin();', 'v_adm boolean := es_admin() or coalesce(mi_rol() in (''cc_asesor'',''cc_gerente'',''operaciones''), false);');
end $$;

-- Para revisar: quiénes son administradores hoy (deben quedar solo Tom y Yuval)
select usuario, nombre, rol from usuarios where rol = 'admin' and activo order by nombre;
