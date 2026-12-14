-- STG POS · Migración 11 (14-dic-2026): el conteo de inventario al abrir/cerrar se puede apagar mientras se prueba la app
insert into config values ('conteo_obligatorio', 'false') on conflict (clave) do update set valor = 'false';

create or replace function guardar_conteo(p_turno int, p_ubic int, p_momento text, p_conteo jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare r record; c jsonb; v_falt int := 0; v_oblig boolean;
begin
  select coalesce((valor::text)::boolean, true) into v_oblig from config where clave = 'conteo_obligatorio';
  if not coalesce(v_oblig, true) and jsonb_array_length(coalesce(p_conteo, '[]')) = 0 then return 0; end if;
  for r in select i.producto_id, i.cantidad, p.nombre from inventario i join productos p on p.id = i.producto_id
           where i.ubicacion_id = p_ubic and not p.es_paquete loop
    select x.value into c from jsonb_array_elements(coalesce(p_conteo,'[]')) x where (x.value->>'producto_id')::int = r.producto_id limit 1;
    if c is null or c->>'contado' is null or c->>'contado' = '' then
      raise exception 'Falta contar: %', r.nombre; end if;
    if (c->>'contado')::int < r.cantidad then
      v_falt := v_falt + 1;
      if length(trim(coalesce(c->>'comentario',''))) < 3 then
        raise exception 'Explica por qué faltan piezas de %', r.nombre; end if;
    end if;
    insert into conteos_inventario (turno_id, ubicacion_id, momento, producto_id, sistema, contado, comentario, usuario_id, estatus)
    values (p_turno, p_ubic, p_momento, r.producto_id, r.cantidad, (c->>'contado')::int, nullif(trim(c->>'comentario'),''), mi_usuario(),
            case when (c->>'contado')::int = r.cantidad then 'sin_diferencia' else 'pendiente' end);
  end loop;
  return v_falt;
end $$;
revoke all on function guardar_conteo(int, int, text, jsonb) from public, anon, authenticated;
