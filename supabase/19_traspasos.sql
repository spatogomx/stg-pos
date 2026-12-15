-- 15-dic-2026: traspasos mejorados (recepción a ciegas, quien envía no recibe, diferencias que se resuelven, costo, historial)
set search_path = public;

alter table traspasos add column if not exists notas text;
alter table traspasos add column if not exists costo_total numeric(12,2);
alter table traspasos add column if not exists resuelto timestamptz;
alter table traspasos add column if not exists resuelto_por uuid references usuarios;
alter table traspasos add column if not exists resolucion text;
alter table traspaso_items add column if not exists costo numeric(12,2);
create index if not exists traspasos_destino_estatus on traspasos (destino_id, estatus);
create index if not exists traspasos_enviado on traspasos (enviado desc);

drop function if exists enviar_traspaso(int, int, jsonb);
create or replace function enviar_traspaso(p_origen int, p_destino int, p_items jsonb, p_notas text default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_id int; it jsonb; v_disp int; v_nom text; v_costo numeric; v_total numeric := 0;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if not (es_gerente() or puede_asignar()) then raise exception 'Solo gerentes o quien asigna mercancía pueden enviar traspasos'; end if;
  if p_origen = p_destino then raise exception 'El origen y el destino son la misma sucursal'; end if;
  if jsonb_array_length(coalesce(p_items,'[]')) = 0 then raise exception 'El traspaso no tiene productos'; end if;
  -- Primero se valida todo, para no dejar traspasos a medias
  for it in select * from jsonb_array_elements(p_items) loop
    if (it->>'cantidad')::int < 1 then raise exception 'Cantidad inválida'; end if;
    select coalesce(i.cantidad,0), p.nombre into v_disp, v_nom from productos p
      left join inventario i on i.producto_id = p.id and i.ubicacion_id = p_origen where p.id = (it->>'producto_id')::int;
    if coalesce(v_disp,0) < (it->>'cantidad')::int then
      raise exception 'No alcanza %: hay % y se quieren enviar %', v_nom, coalesce(v_disp,0), it->>'cantidad'; end if;
  end loop;
  insert into traspasos (origen_id, destino_id, enviado_por, notas) values (p_origen, p_destino, mi_usuario(), nullif(trim(p_notas),'')) returning id into v_id;
  for it in select * from jsonb_array_elements(p_items) loop
    select costo into v_costo from productos where id = (it->>'producto_id')::int;
    insert into traspaso_items (traspaso_id, producto_id, enviado, costo) values (v_id, (it->>'producto_id')::int, (it->>'cantidad')::int, v_costo);
    v_total := v_total + coalesce(v_costo,0) * (it->>'cantidad')::int;
    perform mover_inventario(p_origen, (it->>'producto_id')::int, -(it->>'cantidad')::int, 'traspaso_salida', 'TR-'||v_id);
  end loop;
  update traspasos set costo_total = v_total where id = v_id;
  return v_id;
end $$;

drop function if exists recibir_traspaso(int, jsonb);
-- Recepción a ciegas: quien recibe cuenta sin ver lo enviado; no puede ser quien lo mandó
create or replace function recibir_traspaso(p_id int, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare it record; t record; v_dif int := 0; v_rec int;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select * into t from traspasos where id = p_id and estatus = 'en_transito' for update;
  if t.id is null then raise exception 'Traspaso no encontrado o ya recibido'; end if;
  if t.enviado_por = mi_usuario() and not es_admin() then raise exception 'Quien envía no puede recibir su propio traspaso'; end if;
  for it in select ti.* from traspaso_items ti where ti.traspaso_id = p_id loop
    select coalesce((x->>'cantidad')::int, 0) into v_rec from jsonb_array_elements(p_items) x where (x->>'producto_id')::int = it.producto_id;
    v_rec := coalesce(v_rec, 0);
    if v_rec < 0 then raise exception 'Cantidad inválida'; end if;
    update traspaso_items set recibido = v_rec where traspaso_id = p_id and producto_id = it.producto_id;
    if v_rec > 0 then perform mover_inventario(t.destino_id, it.producto_id, v_rec, 'traspaso_entrada', 'TR-'||p_id); end if;
    if v_rec <> it.enviado then v_dif := v_dif + 1; end if;
  end loop;
  update traspasos set recibido = now(), recibido_por = mi_usuario(),
         estatus = case when v_dif > 0 then 'con_diferencias' else 'recibido' end where id = p_id;
  if v_dif > 0 then perform anotar('traspaso_con_diferencias', t.destino_id, 'TR-'||p_id, jsonb_build_object('productos_con_diferencia', v_dif)); end if;
  return jsonb_build_object('diferencias', v_dif);
end $$;

-- Administración decide qué pasó con la diferencia: regresar al origen (error de envío) o darla por perdida
create or replace function resolver_traspaso(p_id int, p_regresar boolean, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare t record; it record; d int;
begin
  if not (es_admin() or puede_asignar()) then raise exception 'Solo administración'; end if;
  select * into t from traspasos where id = p_id and estatus = 'con_diferencias' for update;
  if t.id is null then raise exception 'Ese traspaso no tiene diferencias pendientes'; end if;
  for it in select * from traspaso_items where traspaso_id = p_id and coalesce(recibido,0) <> enviado loop
    d := it.enviado - coalesce(it.recibido,0);   -- positivo = faltó, negativo = llegó de más
    if p_regresar then
      perform mover_inventario(t.origen_id, it.producto_id, d, 'ajuste_manual', 'TR-'||p_id, 'Diferencia de traspaso: ' || coalesce(p_nota,''));
    end if;
  end loop;
  update traspasos set estatus = 'resuelto', resuelto = now(), resuelto_por = mi_usuario(),
         resolucion = (case when p_regresar then 'Se ajustó el origen' else 'Se dio por perdida' end) || coalesce(': ' || p_nota, '') where id = p_id;
  perform anotar('traspaso_resuelto', t.destino_id, 'TR-'||p_id, jsonb_build_object('regresar', p_regresar, 'nota', p_nota));
end $$;

-- Cancelar un traspaso que no ha llegado: la mercancía regresa al origen
create or replace function cancelar_traspaso(p_id int, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare t record; it record;
begin
  select * into t from traspasos where id = p_id and estatus = 'en_transito' for update;
  if t.id is null then raise exception 'Solo se cancelan traspasos en tránsito'; end if;
  if not (es_admin() or t.enviado_por = mi_usuario()) then raise exception 'Solo quien lo envió o administración'; end if;
  for it in select * from traspaso_items where traspaso_id = p_id loop
    perform mover_inventario(t.origen_id, it.producto_id, it.enviado, 'ajuste_manual', 'TR-'||p_id, 'Traspaso cancelado');
  end loop;
  update traspasos set estatus = 'cancelado', resolucion = 'Cancelado: ' || coalesce(p_motivo,''), resuelto = now(), resuelto_por = mi_usuario() where id = p_id;
  perform anotar('traspaso_cancelado', t.origen_id, 'TR-'||p_id, jsonb_build_object('motivo', p_motivo));
end $$;

-- Lista para la pantalla de traspasos (sin cantidades enviadas cuando el que mira tiene que recibir a ciegas)
create or replace function lista_traspasos(p_desde date, p_hasta date, p_ubic int default null, p_estatus text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ver_todo boolean := es_gerente() or puede_asignar();
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  return (select coalesce(jsonb_agg(x order by x.enviado desc), '[]') from (
    select t.id, t.enviado, t.recibido, t.estatus, t.notas, t.resolucion, t.costo_total,
           t.origen_id, o.nombre as origen, t.destino_id, d.nombre as destino,
           ue.nombre as envio, ur.nombre as recibio,
           extract(day from (coalesce(t.recibido, now()) - t.enviado))::int as dias,
           (select coalesce(jsonb_agg(jsonb_build_object('producto_id', ti.producto_id, 'producto', p.nombre, 'sku', p.sku, 'imagen', p.imagen_url,
                    'enviado', case when ver_todo or t.estatus <> 'en_transito' then ti.enviado end, 'recibido', ti.recibido, 'costo', case when ver_todo then ti.costo end)
                    order by p.nombre), '[]')
              from traspaso_items ti join productos p on p.id = ti.producto_id where ti.traspaso_id = t.id) as items,
           case when ver_todo or t.estatus <> 'en_transito' then (select sum(enviado) from traspaso_items where traspaso_id = t.id) end as piezas
    from traspasos t join ubicaciones o on o.id = t.origen_id join ubicaciones d on d.id = t.destino_id
    left join usuarios ue on ue.id = t.enviado_por left join usuarios ur on ur.id = t.recibido_por
    where (t.enviado at time zone 'America/Mexico_City')::date between p_desde and p_hasta
      and (p_ubic is null or t.origen_id = p_ubic or t.destino_id = p_ubic)
      and (p_estatus is null or t.estatus = p_estatus)
    limit 500) x);
end $$;

grant execute on function enviar_traspaso(int, int, jsonb, text), recibir_traspaso(int, jsonb), resolver_traspaso(int, boolean, text),
  cancelar_traspaso(int, text), lista_traspasos(date, date, int, text) to authenticated;
