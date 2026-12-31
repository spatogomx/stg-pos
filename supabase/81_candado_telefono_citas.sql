-- STG POS · Migración 81: el teléfono de las citas ya no se lee directo de la tabla (se usa telefono_de_cita).
-- Una Agenda sin refrescar sale vacía hasta presionar F5.
set search_path = public;
revoke select on citas from authenticated;
grant select (id, ubicacion_id, cabina, inicio, duracion_min, cliente_id, cliente_nombre, servicio, facialista_id, estatus, notas, creado_por, creado, oportunidad_id) on citas to authenticated;
