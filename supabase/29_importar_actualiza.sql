-- STG POS · Migración 29 (23-dic-2026): la importación de MasterPOS también actualiza lo que ya existe
--  · Busca cada venta por id de MasterPOS o por folio (el reporte CSV no trae id)
--  · Registra los abonos de apartados una sola vez (por su folio LW… de MasterPOS) y recalcula saldo y estatus
--  · Completa asesores y productos si la venta ya existía sin ellos
--  · Se puede correr las veces que sea: no duplica

alter table pagos add column if not exists masterpos_ref text;
create unique index if not exists pagos_masterpos_ref_idx on pagos (masterpos_ref) where masterpos_ref is not null;
create index if not exists ventas_codigo_idx on ventas (codigo);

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
      insert into ventas (codigo, ubicacion_id, fecha, cliente_id, cliente_nombre, tipo, estatus, total, pagado, comentarios, masterpos_id)
      values (v_codigo, v_ubic, v_fecha, v_cli, nullif(trim(r->>'cli'), ''), (r->>'tipo')::tipo_venta, (r->>'estatus')::estatus_venta,
              (r->>'total')::numeric, 0, nullif(r->>'com', ''), nullif(r->>'mid','')::int)
      returning id into v_id;
      v_n := v_n + 1;
    else
      select ubicacion_id into v_ubic from ventas where id = v_id;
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
