-- STG POS · Migración 32 (23-dic-2026): productos descontinuados y Primer Gel a Avologi
set search_path = public;

-- Descontinuados: ya no se venden ni se cuentan en sucursales; se conserva su historial y métricas
update productos set activo = false where sku in ('00000135', '00000215');  -- Golden Touch 24K Facial Mask, E - Eyepods

-- El Primer Gel Conductor es de Avologi (mismo prefijo y proveedor que los demás Avologi)
update productos set nombre = 'Avo - Primer Gel Conductor',
       proveedor = coalesce((select proveedor from productos where sku = '00000207'), proveedor)
 where sku = '00000109';

-- El conteo de apertura y cierre ya no pide productos inactivos
create or replace function guardar_conteo(p_turno int, p_ubic int, p_momento text, p_conteo jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare r record; c jsonb; v_falt int := 0; v_oblig boolean;
begin
  select coalesce((valor::text)::boolean, true) into v_oblig from config where clave = 'conteo_obligatorio';
  if not coalesce(v_oblig, true) and jsonb_array_length(coalesce(p_conteo, '[]')) = 0 then return 0; end if;
  for r in select i.producto_id, i.cantidad, p.nombre from inventario i join productos p on p.id = i.producto_id
           where i.ubicacion_id = p_ubic and not p.es_paquete and p.activo loop
    select x.value into c from jsonb_array_elements(coalesce(p_conteo,'[]')) x where (x.value->>'producto_id')::int = r.producto_id limit 1;
    if c is null or c->>'contado' is null or c->>'contado' = '' then
      raise exception 'Falta contar: %', r.nombre; end if;
    if (c->>'contado')::int < r.cantidad then v_falt := v_falt + 1; end if;
    insert into conteos_inventario (turno_id, ubicacion_id, momento, producto_id, sistema, contado, comentario, usuario_id, estatus)
    values (p_turno, p_ubic, p_momento, r.producto_id, r.cantidad, (c->>'contado')::int, nullif(trim(c->>'comentario'),''), mi_usuario(),
            case when (c->>'contado')::int = r.cantidad then 'sin_diferencia' else 'pendiente' end);
  end loop;
  return v_falt;
end $$;
revoke all on function guardar_conteo(int, int, text, jsonb) from public, anon, authenticated;

-- Para revisar: debe salir el Primer Gel ya como Avo y los dos descontinuados inactivos
select sku, nombre, proveedor, activo from productos where sku in ('00000109', '00000135', '00000215');
