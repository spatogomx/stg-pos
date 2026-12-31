-- 69: Pedidos de proveedor (30-dic-2026)
-- Tom (o Claude a partir de la foto de la factura) carga lo que manda el proveedor; Gus lo cuenta a ciegas al llegar
-- y el sistema compara. Lo recibido entra al inventario de la bodega. Los costos solo los ve administración.

create table if not exists pedidos_proveedor (
  id serial primary key,
  proveedor text not null,
  factura text,
  fecha_factura date,
  destino_id int not null references ubicaciones,
  estatus text not null default 'por_recibir' check (estatus in ('por_recibir','recibido','con_diferencias','cerrado','cancelado')),
  notas text,
  creado timestamptz not null default now(),
  creado_por uuid references usuarios,
  recibido timestamptz,
  recibido_por uuid references usuarios,
  notas_recepcion text,
  resuelto timestamptz,
  resuelto_por uuid references usuarios,
  resolucion text
);
create table if not exists pedido_items (
  pedido_id int not null references pedidos_proveedor on delete cascade,
  producto_id int not null references productos,
  esperado int not null default 0,
  recibido int,
  costo numeric(12,2),
  nombre_factura text,
  primary key (pedido_id, producto_id)
);
alter table pedidos_proveedor enable row level security;
alter table pedido_items enable row level security;
-- Sin políticas de lectura: todo se ve por las funciones de abajo (así el costo nunca le llega a quien no debe)

create or replace function puede_pedidos() returns boolean language sql stable security definer set search_path = public as
$$ select es_admin() or puede_asignar() or coalesce(mi_rol(), '') in ('logistica', 'operaciones') $$;

-- Cargar un pedido: { proveedor, factura, fecha_factura, destino_id, notas, items: [{producto_id, cantidad, costo, nombre_factura}] }
create or replace function crear_pedido_proveedor(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_id int; it jsonb; v_dest int := nullif(p->>'destino_id','')::int;
begin
  if not (es_admin() or puede_asignar()) then raise exception 'Solo Tom, Yuval o Gus cargan pedidos de proveedor'; end if;
  if length(trim(coalesce(p->>'proveedor',''))) < 2 then raise exception 'Escribe el proveedor'; end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'El pedido no tiene productos'; end if;
  if v_dest is null then select id into v_dest from ubicaciones where tipo = 'bodega' and activa order by id limit 1; end if;
  if v_dest is null then raise exception 'Elige a dónde llega la mercancía'; end if;
  if nullif(trim(p->>'factura'),'') is not null and exists (select 1 from pedidos_proveedor where factura = trim(p->>'factura')
       and lower(proveedor) = lower(trim(p->>'proveedor')) and estatus <> 'cancelado') then
    raise exception 'Ya existe un pedido con la factura % de %', trim(p->>'factura'), trim(p->>'proveedor'); end if;
  insert into pedidos_proveedor (proveedor, factura, fecha_factura, destino_id, notas, creado_por)
  values (trim(p->>'proveedor'), nullif(trim(p->>'factura'),''), nullif(p->>'fecha_factura','')::date, v_dest, nullif(trim(p->>'notas'),''), mi_usuario())
  returning id into v_id;
  for it in select * from jsonb_array_elements(p->'items') loop
    if coalesce((it->>'cantidad')::int, 0) < 1 then raise exception 'Cantidad inválida en %', coalesce(it->>'nombre_factura', it->>'producto_id'); end if;
    if not exists (select 1 from productos where id = (it->>'producto_id')::int) then raise exception 'Producto no encontrado: %', coalesce(it->>'nombre_factura', it->>'producto_id'); end if;
    insert into pedido_items (pedido_id, producto_id, esperado, costo, nombre_factura)
    values (v_id, (it->>'producto_id')::int, (it->>'cantidad')::int, nullif(it->>'costo','')::numeric, nullif(trim(it->>'nombre_factura'),''))
    on conflict (pedido_id, producto_id) do update set esperado = pedido_items.esperado + excluded.esperado;
  end loop;
  perform anotar('pedido_proveedor', v_dest, 'PP-' || v_id, jsonb_build_object('proveedor', p->>'proveedor', 'factura', p->>'factura'));
  return v_id;
end $$;

-- Lista de pedidos. A quien recibe y aún no cuenta, NO se le dicen las cantidades esperadas (conteo a ciegas)
create or replace function pedidos_lista(p_estatus text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_adm boolean := es_admin();
begin
  if not puede_pedidos() then raise exception 'No tienes acceso a pedidos de proveedor'; end if;
  return (select coalesce(jsonb_agg(x order by x.creado desc), '[]') from (
    select pp.id, pp.proveedor, pp.factura, pp.fecha_factura, pp.estatus, pp.notas, pp.creado, pp.recibido, pp.notas_recepcion, pp.resolucion,
           u.nombre as destino, pp.destino_id, uc.nombre as creo, ur.nombre as recibio,
           (select coalesce(jsonb_agg(jsonb_build_object('producto_id', i.producto_id, 'nombre', pr.nombre, 'sku', pr.sku, 'nombre_factura', i.nombre_factura,
              'esperado', case when pp.estatus = 'por_recibir' and not v_adm then null else i.esperado end,
              'recibido', i.recibido, 'costo', case when v_adm then i.costo end) order by pr.nombre), '[]')
              from pedido_items i join productos pr on pr.id = i.producto_id where i.pedido_id = pp.id) as items,
           (select count(*) from pedido_items i where i.pedido_id = pp.id) as productos,
           case when v_adm then (select sum(i.esperado * coalesce(i.costo,0)) from pedido_items i where i.pedido_id = pp.id) end as costo_total
    from pedidos_proveedor pp join ubicaciones u on u.id = pp.destino_id
    left join usuarios uc on uc.id = pp.creado_por left join usuarios ur on ur.id = pp.recibido_por
    where (p_estatus is null or pp.estatus = p_estatus) and pp.creado > now() - interval '400 days'
    limit 300) x);
end $$;

-- Recepción a ciegas: { items: [{producto_id, cantidad}], notas }. Los productos que no venían en la factura también se pueden agregar
create or replace function recibir_pedido_proveedor(p_id int, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pp record; it jsonb; v_dif boolean; r record; v_faltan int; v_sobran int;
begin
  if not puede_pedidos() then raise exception 'No tienes acceso a pedidos de proveedor'; end if;
  select * into pp from pedidos_proveedor where id = p_id for update;
  if pp.id is null or pp.estatus <> 'por_recibir' then raise exception 'El pedido no existe o ya se recibió'; end if;
  for it in select * from jsonb_array_elements(coalesce(p->'items','[]')) loop
    if coalesce((it->>'cantidad')::int, -1) < 0 then raise exception 'Cantidad inválida'; end if;
    insert into pedido_items (pedido_id, producto_id, esperado, recibido) values (p_id, (it->>'producto_id')::int, 0, (it->>'cantidad')::int)
    on conflict (pedido_id, producto_id) do update set recibido = excluded.recibido;
  end loop;
  if exists (select 1 from pedido_items where pedido_id = p_id and recibido is null) then
    raise exception 'Cuenta todos los productos (pon 0 si no llegó alguno)'; end if;
  for r in select * from pedido_items where pedido_id = p_id and recibido > 0 loop
    perform mover_inventario(pp.destino_id, r.producto_id, r.recibido, 'pedido_entrada', 'PP-' || p_id, pp.proveedor || coalesce(' · factura ' || pp.factura, ''));
  end loop;
  select count(*) filter (where recibido < esperado), count(*) filter (where recibido > esperado) into v_faltan, v_sobran from pedido_items where pedido_id = p_id;
  v_dif := v_faltan + v_sobran > 0;
  update pedidos_proveedor set estatus = case when v_dif then 'con_diferencias' else 'recibido' end, recibido = now(), recibido_por = mi_usuario(),
         notas_recepcion = nullif(trim(p->>'notas'),'') where id = p_id;
  return jsonb_build_object('diferencias', v_dif, 'faltan', v_faltan, 'sobran', v_sobran);
end $$;

-- Administración cierra las diferencias (reclamo al proveedor, nota de crédito, etc.)
create or replace function resolver_pedido_proveedor(p_id int, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración cierra diferencias de pedidos'; end if;
  if length(trim(coalesce(p_nota,''))) < 5 then raise exception 'Escribe qué se hizo con la diferencia'; end if;
  update pedidos_proveedor set estatus = 'cerrado', resuelto = now(), resuelto_por = mi_usuario(), resolucion = trim(p_nota)
   where id = p_id and estatus = 'con_diferencias';
  if not found then raise exception 'Este pedido no tiene diferencias pendientes'; end if;
end $$;

create or replace function cancelar_pedido_proveedor(p_id int, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or puede_asignar()) then raise exception 'Solo Tom, Yuval o Gus cancelan pedidos'; end if;
  if length(trim(coalesce(p_motivo,''))) < 5 then raise exception 'Escribe el motivo'; end if;
  update pedidos_proveedor set estatus = 'cancelado', notas = concat_ws(' | ', notas, 'CANCELADO: ' || trim(p_motivo)) where id = p_id and estatus = 'por_recibir';
  if not found then raise exception 'Solo se cancelan pedidos que aún no se reciben'; end if;
end $$;

grant execute on function puede_pedidos(), crear_pedido_proveedor(jsonb), pedidos_lista(text), recibir_pedido_proveedor(int, jsonb),
  resolver_pedido_proveedor(int, text), cancelar_pedido_proveedor(int, text) to authenticated;

select 'PEDIDOS DE PROVEEDOR: LISTO' as resultado;
