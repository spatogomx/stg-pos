-- STG POS · Migración 44 (24-dic-2026): elegir en qué sucursales va cada producto
-- "Va en la sucursal" = tiene renglón de inventario ahí y no está marcado como excluido.
-- Quitar un producto: si tiene 0 piezas se quita del todo; si tiene piezas deja de venderse
-- (sigue en el conteo hasta que se regresen a bodega).
set search_path = public;

create table if not exists producto_excluido (
  producto_id int not null references productos on delete cascade,
  ubicacion_id int not null references ubicaciones on delete cascade,
  creado timestamptz not null default now(),
  primary key (producto_id, ubicacion_id)
);
alter table producto_excluido enable row level security;
drop policy if exists "excluidos ver" on producto_excluido;
create policy "excluidos ver" on producto_excluido for select to authenticated using (true);

create or replace function asignar_producto_sucursal(p_producto int, p_ubic int, p_va boolean)
returns text language plpgsql security definer set search_path = public as $$
declare v_cant int; v_nom text; v_suc text;
begin
  if not es_admin() then raise exception 'Solo administración puede cambiar en qué sucursales va un producto'; end if;
  select nombre into v_nom from productos where id = p_producto;
  select nombre into v_suc from ubicaciones where id = p_ubic;
  if v_nom is null or v_suc is null then raise exception 'Producto o sucursal no encontrados'; end if;
  select cantidad into v_cant from inventario where producto_id = p_producto and ubicacion_id = p_ubic;

  if p_va then
    insert into inventario (ubicacion_id, producto_id, cantidad) values (p_ubic, p_producto, 0) on conflict do nothing;
    delete from producto_excluido where producto_id = p_producto and ubicacion_id = p_ubic;
    perform anotar('producto_asignado', p_ubic, v_nom, jsonb_build_object('producto_id', p_producto));
    return v_nom || ' ya va en ' || v_suc;
  end if;

  if coalesce(v_cant, 0) = 0 then
    delete from inventario where producto_id = p_producto and ubicacion_id = p_ubic;
    delete from producto_excluido where producto_id = p_producto and ubicacion_id = p_ubic;
    perform anotar('producto_quitado', p_ubic, v_nom, jsonb_build_object('producto_id', p_producto));
    return v_nom || ' ya no va en ' || v_suc;
  end if;

  insert into producto_excluido (producto_id, ubicacion_id) values (p_producto, p_ubic) on conflict do nothing;
  perform anotar('producto_quitado', p_ubic, v_nom, jsonb_build_object('producto_id', p_producto, 'piezas', v_cant));
  return v_nom || ' ya no se vende en ' || v_suc || '. Todavía tiene ' || v_cant || ' pieza(s): mándalas a bodega con un traspaso.';
end $$;
grant execute on function asignar_producto_sucursal(int, int, boolean) to authenticated;

select 'listo' as migracion_44;
