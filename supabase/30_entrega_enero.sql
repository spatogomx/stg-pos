-- STG POS · Migración 30 (23-dic-2026): entrega del 1 de enero
--  · Apertura y cierre guardan los billetes y monedas (caja y sobre de retiro) y quedan en bitácora
--  · Reporte X del día (se fotografía al cerrar)
--  · Bitácora con filtro por sucursal y por persona; recepción de mercancía queda registrada
--  · Clientes: gerentes ven los de su sucursal; las ventas de caja traen sus productos a Métricas del asesor
--  · Asesores presentes en la sucursal (para Métricas del asesor)
--  · Costo de lo vendido de las ventas de MasterPOS sin productos (dashboard)
set search_path = public;

-- ───────── Apertura / cierre ─────────
alter table turnos add column if not exists denom_apertura jsonb;
alter table turnos add column if not exists denom_cierre jsonb;
alter table turnos add column if not exists denom_retiro jsonb;

drop function if exists abrir_turno(int, numeric, text, jsonb);
create or replace function abrir_turno(p_ubicacion int, p_efectivo numeric, p_notas text default null, p_conteo jsonb default null, p_denom jsonb default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_id int;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select id into v_id from turnos where ubicacion_id = p_ubicacion and cerrado is null;
  if v_id is not null then return v_id; end if;
  insert into turnos (ubicacion_id, fecha, abierto_por, efectivo_inicial, notas, denom_apertura)
  values (p_ubicacion, (now() at time zone 'America/Mexico_City')::date, mi_usuario(), p_efectivo, p_notas, p_denom)
  returning id into v_id;
  perform guardar_conteo(v_id, p_ubicacion, 'apertura', p_conteo);
  perform anotar('apertura_dia', p_ubicacion, 'T-' || v_id, jsonb_build_object('efectivo', p_efectivo));
  return v_id;
end $$;

drop function if exists cerrar_turno(int, numeric, numeric, text, jsonb);
create or replace function cerrar_turno(p_turno int, p_contado numeric, p_retiro numeric, p_notas text default null, p_conteo jsonb default null,
                                        p_denom jsonb default null, p_denom_retiro jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sistema numeric; v_ubic int; v_falt int;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_contado is null then raise exception 'Hay que contar el efectivo para cerrar'; end if;
  if coalesce(p_retiro, 0) > p_contado then raise exception 'El sobre no puede llevar más efectivo del que hay en la caja'; end if;
  select ubicacion_id into v_ubic from turnos where id = p_turno and cerrado is null;
  if v_ubic is null then raise exception 'El día ya estaba cerrado'; end if;
  v_falt := guardar_conteo(p_turno, v_ubic, 'cierre', p_conteo);
  v_sistema := efectivo_en_caja(p_turno);
  update turnos set cerrado = now(), cerrado_por = mi_usuario(), efectivo_contado = p_contado,
         efectivo_sistema = v_sistema, retiro = coalesce(p_retiro,0), denom_cierre = p_denom, denom_retiro = p_denom_retiro,
         notas = concat_ws(' | ', notas, p_notas)
   where id = p_turno and cerrado is null;
  perform anotar('cierre_dia', v_ubic, 'T-' || p_turno, jsonb_build_object('contado', p_contado, 'retiro', coalesce(p_retiro,0)));
  return jsonb_build_object('sistema', v_sistema, 'contado', p_contado, 'diferencia', p_contado - v_sistema, 'faltantes', v_falt);
end $$;
grant execute on function abrir_turno(int, numeric, text, jsonb, jsonb), cerrar_turno(int, numeric, numeric, text, jsonb, jsonb, jsonb) to authenticated;

-- ───────── Reporte X del día ─────────
create or replace function reporte_dia(p_turno int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t turnos; v_cerrado boolean;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select * into t from turnos where id = p_turno;
  if t.id is null then raise exception 'Día no encontrado'; end if;
  v_cerrado := t.cerrado is not null;
  return jsonb_build_object(
    'turno', t.id, 'sucursal', (select nombre from ubicaciones where id = t.ubicacion_id), 'fecha', t.fecha,
    'abierto', t.abierto, 'cerrado', t.cerrado,
    'abrio', (select nombre from usuarios where id = t.abierto_por), 'cerro', (select nombre from usuarios where id = t.cerrado_por),
    'efectivo_inicial', t.efectivo_inicial, 'denom_apertura', t.denom_apertura,
    -- el arqueo es ciego: lo esperado y la diferencia solo aparecen ya cerrado el día
    'efectivo_contado', case when v_cerrado then t.efectivo_contado end, 'denom_cierre', case when v_cerrado then t.denom_cierre end,
    'efectivo_sistema', case when v_cerrado or es_admin() then t.efectivo_sistema end,
    'diferencia', case when v_cerrado then t.efectivo_contado - t.efectivo_sistema end,
    'retiro', t.retiro, 'denom_retiro', t.denom_retiro, 'notas', t.notas,
    'pagos', (select coalesce(jsonb_object_agg(metodo, total), '{}') from (select metodo::text, sum(monto) as total from pagos where turno_id = t.id group by 1) m),
    'cobrado', (select coalesce(sum(monto),0) from pagos where turno_id = t.id),
    'ventas', (select jsonb_build_object('n', count(*), 'monto', coalesce(sum(total),0)) from ventas where turno_id = t.id and tipo = 'venta' and estatus not in ('cancelada','devuelta')),
    'apartados', (select jsonb_build_object('n', count(*), 'monto', coalesce(sum(total),0)) from ventas where turno_id = t.id and tipo = 'apartado' and estatus not in ('cancelada','devuelta')),
    'abonos', (select jsonb_build_object('n', count(*), 'monto', coalesce(sum(p.monto),0)) from pagos p join ventas v on v.id = p.venta_id
                 where p.turno_id = t.id and v.tipo = 'apartado' and (v.turno_id is distinct from t.id)),
    'canceladas', (select jsonb_build_object('n', count(*), 'monto', coalesce(sum(total),0)) from ventas where turno_id = t.id and estatus in ('cancelada','devuelta')),
    'piezas', (select coalesce(sum(vi.cantidad),0) from venta_items vi join ventas v on v.id = vi.venta_id where v.turno_id = t.id and v.estatus not in ('cancelada','devuelta')),
    'productos', (select coalesce(jsonb_agg(x order by x.piezas desc, x.nombre), '[]') from (
        select p.nombre, sum(vi.cantidad) as piezas from venta_items vi join ventas v on v.id = vi.venta_id join productos p on p.id = vi.producto_id
        where v.turno_id = t.id and v.estatus not in ('cancelada','devuelta') group by p.nombre) x));
end $$;
grant execute on function reporte_dia(int) to authenticated;

-- Aperturas y cierres (Administración): quién abrió y cerró cada punto de venta
create or replace function aperturas_cierres(p_desde date, p_hasta date, p_ubic int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return (select coalesce(jsonb_agg(x order by x.fecha desc, x.sucursal), '[]') from (
    select t.id, t.fecha, u.nombre as sucursal, t.abierto, t.cerrado, ua.nombre as abrio, uc.nombre as cerro,
           t.efectivo_inicial, t.efectivo_contado, t.efectivo_sistema,
           case when t.cerrado is null then null else t.efectivo_contado - t.efectivo_sistema end as diferencia, t.retiro,
           (select coalesce(sum(monto),0) from pagos where turno_id = t.id) as cobrado
    from turnos t join ubicaciones u on u.id = t.ubicacion_id
    left join usuarios ua on ua.id = t.abierto_por left join usuarios uc on uc.id = t.cerrado_por
    where t.fecha between p_desde and p_hasta and (p_ubic is null or t.ubicacion_id = p_ubic)) x);
end $$;
grant execute on function aperturas_cierres(date, date, int) to authenticated;

-- ───────── Bitácora con filtros ─────────
create or replace function ver_bitacora(p_desde date, p_hasta date, p_accion text default null, p_ubic int default null, p_usuario uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return (select coalesce(jsonb_agg(x order by x.fecha desc), '[]') from (
    select b.id, b.fecha, b.accion, b.referencia, b.detalle, us.nombre as usuario, ub.nombre as sucursal
    from bitacora b left join usuarios us on us.id = b.usuario_id left join ubicaciones ub on ub.id = b.ubicacion_id
    where (b.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
      and (p_accion is null or b.accion = p_accion) and (p_ubic is null or b.ubicacion_id = p_ubic)
      and (p_usuario is null or b.usuario_id = p_usuario)
    order by b.fecha desc limit 1000) x);
end $$;
grant execute on function ver_bitacora(date, date, text, int, uuid) to authenticated;

-- ───────── Recepción de mercancía en bitácora ─────────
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
  perform anotar('recepcion_mercancia', t.destino_id, 'TR-'||p_id, jsonb_build_object('origen', (select nombre from ubicaciones where id = t.origen_id),
    'piezas', (select coalesce(sum(recibido),0) from traspaso_items where traspaso_id = p_id), 'diferencias', v_dif));
  if v_dif > 0 then perform anotar('traspaso_con_diferencias', t.destino_id, 'TR-'||p_id, jsonb_build_object('productos_con_diferencia', v_dif)); end if;
  return jsonb_build_object('diferencias', v_dif);
end $$;

grant execute on function recibir_traspaso(int, jsonb) to authenticated;

-- ───────── Métricas del asesor: las ventas de caja traen sus productos ─────────
create or replace function crm_piso_base(p_desde date, p_hasta date, p_usuario uuid default null)
returns table (ref text, demo_id bigint, venta_id bigint, usuario_id uuid, ubicacion_id int, fecha timestamptz, compro boolean, productos text[], monto numeric, nuevo boolean,
motivo text, segundo boolean, motivo_segundo text, nota text, nombre text, telefono text, interes text, seguimiento date, hecho timestamptz, manual boolean)
language sql stable security definer set search_path = public as $$
select 'd' || d.id, d.id, null::bigint, d.usuario_id, d.ubicacion_id, d.fecha, d.compro, d.productos, case when d.compro then coalesce(d.monto, 0) else 0 end, d.cliente_nuevo,
d.motivo, d.segundo_ticket, d.motivo_segundo, d.nota, d.nombre, d.telefono, d.interes, d.seguimiento, d.seguimiento_hecho, true
from crm_demos d where d.venta_id is null and (p_usuario is null or d.usuario_id = p_usuario)
and d.fecha >= p_desde::timestamp at time zone 'America/Mexico_City' and d.fecha < (p_hasta + 1)::timestamp at time zone 'America/Mexico_City'
union all
select 'v' || v.id, d.id, v.id, va.usuario_id, v.ubicacion_id, v.fecha, true, coalesce(nullif(d.productos, '{}'), (select array_agg(distinct pr.nombre) from venta_items vi join productos pr on pr.id = vi.producto_id where vi.venta_id = v.id), '{}'), round(v.total * va.porcentaje / 100, 2),
case when v.cliente_id is not null then not exists (select 1 from ventas a where a.cliente_id = v.cliente_id and a.fecha < v.fecha and a.estatus not in ('cancelada','devuelta')) end,
null, d.segundo_ticket, d.motivo_segundo, d.nota, coalesce(d.nombre, v.cliente_nombre), d.telefono, d.interes, d.seguimiento, d.seguimiento_hecho, false
from ventas v join venta_asesores va on va.venta_id = v.id join ubicaciones u on u.id = v.ubicacion_id
left join crm_demos d on d.venta_id = v.id and d.usuario_id = va.usuario_id
where v.fecha >= p_desde::timestamp at time zone 'America/Mexico_City' and v.fecha < (p_hasta + 1)::timestamp at time zone 'America/Mexico_City'
and (p_usuario is null or va.usuario_id = p_usuario) and v.masterpos_id is null and v.total > 0
and v.estatus not in ('cancelada','devuelta') and dia_mx(v.fecha) >= u.caja_desde $$;

-- Asesores trabajando ahora en una sucursal (solo nombres, para elegir de quién ver métricas)
create or replace function asesores_en_sucursal(p_ubic int)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('usuario', u.usuario, 'nombre', u.nombre) order by u.nombre), '[]')
  from usuarios u where u.activo and mi_usuario() is not null and exists (
    select 1 from crm_jornadas j where j.usuario_id = u.id and j.dia = hoy_mx() and j.ubicacion_id = p_ubic and j.inicio is not null and j.fin is null)
$$;
grant execute on function asesores_en_sucursal(int) to authenticated;

-- ───────── Clientes: el asesor ve los suyos; el gerente, los de su sucursal; administración, todos ─────────
drop function if exists clientes_resumen(text, text, int, int);
create or replace function clientes_resumen(p_q text default null, p_orden text default 'ultima', p_limite int default 50, p_offset int default 0, p_ubic int default null)
returns table (cliente_id int, nombre text, telefono text, email text, primera_compra timestamptz, ultima_compra timestamptz,
               compras bigint, total_comprado numeric, saldo_apartados numeric, asesores text, total_filas bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_q text := nullif(trim(coalesce(p_q, '')), ''); v_dig text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
        v_adm boolean := es_admin(); v_ger boolean := es_gerente(); v_yo uuid := mi_usuario();
        v_busca boolean := length(v_dig) >= 7 or length(coalesce(v_q,'')) >= 4;
begin
  if v_yo is null then raise exception 'Sesión no válida'; end if;
  return query
  with base as (
    select c.id, c.nombre, c.telefono, c.email,
           min(v.fecha) as primera, max(v.fecha) as ultima,
           count(v.id) filter (where v.estatus not in ('cancelada','devuelta')) as n,
           coalesce(sum(v.total) filter (where v.estatus not in ('cancelada','devuelta')), 0) as tot,
           coalesce(sum(v.total - v.pagado) filter (where v.tipo = 'apartado' and v.estatus = 'abierta'), 0) as saldo
    from clientes c join ventas v on v.cliente_id = c.id
    where (v_q is null or c.nombre ilike '%' || v_q || '%' or (length(v_dig) >= 4 and c.telefono like '%' || v_dig || '%'))
      and (v_adm or v_busca
           or (v_ger and (p_ubic is null or exists (select 1 from ventas v4 where v4.cliente_id = c.id and v4.ubicacion_id = p_ubic)))
           or exists (select 1 from ventas v3 join venta_asesores va on va.venta_id = v3.id where v3.cliente_id = c.id and va.usuario_id = v_yo))
    group by c.id
  )
  select b.id, b.nombre, b.telefono, b.email, b.primera, b.ultima, b.n, b.tot, b.saldo,
         case when v_ger then (select string_agg(distinct u.nombre, ', ') from ventas v2 join venta_asesores va on va.venta_id = v2.id
            join usuarios u on u.id = va.usuario_id where v2.cliente_id = b.id) end,
         count(*) over ()
  from base b
  order by
    case when p_orden = 'antiguos' then b.primera end asc,
    case when p_orden = 'nuevos' then b.primera end desc,
    case when p_orden = 'mayor' then b.tot end desc,
    case when p_orden = 'nombre' then b.nombre end asc,
    b.ultima desc
  limit least(p_limite, 200) offset p_offset;
end $$;
grant execute on function clientes_resumen(text, text, int, int, int) to authenticated;

-- ───────── Costo de las ventas de MasterPOS que llegaron sin productos ─────────
alter table ventas add column if not exists costo_mp numeric(12,2);

create or replace function importar_historial(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  r jsonb; it jsonb; ab jsonb; a text; v_id bigint; v_ubic int; v_cli int; v_prod int; v_u uuid;
  v_n int := 0; v_nase int; v_fecha timestamptz; v_codigo text; v_ases uuid[]; v_nuevo boolean;
  v_tot numeric; v_pag numeric; v_tipo tipo_venta; v_est estatus_venta;
begin
  if not es_admin() then raise exception 'Solo administradores'; end if;
  for r in select * from jsonb_array_elements(p) loop
    v_fecha := (r->>'fecha')::timestamp at time zone 'America/Mexico_City';
    v_id := null; v_nuevo := false;

    -- ¿Ya existe? Por id de MasterPOS o por folio
    if nullif(r->>'mid','') is not null then
      select id into v_id from ventas where masterpos_id = (r->>'mid')::int limit 1;
    end if;
    if v_id is null and coalesce(r->>'codigo','') <> '' then
      select id into v_id from ventas where codigo = r->>'codigo' or codigo like (r->>'codigo') || '-%' order by id limit 1;
    end if;
    if v_id is null and coalesce((r->>'solo_abonos')::boolean, false) then continue; end if;

    -- Asesores
    v_ases := '{}';
    for a in select trim(x) from jsonb_array_elements_text(coalesce(r->'ases','[]')) x where trim(x) <> '' loop
      select id into v_u from usuarios where lower(usuario) = lower(a) or lower(nombre) = lower(a) limit 1;
      if v_u is null then
        insert into usuarios (usuario, nombre, activo) values (lower(regexp_replace(a, '\s+', '', 'g')), a, false)
        on conflict (usuario) do update set usuario = excluded.usuario returning id into v_u;
      end if;
      if not v_u = any(v_ases) then v_ases := v_ases || v_u; end if;
    end loop;
    v_nase := coalesce(array_length(v_ases, 1), 0);

    if v_id is null then
      v_nuevo := true;
      select id into v_ubic from ubicaciones where masterpos_id = nullif(r->>'ubic_mp','')::int;
      if v_ubic is null then select id into v_ubic from ubicaciones where lower(nombre) = lower(r->>'suc') limit 1; end if;
      if v_ubic is null then
        insert into ubicaciones (nombre, tipo, masterpos_id, activa)
        values (r->>'suc', 'isla', nullif(r->>'ubic_mp','')::int, false) returning id into v_ubic;
      end if;

      v_cli := null;
      if coalesce(trim(r->>'cli'), '') <> '' then
        select id into v_cli from clientes where masterpos_id = nullif(r->>'cli_mid','')::int limit 1;
        if v_cli is null then select id into v_cli from clientes where lower(nombre) = lower(trim(r->>'cli')) limit 1; end if;
        if v_cli is null then
          insert into clientes (nombre, telefono, email, masterpos_id)
          values (trim(r->>'cli'), nullif(r->>'tel',''), nullif(r->>'email',''), nullif(r->>'cli_mid','')::int)
          returning id into v_cli;
        elsif nullif(r->>'tel','') is not null then
          update clientes set telefono = r->>'tel' where id = v_cli and coalesce(telefono, '') = '';
        end if;
      end if;

      v_codigo := r->>'codigo';
      if exists (select 1 from ventas where codigo = v_codigo) then v_codigo := v_codigo || '-' || coalesce(r->>'mid', 'csv'); end if;
      insert into ventas (codigo, ubicacion_id, fecha, cliente_id, cliente_nombre, tipo, estatus, total, pagado, comentarios, masterpos_id, costo_mp)
      values (v_codigo, v_ubic, v_fecha, v_cli, nullif(trim(r->>'cli'), ''), (r->>'tipo')::tipo_venta, (r->>'estatus')::estatus_venta,
              (r->>'total')::numeric, 0, nullif(r->>'com', ''), nullif(r->>'mid','')::int, nullif(r->>'costo','')::numeric)
      returning id into v_id;
      v_n := v_n + 1;
    else
      select ubicacion_id into v_ubic from ventas where id = v_id;
      if nullif(r->>'costo','') is not null then update ventas set costo_mp = (r->>'costo')::numeric where id = v_id and costo_mp is null; end if;
      if nullif(r->>'mid','') is not null then
        update ventas set masterpos_id = (r->>'mid')::int where id = v_id and masterpos_id is null;
      end if;
    end if;

    -- Asesores si faltan
    if v_nase > 0 and not exists (select 1 from venta_asesores where venta_id = v_id) then
      insert into venta_asesores (venta_id, usuario_id, porcentaje)
      select v_id, u, round(100.0 / v_nase, 2) from unnest(v_ases) u on conflict do nothing;
    end if;

    -- Productos si faltan
    if jsonb_array_length(coalesce(r->'items','[]')) > 0 and not exists (select 1 from venta_items where venta_id = v_id) then
      for it in select * from jsonb_array_elements(r->'items') loop
        if coalesce((it->>1)::int, 0) <= 0 then continue; end if;
        select id into v_prod from productos where lower(nombre) = lower(trim(it->>0)) order by activo desc limit 1;
        if v_prod is null then
          insert into productos (sku, nombre, activo) values ('HIST-' || substr(md5(lower(trim(it->>0))), 1, 10), trim(it->>0), false)
          on conflict (sku) do update set sku = excluded.sku returning id into v_prod;
        end if;
        insert into venta_items (venta_id, producto_id, cantidad, precio_lista, precio_unitario, precio_minimo, costo)
        select v_id, v_prod, (it->>1)::int, greatest((it->>2)::numeric, 0), greatest((it->>2)::numeric, 0), 0, coalesce(pr.costo, 0)
        from productos pr where pr.id = v_prod;
      end loop;
    end if;

    -- Pagos: venta nueva sin abonos detallados → un pago por lo pagado
    if v_nuevo and r->'abonos' is null and coalesce((r->>'pagado')::numeric, 0) > 0 then
      insert into pagos (venta_id, ubicacion_id, fecha, metodo, monto, masterpos_ref)
      values (v_id, v_ubic, v_fecha, 'migracion', (r->>'pagado')::numeric, 'V-' || (r->>'codigo'))
      on conflict do nothing;
    end if;

    -- Abonos de apartados (cada folio LW… entra una sola vez)
    for ab in select * from jsonb_array_elements(coalesce(r->'abonos','[]')) loop
      if coalesce((ab->>'monto')::numeric, 0) = 0 then continue; end if;
      insert into pagos (venta_id, ubicacion_id, fecha, metodo, monto, masterpos_ref)
      values (v_id, v_ubic, (ab->>'fecha')::timestamp at time zone 'America/Mexico_City', 'migracion', (ab->>'monto')::numeric, ab->>'ref')
      on conflict do nothing;
    end loop;

    -- Recalcular saldo y estatus
    select coalesce(sum(monto), 0) into v_pag from pagos where venta_id = v_id;
    select total, tipo, estatus into v_tot, v_tipo, v_est from ventas where id = v_id;
    update ventas set pagado = v_pag,
      estatus = case when v_tipo = 'apartado' and v_est = 'abierta' and v_pag >= v_tot - 0.5 then 'liquidada'::estatus_venta else estatus end
    where id = v_id;
  end loop;
  return v_n;
end $$;
grant execute on function importar_historial(jsonb) to authenticated;

create or replace function dashboard(p_desde date, p_hasta date, p_zona text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r jsonb; v_mes_ini date := date_trunc('month', p_hasta)::date; v_anio_ini date := date_trunc('year', p_hasta)::date;
begin
  if not es_admin() then raise exception 'Solo administradores'; end if;
  with ub as (select id, nombre, zona, activa from ubicaciones where tipo <> 'bodega' and (p_zona is null or zona = p_zona)),
  pg as (select p.*, (p.fecha at time zone 'America/Mexico_City')::date as dia from pagos p where p.ubicacion_id in (select id from ub)),
  liq as (  -- apartados liquidados y su fecha de liquidación
    select v.id, max((p.fecha at time zone 'America/Mexico_City')::date) as dia
    from ventas v join pagos p on p.venta_id = v.id
    where v.tipo = 'apartado' and v.estatus = 'liquidada' and v.ubicacion_id in (select id from ub) group by v.id),
  vend as (  -- ventas que cuentan como mercancía entregada en el periodo
    select v.id from ventas v where v.tipo = 'venta' and v.estatus = 'liquidada' and v.ubicacion_id in (select id from ub)
      and (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
    union select id from liq where dia between p_desde and p_hasta)
  select jsonb_build_object(
    'por_sucursal', (select coalesce(jsonb_agg(x order by x.total desc), '[]') from (
        select ub.nombre, ub.zona, coalesce(sum(pg.monto),0) as total, round(coalesce(sum(pg.monto),0)/1.16,2) as subtotal,
               count(distinct pg.venta_id) as tickets
        from ub left join pg on pg.ubicacion_id = ub.id and pg.dia between p_desde and p_hasta group by ub.nombre, ub.zona, ub.activa
        having ub.activa or coalesce(sum(pg.monto),0) <> 0) x),
    'periodo', (select jsonb_build_object('total', coalesce(sum(monto),0), 'subtotal', round(coalesce(sum(monto),0)/1.16,2)) from pg where dia between p_desde and p_hasta),
    'mes', (select jsonb_build_object('total', coalesce(sum(monto),0), 'subtotal', round(coalesce(sum(monto),0)/1.16,2)) from pg where dia between v_mes_ini and p_hasta),
    'anio', (select jsonb_build_object('total', coalesce(sum(monto),0), 'subtotal', round(coalesce(sum(monto),0)/1.16,2)) from pg where dia between v_anio_ini and p_hasta),
    'pagos', (select coalesce(jsonb_object_agg(metodo, total), '{}') from (select metodo, sum(monto) as total from pg where dia between p_desde and p_hasta group by metodo) m),
    'conteo', (select jsonb_build_object(
        'ventas', count(*) filter (where tipo = 'venta'), 'apartados', count(*) filter (where tipo = 'apartado'),
        'monto_ventas', coalesce(sum(total) filter (where tipo = 'venta'),0), 'monto_apartados', coalesce(sum(total) filter (where tipo = 'apartado'),0))
        from ventas where ubicacion_id in (select id from ub) and (fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta),
    'productos', (select coalesce(jsonb_agg(x order by x.importe desc), '[]') from (
        select pr.nombre, pr.proveedor, sum(vi.cantidad) as piezas, sum(vi.cantidad * vi.precio_unitario) as importe
        from venta_items vi join ventas v on v.id = vi.venta_id join productos pr on pr.id = vi.producto_id
        where v.ubicacion_id in (select id from ub) and v.estatus <> 'cancelada'
          and (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
        group by pr.nombre, pr.proveedor limit 30) x),
    'mermas', (select coalesce(jsonb_agg(x order by x.costo desc), '[]') from (
        select pr.nombre, m.tipo::text as tipo, -sum(m.cambio) as piezas, -sum(m.cambio * pr.costo) as costo
        from movimientos_inventario m join productos pr on pr.id = m.producto_id
        where m.tipo in ('merma','tester') and m.ubicacion_id in (select id from ub)
          and (m.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
        group by pr.nombre, m.tipo) x),
    'costo_vendido', (select jsonb_build_object('costo', coalesce(sum(c),0), 'venta', coalesce(sum(v),0)) from (
        select vi.cantidad * vi.costo as c, vi.cantidad * vi.precio_unitario as v from venta_items vi where vi.venta_id in (select id from vend)
        union all  -- ventas de MasterPOS sin productos: costo y venta del reporte
        select v.costo_mp, v.total from ventas v where v.id in (select id from vend) and v.costo_mp is not null
          and not exists (select 1 from venta_items vi where vi.venta_id = v.id)) cv),
    'asesores', (select coalesce(jsonb_agg(x order by x.venta desc), '[]') from (
        select u.nombre, round(sum(pg.monto * va.porcentaje / 100),2) as venta, count(distinct pg.venta_id) as tickets,
               max(pg.fecha) as ultima
        from pg join venta_asesores va on va.venta_id = pg.venta_id join usuarios u on u.id = va.usuario_id
        where pg.dia between p_desde and p_hasta group by u.nombre) x),
    'zonas', (select coalesce(jsonb_agg(distinct zona), '[]') from ubicaciones where tipo <> 'bodega' and zona is not null)
  ) into r;
  return r;
end $$;
grant execute on function dashboard(date, date, text) to authenticated;
