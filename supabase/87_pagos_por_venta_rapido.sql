-- STG POS · Migración 87: índice de pagos por venta
--  · Con el historial de las sucursales cerradas, el tablero de operaciones tardaba 8 s (límite de la app) porque
--    recorría todos los pagos por cada apartado abierto. No cambia datos ni permisos.
create index if not exists pagos_venta_fecha on public.pagos (venta_id, fecha);
