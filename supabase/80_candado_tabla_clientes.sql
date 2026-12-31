-- STG POS · Migración 80: candado en las tablas. Se corre DESPUÉS de publicar la versión que usa la 79
-- (las pantallas anteriores leían la tabla de clientes directo).
set search_path = public;

drop policy if exists "leer autenticados" on clientes;
drop policy if exists "clientes leer" on clientes;
create policy "clientes leer" on clientes for select to authenticated using ((select ve_todos_clientes()) or es_mi_cliente(id));
drop policy if exists "clientes editar" on clientes;
create policy "clientes editar" on clientes for update to authenticated using ((select ve_todos_clientes()) or es_mi_cliente(id));

-- Las citas se siguen viendo; solo el teléfono deja de leerse directo
revoke select on citas from authenticated;
grant select (id, ubicacion_id, cabina, inicio, duracion_min, cliente_id, cliente_nombre, servicio, facialista_id, estatus, notas, creado_por, creado, oportunidad_id) on citas to authenticated;
