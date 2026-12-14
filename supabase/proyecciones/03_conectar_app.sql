-- Conecta el módulo de proyecciones de Lía con la app (14-dic-2026)
set search_path = public;

-- La app lee el esquema "inventario" desde el servidor (service_role)
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, inventario';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';

-- Nombres de bodegas de la app
update inventario.sucursales set codigo = 'Bodega' where nombre = 'Storage' and codigo is null;
update inventario.sucursales set codigo = 'Bodega franquicias' where nombre = 'Bodega para franquicias' and codigo is null;

-- Cada movimiento de inventario de la app (venta, tester, traspaso, ajuste) pasa solo al modelo.
-- Si algo falla aquí, la venta NO se detiene.
create or replace function inventario.copiar_movimiento_app() returns trigger
language plpgsql security definer set search_path = inventario, public as $$
declare v_suc text; v_sku text; v_tipo text; v_imp numeric; v_lote text;
begin
  begin
    select nombre into v_suc from public.ubicaciones where id = NEW.ubicacion_id;
    select sku into v_sku from public.productos where id = NEW.producto_id;
    v_tipo := case NEW.tipo::text
      when 'venta' then 'venta' when 'tester' then 'tester'
      when 'traspaso_salida' then 'traspaso_salida' when 'traspaso_entrada' then 'traspaso_entrada'
      when 'pedido_entrada' then 'entrada_pedido' when 'devolucion' then 'devolucion' when 'cancelacion' then 'devolucion'
      when 'conteo_ajuste' then 'ajuste' when 'ajuste_manual' then 'ajuste' else null end;
    if v_tipo is null or v_sku is null or NEW.cambio = 0 then return NEW; end if;
    v_lote := 'app-' || NEW.id;
    insert into importacion_movimientos (lote, fecha, sucursal, sku, tipo, cantidad, importe_sin_iva, ticket, linea)
    values (v_lote, (NEW.fecha at time zone 'America/Mexico_City')::date::text, v_suc, v_sku, v_tipo,
            (case when v_tipo = 'ajuste' then NEW.cambio else abs(NEW.cambio) end)::text, v_imp::text,
            coalesce(NEW.referencia, 'MOV') || '-' || NEW.id, '1');
    perform procesar_importacion(v_lote);
  exception when others then null;
  end;
  return NEW;
end $$;

drop trigger if exists movimiento_a_proyecciones on public.movimientos_inventario;
create trigger movimiento_a_proyecciones after insert on public.movimientos_inventario
  for each row execute function inventario.copiar_movimiento_app();

-- El importe de la venta (sin IVA) se completa cuando se guarda la partida del ticket
create or replace function inventario.copiar_importe_app() returns trigger
language plpgsql security definer set search_path = inventario, public as $$
begin
  begin
    update inventario.movimientos m set importe_sin_iva = round(NEW.precio_unitario * NEW.cantidad / 1.16, 2)
    from public.ventas v, public.productos p
    where v.id = NEW.venta_id and p.id = NEW.producto_id
      and m.origen = 'plataforma' and m.tipo = 'venta' and m.sku = p.sku
      and m.ticket like v.codigo || '-%' and m.importe_sin_iva is null;
  exception when others then null;
  end;
  return NEW;
end $$;

drop trigger if exists partida_a_proyecciones on public.venta_items;
create trigger partida_a_proyecciones after insert on public.venta_items
  for each row execute function inventario.copiar_importe_app();

-- Ventas de MasterPOS del 24-nov a hoy (el Excel de Lía llegaba al 23-nov) para no dejar hueco
insert into inventario.importacion_movimientos (lote, fecha, sucursal, sku, tipo, cantidad, importe_sin_iva, ticket, linea)
select 'masterpos-24nov', (v.fecha at time zone 'America/Mexico_City')::date::text, u.nombre, p.sku, 'venta',
       vi.cantidad::text, round(vi.precio_unitario * vi.cantidad / 1.16, 2)::text, v.codigo,
       (row_number() over (partition by v.id order by vi.id))::text
from public.ventas v
join public.venta_items vi on vi.venta_id = v.id
join public.productos p on p.id = vi.producto_id
join public.ubicaciones u on u.id = v.ubicacion_id
where v.masterpos_id is not null and v.estatus = 'liquidada'
  and (v.fecha at time zone 'America/Mexico_City')::date between date '2026-11-24' and current_date
  and p.sku ~ '^[0-9]{8,14}$';
select * from inventario.procesar_importacion('masterpos-24nov');
