-- STG POS · Migración 31 (23-dic-2026): lista de conteo impresa al abrir el día
-- Por sucursal: si la lista impresa trae las piezas que debe haber (true) o sale en blanco para contar a ciegas (false)
alter table ubicaciones add column if not exists lista_con_cantidades boolean not null default true;
