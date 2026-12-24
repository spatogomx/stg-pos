-- STG POS · Migración 41 (24-dic-2026): contraseña temporal 2027 para todos los asesores activos
-- La primera vez entran a Mi STG con 2027 y el sistema les obliga a crear la suya.
-- Mientras no la cambien, no pueden abrir/cerrar día, recibir mercancía ni consultar apartados o clientes con ella.
set search_path = public;

alter table usuarios add column if not exists cambiar_contrasena boolean not null default false;

-- 1) Poner 2027 a todos los asesores activos con acceso
update auth.users a
   set encrypted_password = extensions.crypt('2027', extensions.gen_salt('bf')),
       updated_at = now()
  from usuarios u
 where u.auth_id = a.id and u.rol = 'asesor' and u.activo;

update usuarios set cambiar_contrasena = true
 where rol = 'asesor' and activo and auth_id is not null;

-- 2) Se quita la marca solo si la contraseña ya no es la temporal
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

-- Quiénes quedaron con la contraseña temporal
select usuario, nombre from usuarios where cambiar_contrasena order by nombre;
