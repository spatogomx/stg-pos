-- 15-dic-2026: arqueo ciego, bitácora de auditoría, autorizaciones remotas, cancelaciones y checador
set search_path = public;

-- ───────── Arqueo ciego: el efectivo esperado solo lo ve administración ─────────
revoke execute on function efectivo_en_caja(int) from public, anon, authenticated;

create or replace function cortes_caja(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return (select coalesce(jsonb_agg(x order by x.fecha desc, x.sucursal), '[]') from (
    select t.id, t.fecha, u.nombre as sucursal, t.abierto, t.cerrado, ua.nombre as abrio, uc.nombre as cerro,
           t.efectivo_inicial, t.efectivo_contado, t.efectivo_sistema,
           case when t.cerrado is null then null else t.efectivo_contado - t.efectivo_sistema end as diferencia,
           t.retiro, t.notas,
           (select coalesce(sum(p.monto) filter (where p.metodo in ('tarjeta_credito','tarjeta_debito')),0) from pagos p where p.turno_id = t.id) as tarjeta,
           (select coalesce(sum(p.monto) filter (where p.metodo = 'transferencia'),0) from pagos p where p.turno_id = t.id) as transferencia
    from turnos t join ubicaciones u on u.id = t.ubicacion_id
    left join usuarios ua on ua.id = t.abierto_por left join usuarios uc on uc.id = t.cerrado_por
    where t.fecha between p_desde and p_hasta) x);
end $$;
grant execute on function cortes_caja(date, date) to authenticated;

-- ───────── Bitácora: quién hizo qué, sin poder borrarlo ─────────
create table if not exists bitacora (
  id bigserial primary key,
  fecha timestamptz not null default now(),
  usuario_id uuid references usuarios,
  ubicacion_id int references ubicaciones,
  accion text not null,
  referencia text,
  detalle jsonb
);
create index if not exists bitacora_fecha on bitacora (fecha desc);
alter table bitacora enable row level security;
drop policy if exists "bitacora admin" on bitacora;
create policy "bitacora admin" on bitacora for select to authenticated using (es_admin());
revoke insert, update, delete on bitacora from authenticated, anon;

create or replace function anotar(p_accion text, p_ubic int, p_ref text, p_detalle jsonb)
returns void language sql security definer set search_path = public as $$
  insert into bitacora (usuario_id, ubicacion_id, accion, referencia, detalle) values (mi_usuario(), p_ubic, p_accion, p_ref, p_detalle);
$$;
revoke execute on function anotar(text, int, text, jsonb) from public, anon, authenticated;

-- Cambios de precio o costo de productos
create or replace function bit_productos() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.precio_minimo is distinct from old.precio_minimo or new.precio_lista is distinct from old.precio_lista or new.costo is distinct from old.costo then
    perform anotar('precio_producto', null, new.sku, jsonb_build_object('producto', new.nombre,
      'minimo', jsonb_build_array(old.precio_minimo, new.precio_minimo), 'lista', jsonb_build_array(old.precio_lista, new.precio_lista),
      'costo', jsonb_build_array(old.costo, new.costo)));
  end if;
  return new;
end $$;
drop trigger if exists bit_productos on productos;
create trigger bit_productos after update on productos for each row execute function bit_productos();

-- Ajustes de inventario (no ventas): conteos, ajustes manuales, mermas
create or replace function bit_inventario() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo in ('ajuste_manual','conteo_ajuste','merma') then
    perform anotar('ajuste_inventario', new.ubicacion_id, new.referencia, jsonb_build_object('producto_id', new.producto_id, 'tipo', new.tipo, 'cambio', new.cambio, 'comentario', new.comentario));
  end if;
  return new;
end $$;
drop trigger if exists bit_inventario on movimientos_inventario;
create trigger bit_inventario after insert on movimientos_inventario for each row execute function bit_inventario();

-- Asesores que se quitan de una venta ya registrada
create or replace function bit_asesores() returns trigger language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select codigo, ubicacion_id into v from ventas where id = old.venta_id;
  perform anotar('quito_asesor', v.ubicacion_id, v.codigo, jsonb_build_object('asesor', (select nombre from usuarios where id = old.usuario_id), 'porcentaje', old.porcentaje));
  return old;
end $$;
drop trigger if exists bit_asesores on venta_asesores;
create trigger bit_asesores after delete on venta_asesores for each row execute function bit_asesores();

-- Cambios de rol o baja de usuarios
create or replace function bit_usuarios() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.rol is distinct from old.rol or new.activo is distinct from old.activo then
    perform anotar('usuario', null, new.usuario, jsonb_build_object('rol', jsonb_build_array(old.rol, new.rol), 'activo', jsonb_build_array(old.activo, new.activo)));
  end if;
  return new;
end $$;
drop trigger if exists bit_usuarios on usuarios;
create trigger bit_usuarios after update on usuarios for each row execute function bit_usuarios();

-- Cierres de caja con diferencia
create or replace function bit_turnos() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cerrado is not null and old.cerrado is null and abs(coalesce(new.efectivo_contado,0) - coalesce(new.efectivo_sistema,0)) >= 1 then
    perform anotar('cierre_con_diferencia', new.ubicacion_id, new.id::text, jsonb_build_object('contado', new.efectivo_contado, 'sistema', new.efectivo_sistema,
      'diferencia', new.efectivo_contado - new.efectivo_sistema));
  end if;
  return new;
end $$;
drop trigger if exists bit_turnos on turnos;
create trigger bit_turnos after update on turnos for each row execute function bit_turnos();

create or replace function ver_bitacora(p_desde date, p_hasta date, p_accion text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return (select coalesce(jsonb_agg(x order by x.fecha desc), '[]') from (
    select b.id, b.fecha, b.accion, b.referencia, b.detalle, us.nombre as usuario, ub.nombre as sucursal
    from bitacora b left join usuarios us on us.id = b.usuario_id left join ubicaciones ub on ub.id = b.ubicacion_id
    where (b.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
      and (p_accion is null or b.accion = p_accion)
    order by b.fecha desc limit 1000) x);
end $$;
grant execute on function ver_bitacora(date, date, text) to authenticated;

-- ───────── Autorizaciones remotas (venta abajo del mínimo y cancelaciones) ─────────
create table if not exists autorizaciones (
  id bigserial primary key,
  creada timestamptz not null default now(),
  tipo text not null check (tipo in ('bajo_minimo','cancelacion')),
  ubicacion_id int not null references ubicaciones,
  solicitado_por uuid references usuarios,
  detalle jsonb not null,
  estatus text not null default 'pendiente' check (estatus in ('pendiente','aprobada','rechazada')),
  resuelto_por uuid references usuarios,
  resuelta timestamptz,
  nota text,
  usada_en bigint
);
alter table autorizaciones enable row level security;
drop policy if exists "autorizaciones ver" on autorizaciones;
create policy "autorizaciones ver" on autorizaciones for select to authenticated using (es_gerente() or solicitado_por = mi_usuario());

create or replace function solicitar_autorizacion(p_tipo text, p_ubic int, p_detalle jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  insert into autorizaciones (tipo, ubicacion_id, solicitado_por, detalle) values (p_tipo, p_ubic, mi_usuario(), p_detalle) returning id into v_id;
  return v_id;
end $$;

create or replace function resolver_autorizacion(p_id bigint, p_aprobar boolean, p_nota text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if not es_gerente() then raise exception 'Solo gerentes y administración autorizan'; end if;
  update autorizaciones set estatus = case when p_aprobar then 'aprobada' else 'rechazada' end, resuelto_por = mi_usuario(), resuelta = now(), nota = p_nota
   where id = p_id and estatus = 'pendiente' returning * into a;
  if a.id is null then raise exception 'Esta solicitud ya se resolvió'; end if;
  perform anotar('autorizacion_' || a.estatus, a.ubicacion_id, a.tipo, a.detalle || jsonb_build_object('id', a.id, 'nota', p_nota));
end $$;
grant execute on function solicitar_autorizacion(text, int, jsonb), resolver_autorizacion(bigint, boolean, text) to authenticated;

-- ───────── Cancelar una venta del día (regresa mercancía y registra el reembolso) ─────────
create or replace function cancelar_venta(p_venta bigint, p_motivo text, p_autorizacion bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare v record; it record; comp record; v_turno int; a record;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if length(trim(coalesce(p_motivo,''))) < 5 then raise exception 'Escribe el motivo de la cancelación'; end if;
  select * into v from ventas where id = p_venta for update;
  if v.id is null or v.estatus = 'cancelada' then raise exception 'La venta no existe o ya estaba cancelada'; end if;
  if v.masterpos_id is not null then raise exception 'Las ventas de MasterPOS no se cancelan aquí'; end if;
  if not es_admin() and (v.fecha at time zone 'America/Mexico_City')::date <> (now() at time zone 'America/Mexico_City')::date then
    raise exception 'Solo se pueden cancelar ventas del mismo día. Para otras, habla con administración.'; end if;
  if not es_gerente() then
    select * into a from autorizaciones where id = p_autorizacion and tipo = 'cancelacion' and estatus = 'aprobada' and usada_en is null
      and (detalle->>'venta_id')::bigint = p_venta;
    if a.id is null then raise exception 'Necesitas autorización del gerente para cancelar'; end if;
    update autorizaciones set usada_en = p_venta where id = a.id;
  end if;
  select id into v_turno from turnos where ubicacion_id = v.ubicacion_id and cerrado is null;
  if v_turno is null then raise exception 'Abre el día en la sucursal para registrar el reembolso'; end if;

  for it in select vi.*, p.es_paquete from venta_items vi join productos p on p.id = vi.producto_id where vi.venta_id = p_venta loop
    if it.es_paquete then
      for comp in select * from paquete_componentes where paquete_id = it.producto_id loop
        perform mover_inventario(v.ubicacion_id, comp.producto_id, comp.cantidad * it.cantidad, 'cancelacion', v.codigo, 'Cancelación');
      end loop;
    else
      perform mover_inventario(v.ubicacion_id, it.producto_id, it.cantidad, 'cancelacion', v.codigo, 'Cancelación');
    end if;
  end loop;
  -- Reembolso con los mismos métodos con que se cobró
  insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id)
  select p_venta, v.ubicacion_id, v_turno, metodo, -sum(monto), max(ultimos4), mi_usuario()
  from pagos where venta_id = p_venta group by metodo having sum(monto) <> 0;
  update ventas set estatus = 'cancelada', pagado = 0, comentarios = concat_ws(' | ', comentarios, 'CANCELADA: ' || trim(p_motivo)) where id = p_venta;
  perform anotar('cancelacion', v.ubicacion_id, v.codigo, jsonb_build_object('total', v.total, 'pagado', v.pagado, 'motivo', p_motivo, 'autorizacion', p_autorizacion));
end $$;
grant execute on function cancelar_venta(bigint, text, bigint) to authenticated;

-- ───────── Checador: entrada/salida con foto en la caja de la sucursal ─────────
alter table asistencia add column if not exists foto text;
create index if not exists asistencia_fecha on asistencia (fecha);
insert into storage.buckets (id, name, public) values ('asistencia', 'asistencia', false) on conflict (id) do nothing;
drop policy if exists "fotos asistencia subir" on storage.objects;
create policy "fotos asistencia subir" on storage.objects for insert to authenticated with check (bucket_id = 'asistencia');
drop policy if exists "fotos asistencia ver" on storage.objects;
create policy "fotos asistencia ver" on storage.objects for select to authenticated using (bucket_id = 'asistencia' and es_admin());

create or replace function marcar_asistencia(p_evento text, p_ubic int, p_foto text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ult text; v_nom text;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_evento not in ('entrada','salida','inicio_descanso','fin_descanso') then raise exception 'Evento inválido'; end if;
  select evento into v_ult from asistencia where usuario_id = mi_usuario()
     and (fecha at time zone 'America/Mexico_City')::date = (now() at time zone 'America/Mexico_City')::date order by fecha desc limit 1;
  if p_evento = 'entrada' and v_ult is not null and v_ult <> 'salida' then raise exception 'Ya marcaste tu entrada hoy'; end if;
  if p_evento <> 'entrada' and v_ult is null then raise exception 'Primero marca tu entrada'; end if;
  if p_evento = 'salida' and v_ult = 'salida' then raise exception 'Ya marcaste tu salida'; end if;
  if p_evento = 'inicio_descanso' and v_ult <> 'entrada' and v_ult <> 'fin_descanso' then raise exception 'No puedes iniciar descanso ahora'; end if;
  if p_evento = 'fin_descanso' and v_ult <> 'inicio_descanso' then raise exception 'No tienes un descanso abierto'; end if;
  insert into asistencia (usuario_id, ubicacion_id, evento, foto) values (mi_usuario(), p_ubic, p_evento, p_foto);
  select nombre into v_nom from usuarios where id = mi_usuario();
  return jsonb_build_object('nombre', v_nom, 'evento', p_evento, 'hora', now());
end $$;
grant execute on function marcar_asistencia(text, int, text) to authenticated;

-- Reporte por persona y día: entrada, salida, descanso y horas trabajadas
create or replace function reporte_asistencia(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return (select coalesce(jsonb_agg(x order by x.dia desc, x.nombre), '[]') from (
    with e as (
      select a.usuario_id, (a.fecha at time zone 'America/Mexico_City')::date as dia, a.evento, a.fecha, a.ubicacion_id, a.foto
      from asistencia a where (a.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta)
    select u.nombre, e.dia, string_agg(distinct ub.nombre, ', ') as sucursal,
           min(e.fecha) filter (where e.evento = 'entrada') as entrada,
           max(e.fecha) filter (where e.evento = 'salida') as salida,
           round(extract(epoch from (max(e.fecha) filter (where e.evento = 'salida') - min(e.fecha) filter (where e.evento = 'entrada'))) / 3600, 2) as horas_brutas,
           (array_agg(e.foto order by e.fecha) filter (where e.evento = 'entrada'))[1] as foto_entrada,
           (array_agg(e.foto order by e.fecha desc) filter (where e.evento = 'salida'))[1] as foto_salida,
           count(*) filter (where e.evento = 'inicio_descanso') as descansos
    from e join usuarios u on u.id = e.usuario_id left join ubicaciones ub on ub.id = e.ubicacion_id
    group by u.nombre, e.dia) x);
end $$;
grant execute on function reporte_asistencia(date, date) to authenticated;
