-- Nota interna del producto (garantía, usos). La ve el equipo en la ficha de la caja; no sale en tickets ni se manda al cliente.
alter table productos add column if not exists nota text check (length(nota) <= 300);
grant select (nota) on productos to authenticated;
notify pgrst, 'reload schema';
