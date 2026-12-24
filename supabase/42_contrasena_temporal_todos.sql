-- STG POS · Migración 42 (24-dic-2026): contraseña temporal 2027 para TODOS los usuarios activos,
-- menos Tom y Yuval (usuarios tom, isaac, yuval). Incluye lo de la 41, así que basta con correr esta.
set search_path = public;

alter table usuarios add column if not exists cambiar_contrasena boolean not null default false;

update auth.users a
   set encrypted_password = extensions.crypt('2027', extensions.gen_salt('bf')),
       updated_at = now()
  from usuarios u
 where u.auth_id = a.id and u.activo
   and lower(u.usuario) not in ('tom', 'isaac', 'yuval');

update usuarios set cambiar_contrasena = true
 where activo and auth_id is not null
   and lower(usuario) not in ('tom', 'isaac', 'yuval');

create or replace function contrasena_ya_cambiada() returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare v boolean;
begin
  select a.encrypted_password <> extensions.crypt('2027', a.encrypted_password) into v
    from auth.users a where a.id = auth.uid();
  if coalesce(v, false) then
    update usuarios set cambiar_contrasena = false where auth_id = auth.uid();
  end if;
  return coalesce(v, false);
end $$;
grant execute on function contrasena_ya_cambiada() to authenticated;

-- Quiénes quedaron con 2027 (y quiénes NO, para revisar)
select usuario, nombre, rol, cambiar_contrasena as con_2027 from usuarios where activo order by cambiar_contrasena, rol, nombre;
