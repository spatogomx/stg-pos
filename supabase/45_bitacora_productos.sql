-- STG POS · Migración 45 (24-dic-2026): cada cambio a un producto queda en la bitácora
-- (nombre, SKU, marca, costo, precios, tester, activo): quién, cuándo, antes y después.
set search_path = public;

create or replace function bitacora_producto() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cambios jsonb := '{}'::jsonb; c text;
begin
  foreach c in array array['nombre','sku','proveedor','costo','precio_minimo','precio_lista','lleva_tester','activo','es_servicio'] loop
    if to_jsonb(old) -> c is distinct from to_jsonb(new) -> c then
      v_cambios := v_cambios || jsonb_build_object(c, jsonb_build_object('antes', to_jsonb(old) -> c, 'ahora', to_jsonb(new) -> c));
    end if;
  end loop;
  if v_cambios <> '{}'::jsonb then
    perform anotar('producto_editado', null, new.sku || ' · ' || new.nombre, v_cambios);
  end if;
  return new;
end $$;

drop trigger if exists productos_bitacora on productos;
create trigger productos_bitacora after update on productos for each row execute function bitacora_producto();

select 'listo' as migracion_45;
