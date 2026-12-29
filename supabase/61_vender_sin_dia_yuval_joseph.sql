-- 61: Yuval y Joseph también venden en cualquier sucursal sin abrir el día (29-dic-2026, decisión de Tom)
update usuarios set vende_sin_turno = true
where activo and (lower(usuario) in ('tom', 'yuval') or nombre ilike 'yuval%' or usuario ilike 'joseph%' or nombre ilike 'joseph%');

select usuario, nombre, rol, vende_sin_turno from usuarios where vende_sin_turno order by nombre;
