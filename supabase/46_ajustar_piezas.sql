-- STG POS · Migración 46 (24-dic-2026): Tom y Yuval pueden corregir las piezas de un producto en una sucursal
-- Queda como movimiento "ajuste manual" con motivo, en la bitácora y en el modelo de proyecciones.
set search_path = public;

create or replace function fijar_piezas(p_ubic int, p_prod int, p_cantidad int, p_motivo text)
returns int language plpgsql security definer set search_path = public as $$
declare v_antes int;
begin
  if not es_admin() then raise exception 'Solo administración puede corregir piezas'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo del ajuste'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'La cantidad no puede ser negativa'; end if;
  select cantidad into v_antes from inventario where ubicacion_id = p_ubic and producto_id = p_prod;
  if coalesce(v_antes, 0) = p_cantidad then return p_cantidad; end if;
  perform mover_inventario(p_ubic, p_prod, p_cantidad - coalesce(v_antes, 0), 'ajuste_manual', 'AJUSTE', trim(p_motivo));
  return p_cantidad;
end $$;
grant execute on function fijar_piezas(int, int, int, text) to authenticated;

-- Si ya corriste la 45, el registro de cambios de productos queda solo una vez
do $$ begin
  if exists (select 1 from pg_trigger where tgname = 'productos_bitacora') then
    drop trigger if exists bit_productos on productos;
  end if;
end $$;

select 'listo' as migracion_46;
