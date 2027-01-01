-- STG POS · Migración 88: el producto apartado sigue en la tienda hasta que se liquida.
-- Se descuenta de lo que se puede vender desde que se aparta (así nadie lo vende dos veces), pero el conteo sí lo espera en la repisa.
-- No cambia ninguna existencia. Los apartados de antes del 31-dic-2026 al mediodía no se suman: esas piezas ya se ajustaron con las hojas de corte.
set search_path = public;

create index if not exists movimientos_inventario_ref on movimientos_inventario (referencia);

create or replace function piezas_apartadas(p_ubic int) returns table (producto_id int, piezas int)
language sql stable security definer set search_path = public as $$
  select m.producto_id, (-sum(m.cambio))::int
    from ventas v join movimientos_inventario m on m.referencia = v.codigo and m.ubicacion_id = v.ubicacion_id and m.tipo = 'venta'
   where mi_usuario() is not null and v.ubicacion_id = p_ubic and v.tipo = 'apartado' and v.estatus = 'abierta'
     and v.masterpos_id is null and v.fecha >= '2026-12-31 18:12+00'
   group by m.producto_id having sum(m.cambio) < 0
$$;
revoke all on function piezas_apartadas(int) from public, anon;
grant execute on function piezas_apartadas(int) to authenticated;

create or replace function guardar_conteo(p_turno int, p_ubic int, p_momento text, p_conteo jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare r record; c jsonb; v_falt int := 0; v_oblig boolean;
begin
  select coalesce((valor::text)::boolean, true) into v_oblig from config where clave = 'conteo_obligatorio';
  if not coalesce(v_oblig, true) and jsonb_array_length(coalesce(p_conteo, '[]')) = 0 then return 0; end if;
  for r in select i.producto_id, i.cantidad + coalesce(a.piezas, 0) as cantidad, p.nombre
             from inventario i join productos p on p.id = i.producto_id left join piezas_apartadas(p_ubic) a on a.producto_id = i.producto_id
            where i.ubicacion_id = p_ubic and not p.es_paquete and not p.es_servicio and p.activo loop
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
