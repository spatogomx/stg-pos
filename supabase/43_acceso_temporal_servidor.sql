-- STG POS · Migración 43 (24-dic-2026): el servidor puede dar acceso con contraseña temporal 2027
-- (para usuarios que no tenían acceso, como LeoM). Solo la usa el servidor, nadie desde la app.
set search_path = public;

alter table usuarios add column if not exists cambiar_contrasena boolean not null default false;

create or replace function fijar_contrasena_temporal(p_auth uuid) returns void
language sql security definer set search_path = public, extensions as $$
  update auth.users set encrypted_password = extensions.crypt('2027', extensions.gen_salt('bf')), updated_at = now() where id = p_auth;
  update usuarios set cambiar_contrasena = true where auth_id = p_auth;
$$;
revoke all on function fijar_contrasena_temporal(uuid) from public, anon, authenticated;
grant execute on function fijar_contrasena_temporal(uuid) to service_role;

select count(*) filter (where auth_id is null) as activos_sin_acceso from usuarios where activo;
