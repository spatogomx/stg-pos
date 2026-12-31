-- STG POS · Migración 72: cambio de producto y devolución parcial
-- Un cambio es un recibo nuevo ligado al original: lo que regresa va en negativo, lo que se lleva en positivo, y solo se cobra la diferencia.
-- Así no se altera ningún día ya cerrado.
set search_path = public;

-- Regla inicial = la que ya dice el recibo impreso: 24 horas y sin devolución de dinero. Fuera de eso, solo administración.
insert into config (clave, valor) values ('politica_cambios', '{"dias": 1, "reembolso": false}') on conflict (clave) do nothing;

alter table ventas add column if not exists cambio_de bigint references ventas;
create index if not exists ventas_cambio_de on ventas (cambio_de) where cambio_de is not null;
alter table autorizaciones drop constraint if exists autorizaciones_tipo_check;
alter table autorizaciones add constraint autorizaciones_tipo_check check (tipo in ('bajo_minimo', 'cancelacion', 'cambio'));

create table if not exists cambio_items (
  id bigserial primary key,
  cambio_id bigint not null references ventas on delete cascade,     -- el recibo del cambio
  venta_item_id bigint not null references venta_items on delete cascade,  -- el renglón original que regresa
  cantidad int not null check (cantidad > 0),
  estado text not null check (estado in ('bueno', 'danado'))
);
create index if not exists cambio_items_original on cambio_items (venta_item_id);
alter table cambio_items enable row level security;
revoke all on cambio_items from anon, authenticated;

create or replace function cambio_info(p_venta bigint) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v ventas; pol jsonb := (select valor from config where clave = 'politica_cambios');
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select * into v from ventas where id = p_venta;
  if v.id is null then return null; end if;
  return jsonb_build_object('id', v.id, 'codigo', v.codigo, 'estatus', v.estatus, 'politica', pol,
    'activa', funcion_activa('cambios'),
    'a_tiempo', now() <= v.fecha + make_interval(hours => round(24 * (pol->>'dias')::numeric)::int),
    'cambio_de', (select codigo from ventas where id = v.cambio_de),
    'cambios', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'codigo', c.codigo, 'fecha', c.fecha, 'total', c.total) order by c.fecha), '[]') from ventas c where c.cambio_de = v.id),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', vi.id, 'nombre', p.nombre, 'precio', vi.precio_unitario, 'cantidad', vi.cantidad,
                'disponible', vi.cantidad - coalesce((select sum(ci.cantidad) from cambio_items ci where ci.venta_item_id = vi.id), 0)) order by vi.id), '[]')
              from venta_items vi join productos p on p.id = vi.producto_id where vi.venta_id = v.id and vi.cantidad > 0));
end $$;

create or replace function registrar_cambio(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v ventas; pol jsonb := (select valor from config where clave = 'politica_cambios'); a autorizaciones;
  v_clave text := nullif(p->>'clave', ''); v_res jsonb; v_ubic int := (p->>'ubicacion_id')::int; v_turno int;
  it jsonb; vi record; pr record; comp record; v_cant int; v_regresa numeric := 0; v_nuevo numeric := 0; v_minimo numeric := 0; v_total numeric; v_pagado numeric;
  v_id bigint; v_cod text; v_costo numeric; v_admin boolean := es_admin(); v_atiempo boolean; v_metodo text := nullif(p->>'reembolso_metodo', '');
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if v_clave is null then raise exception 'Falta la clave del cambio'; end if;
  perform pg_advisory_xact_lock(hashtext('cambio:' || v_clave));
  select resultado into v_res from operaciones_unicas where clave = 'cambio:' || v_clave;
  if v_res is not null then return v_res || '{"repetida": true}'; end if;
  if not funcion_activa('cambios') then raise exception 'Los cambios todavía no están activados. Pídelo a administración.'; end if;
  if length(trim(coalesce(p->>'motivo', ''))) < 5 then raise exception 'Escribe el motivo del cambio'; end if;

  select * into v from ventas where id = (p->>'venta_id')::bigint for update;
  if v.id is null then raise exception 'No encontré la venta'; end if;
  if v.estatus <> 'liquidada' then raise exception 'Solo se cambian productos de ventas pagadas por completo'; end if;
  if jsonb_array_length(coalesce(p->'devueltos', '[]')) = 0 then raise exception 'Elige qué producto regresa'; end if;
  if (select count(*) <> count(distinct x->>'item_id') from jsonb_array_elements(p->'devueltos') x) then raise exception 'Hay un producto repetido en lo que regresa'; end if;

  for it in select * from jsonb_array_elements(p->'devueltos') loop
    select i.*, pp.nombre into vi from venta_items i join productos pp on pp.id = i.producto_id where i.id = (it->>'item_id')::bigint and i.venta_id = v.id and i.cantidad > 0;
    if vi.id is null then raise exception 'Ese producto no es de esta venta'; end if;
    v_cant := (it->>'cantidad')::int;
    if coalesce(v_cant, 0) < 1 or v_cant > vi.cantidad - coalesce((select sum(cantidad) from cambio_items where venta_item_id = vi.id), 0) then
      raise exception 'De % ya no quedan tantas piezas por cambiar', vi.nombre; end if;
    if coalesce(it->>'estado', '') not in ('bueno', 'danado') then raise exception 'Indica cómo regresa %', vi.nombre; end if;
    v_regresa := v_regresa + v_cant * vi.precio_unitario;
  end loop;
  for it in select * from jsonb_array_elements(coalesce(p->'nuevos', '[]')) loop
    select * into pr from productos where id = (it->>'producto_id')::int and activo;
    if pr.id is null then raise exception 'Uno de los productos nuevos no está activo'; end if;
    if coalesce((it->>'cantidad')::int, 0) < 1 or coalesce((it->>'precio_unitario')::numeric, -1) < 0 then raise exception 'Revisa cantidad y precio de %', pr.nombre; end if;
    v_nuevo := v_nuevo + (it->>'cantidad')::int * (it->>'precio_unitario')::numeric;
    -- Mínimo del producto; si es reposición del mismo producto, basta lo que ya había pagado
    v_minimo := v_minimo + (it->>'cantidad')::int * least(pr.precio_minimo, coalesce((select min(i.precio_unitario) from venta_items i
      join jsonb_array_elements(p->'devueltos') d on (d->>'item_id')::bigint = i.id where i.producto_id = pr.id), pr.precio_minimo));
  end loop;
  v_total := round(v_nuevo - v_regresa, 2);
  v_atiempo := now() <= v.fecha + make_interval(hours => round(24 * (pol->>'dias')::numeric)::int);

  -- Permiso: gerente o administración directo; un asesor necesita la autorización de exactamente este cambio
  if not es_gerente() then
    select * into a from autorizaciones where id = nullif(p->>'autorizacion_id', '')::bigint and tipo = 'cambio' and estatus = 'aprobada' and usada_en is null
       and (detalle->>'venta_id')::bigint = v.id and detalle->'devueltos' = p->'devueltos' and detalle->'nuevos' = coalesce(p->'nuevos', '[]') for update;
    if a.id is null then raise exception 'Necesitas la autorización del gerente para este cambio'; end if;
    v_admin := exists (select 1 from usuarios where id = a.resuelto_por and rol = 'admin');
  end if;
  if not v_atiempo and not v_admin then raise exception 'Ya pasó el plazo para cambios. Solo administración puede autorizarlo.'; end if;
  if v_total < 0 and not coalesce((pol->>'reembolso')::boolean, false) and not v_admin then
    raise exception 'Regresar dinero solo lo autoriza administración. El cambio debe ser por producto de igual o mayor valor.'; end if;

  if v_nuevo < v_minimo - 0.01 and not v_admin then raise exception 'Lo que se lleva está abajo del mínimo. Solo administración puede autorizarlo.'; end if;

  select id into v_turno from turnos where ubicacion_id = v_ubic and cerrado is null;
  if v_turno is null and not coalesce((select vende_sin_turno from usuarios where id = mi_usuario()), false) then raise exception 'Primero abre el día en esta sucursal'; end if;

  if exists (select 1 from jsonb_array_elements(coalesce(p->'pagos', '[]')) x where coalesce((x->>'monto')::numeric, 0) <= 0) then raise exception 'Revisa los montos del pago'; end if;
  select coalesce(sum((x->>'monto')::numeric), 0) into v_pagado from jsonb_array_elements(coalesce(p->'pagos', '[]')) x;
  if v_total > 0 and abs(v_pagado - v_total) > 0.01 then raise exception 'La diferencia por cobrar es $%', v_total; end if;
  if v_total <= 0 and v_pagado > 0 then raise exception 'Este cambio no lleva cobro'; end if;
  if v_total < 0 and coalesce(v_metodo, '') not in ('efectivo', 'tarjeta_credito', 'tarjeta_debito', 'transferencia') then raise exception 'Elige cómo se regresa el dinero'; end if;

  v_cod := siguiente_folio(v_ubic);
  -- Sin cliente al insertar: un cambio no es una compra nueva para el CRM. El cliente se pone enseguida.
  insert into ventas (codigo, ubicacion_id, turno_id, tipo, estatus, total, pagado, comentarios, cambio_de)
  values (v_cod, v_ubic, v_turno, 'venta', 'liquidada', v_total, 0, 'CAMBIO de ' || v.codigo || ': ' || trim(p->>'motivo'), v.id) returning id into v_id;
  update ventas set cliente_id = v.cliente_id, cliente_nombre = v.cliente_nombre where id = v_id;

  for it in select * from jsonb_array_elements(p->'devueltos') loop
    select i.*, pp.es_paquete, pp.nombre into vi from venta_items i join productos pp on pp.id = i.producto_id where i.id = (it->>'item_id')::bigint;
    v_cant := (it->>'cantidad')::int;
    for comp in select producto_id, cantidad * v_cant as n from paquete_componentes where vi.es_paquete and paquete_id = vi.producto_id
                union all select vi.producto_id, v_cant where not vi.es_paquete loop
      perform mover_inventario(v_ubic, comp.producto_id, comp.n, 'devolucion', v_cod, 'Cambio de ' || v.codigo);
      if it->>'estado' = 'danado' then perform mover_inventario(v_ubic, comp.producto_id, -comp.n, 'merma', v_cod, 'Regresó abierto o dañado: ' || trim(p->>'motivo')); end if;
    end loop;
    insert into cambio_items (cambio_id, venta_item_id, cantidad, estado) values (v_id, vi.id, v_cant, it->>'estado');
    -- Mínimo = lo que pagó (no castiga la comisión del cambio). Dañado: el costo no se recupera.
    insert into venta_items (venta_id, producto_id, cantidad, precio_lista, precio_unitario, precio_minimo, costo)
    values (v_id, vi.producto_id, -v_cant, vi.precio_lista, vi.precio_unitario, vi.precio_unitario, case when it->>'estado' = 'danado' then 0 else vi.costo end);
  end loop;
  for it in select * from jsonb_array_elements(coalesce(p->'nuevos', '[]')) loop
    select * into pr from productos where id = (it->>'producto_id')::int;
    v_costo := pr.costo;
    if pr.es_paquete then
      if not exists (select 1 from paquete_componentes where paquete_id = pr.id) then raise exception 'El paquete % no tiene productos asignados', pr.nombre; end if;
      select sum(pc.cantidad * p2.costo) into v_costo from paquete_componentes pc join productos p2 on p2.id = pc.producto_id where pc.paquete_id = pr.id;
    end if;
    for comp in select producto_id, cantidad * (it->>'cantidad')::int as n from paquete_componentes where pr.es_paquete and paquete_id = pr.id
                union all select pr.id, (it->>'cantidad')::int where not pr.es_paquete loop
      perform mover_inventario(v_ubic, comp.producto_id, -comp.n, 'venta', v_cod, 'Cambio de ' || v.codigo);
    end loop;
    insert into venta_items (venta_id, producto_id, cantidad, precio_lista, precio_unitario, precio_minimo, costo)
    values (v_id, pr.id, (it->>'cantidad')::int, pr.precio_lista, (it->>'precio_unitario')::numeric, pr.precio_minimo, coalesce(v_costo, 0));
  end loop;

  -- La diferencia cuenta para los mismos asesores de la venta original
  insert into venta_asesores (venta_id, usuario_id, porcentaje) select v_id, usuario_id, porcentaje from venta_asesores where venta_id = v.id;
  if v_total > 0 then
    insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id, terminal, msi)
    select v_id, v_ubic, v_turno, (x->>'metodo')::metodo_pago, (x->>'monto')::numeric, nullif(x->>'ultimos4', ''), mi_usuario(), nullif(x->>'terminal', ''),
           case when x->>'metodo' = 'tarjeta_credito' then coalesce(nullif(x->>'msi', '')::smallint, 0) else 0 end
      from jsonb_array_elements(p->'pagos') x;
  elsif v_total < 0 then
    insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, usuario_id, terminal)
    values (v_id, v_ubic, v_turno, v_metodo::metodo_pago, v_total, mi_usuario(), case when v_metodo like 'tarjeta%' then nullif(p->>'reembolso_terminal', '') end);
  end if;
  if a.id is not null then update autorizaciones set usada_en = v_id where id = a.id; end if;
  perform anotar('cambio', v_ubic, v_cod, jsonb_build_object('original', v.codigo, 'regresa', v_regresa, 'lleva', v_nuevo, 'diferencia', v_total, 'motivo', trim(p->>'motivo'), 'autorizacion', a.id));
  v_res := jsonb_build_object('id', v_id, 'codigo', v_cod, 'total', v_total);
  insert into operaciones_unicas (clave, usuario_id, resultado) values ('cambio:' || v_clave, mi_usuario(), v_res);
  return v_res;
end $$;

create or replace function fijar_politica_cambios(p_dias numeric, p_reembolso boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  if p_dias is null or p_dias < 0 or p_dias > 365 then raise exception 'Los días deben ir de 0 a 365'; end if;
  update config set valor = jsonb_build_object('dias', p_dias, 'reembolso', coalesce(p_reembolso, false)), actualizado = now() where clave = 'politica_cambios';
  perform anotar('politica_cambios', null, null, jsonb_build_object('dias', p_dias, 'reembolso', p_reembolso));
end $$;

-- Cancelar: una venta con cambios (o un cambio) no se cancela completa; y lo cobrado en dólares se regresa en dólares, no en pesos
do $$ declare d text; n text; begin
  d := pg_get_functiondef('cancelar_venta(bigint,text,bigint)'::regprocedure);
  if position('ya tiene un cambio' in d) = 0 then
    n := replace(d, $q$raise exception 'Las ventas de MasterPOS no se cancelan aquí'; end if;$q$,
      $q$raise exception 'Las ventas de MasterPOS no se cancelan aquí'; end if;
  if v.cambio_de is not null or exists (select 1 from ventas where cambio_de = v.id) then
    raise exception 'Esta venta ya tiene un cambio: no se puede cancelar completa. Corrígelo con otro cambio.'; end if;$q$);
    if n = d then raise exception 'No se pudo proteger cancelar_venta'; end if;
    execute n; d := n;
  end if;
  if position('group by metodo, moneda' in d) = 0 then
    n := replace(d, $q$insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id)
  select p_venta, v.ubicacion_id, v_turno, metodo, -sum(monto), max(ultimos4), mi_usuario()
  from pagos where venta_id = p_venta group by metodo having sum(monto) <> 0;$q$,
      $q$insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id, moneda, monto_moneda, tipo_cambio, terminal, msi)
  select p_venta, v.ubicacion_id, v_turno, metodo, -sum(monto), max(ultimos4), mi_usuario(), moneda, -sum(monto_moneda), max(tipo_cambio), terminal, msi
  from pagos where venta_id = p_venta group by metodo, moneda, terminal, msi having sum(monto) <> 0;$q$);
    if n = d then raise exception 'No se pudo corregir el reembolso en cancelar_venta'; end if;
    execute n;
  end if;
end $$;

-- Un cambio no cuenta como demo ni como ticket nuevo
do $$ declare d text; n text; begin
  d := pg_get_functiondef('crm_piso_base(date,date,uuid)'::regprocedure);
  if position('v.cambio_de is null' in d) = 0 then
    n := replace(d, 'and v.masterpos_id is null and v.total > 0', 'and v.masterpos_id is null and v.cambio_de is null and v.total > 0');
    if n = d then raise exception 'No se pudo ajustar crm_piso_base'; end if; execute n;
  end if;
  d := pg_get_functiondef('tablero_operaciones(date)'::regprocedure);
  if position('v.cambio_de is null' in d) = 0 then
    n := replace(d, $q$where v.estatus not in ('cancelada', 'devuelta') and dia_mx(v.fecha) between v_lun and v_corte$q$,
                    $q$where v.estatus not in ('cancelada', 'devuelta') and v.cambio_de is null and dia_mx(v.fecha) between v_lun and v_corte$q$);
    if n = d then raise exception 'No se pudo ajustar tablero_operaciones'; end if; execute n;
  end if;
end $$;

revoke execute on function cambio_info(bigint), registrar_cambio(jsonb), fijar_politica_cambios(numeric, boolean) from public, anon;
grant execute on function cambio_info(bigint), registrar_cambio(jsonb), fijar_politica_cambios(numeric, boolean) to authenticated;

select 'MIGRACIÓN 72 LISTA: cambios y devoluciones' as resultado;
