-- STG POS · Migraciones 70 a 77 juntas. Se corre completo en Supabase → SQL Editor. Se puede correr dos veces sin problema.
-- STG POS · Migración 70: interruptores por etapa, avisos de errores y respaldo diario comprobado
-- Todo lo nuevo llega APAGADO: administración lo prende en Configuración → Sistema.
set search_path = public;

insert into config (clave, valor) values ('funciones', '{}') on conflict (clave) do nothing;

create or replace function funcion_activa(p text) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select (valor ->> p)::boolean from config where clave = 'funciones'), false) $$;

create or replace function prender_funcion(p_funcion text, p_activa boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not es_admin() then raise exception 'Solo administración prende o apaga funciones'; end if;
  if p_funcion not in ('sin_internet','cambios','conciliacion','alertas','rescate','recompra','sugerencias','resumen') then raise exception 'Función desconocida'; end if;
  update config set valor = valor || jsonb_build_object(p_funcion, coalesce(p_activa, false)), actualizado = now() where clave = 'funciones' returning valor into v;
  perform anotar('funcion_' || case when p_activa then 'prendida' else 'apagada' end, null, p_funcion, '{}');
  return v;
end $$;

create or replace function funciones_activas() returns jsonb language sql stable security definer set search_path = public as
$$ select case when mi_usuario() is null then '{}'::jsonb else coalesce((select valor from config where clave = 'funciones'), '{}') end $$;

-- ───────── Errores de la app ─────────
create table if not exists errores_app (
  id bigserial primary key,
  dia date not null, huella text not null,
  mensaje text not null, pantalla text, detalle text, version text,
  veces int not null default 1,
  primera timestamptz not null default now(), ultima timestamptz not null default now(),
  usuario_id uuid references usuarios, ubicacion_id int references ubicaciones,
  resuelto timestamptz, resuelto_por uuid references usuarios,
  unique (dia, huella)
);
alter table errores_app enable row level security;
revoke all on errores_app from anon, authenticated;

-- La app avisa cuando algo truena. El mismo error del mismo día se junta en un renglón.
create or replace function registrar_error(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_dia date := (now() at time zone 'America/Mexico_City')::date; v_msj text := left(coalesce(nullif(trim(p->>'mensaje'), ''), 'Error sin mensaje'), 500);
        v_pan text := left(p->>'pantalla', 200); v_h text; v_id bigint; v_veces int;
begin
  if mi_usuario() is null then return null; end if;
  v_h := md5(regexp_replace(v_msj, '\d+', '#', 'g') || '|' || coalesce(v_pan, ''));
  if (select count(*) from errores_app where dia = v_dia) >= 300 and not exists (select 1 from errores_app where dia = v_dia and huella = v_h) then return null; end if;
  insert into errores_app (dia, huella, mensaje, pantalla, detalle, version, usuario_id, ubicacion_id)
  values (v_dia, v_h, v_msj, v_pan, left(p->>'detalle', 2000), left(p->>'version', 40), mi_usuario(),
          (select id from ubicaciones where id = nullif(p->>'ubicacion_id', '')::int))
  on conflict (dia, huella) do update set veces = errores_app.veces + 1, ultima = now(), resuelto = null, resuelto_por = null
  returning id, veces into v_id, v_veces;
  return jsonb_build_object('id', v_id, 'nuevo', v_veces = 1);
end $$;

create or replace function resolver_error(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  update errores_app set resuelto = now(), resuelto_por = mi_usuario() where id = p_id;
end $$;

-- ───────── Respaldos ─────────
create table if not exists respaldos (
  id bigserial primary key,
  inicio timestamptz not null default now(), fin timestamptz,
  estatus text not null default 'en_proceso' check (estatus in ('en_proceso', 'comprobado', 'fallo')),
  archivo text, bytes bigint, tablas int, renglones bigint, detalle jsonb, error text
);
alter table respaldos enable row level security;
revoke all on respaldos from anon, authenticated;
insert into storage.buckets (id, name, public) values ('respaldos', 'respaldos', false) on conflict (id) do update set public = false;

-- Solo el servidor: qué tablas hay que respaldar y cuántos renglones tienen
create or replace function respaldo_tablas() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r record; n bigint; v jsonb := '[]';
begin
  for r in select c.relname as t from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where s.nspname = 'public' and c.relkind = 'r' and c.relname not in ('app_secretos', 'push_subs', 'errores_app', 'respaldos', 'notif_enviadas') order by 1 loop
    execute format('select count(*) from %I', r.t) into n;
    v := v || jsonb_build_object('tabla', r.t, 'renglones', n);
  end loop;
  return v;
end $$;

create or replace function respaldo_pagina(p_tabla text, p_desde int, p_limite int) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_ord text;
begin
  if p_tabla in ('app_secretos', 'push_subs') or not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname = p_tabla) then raise exception 'Tabla no permitida'; end if;
  select string_agg(quote_ident(a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum)) into v_ord
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
   where i.indrelid = format('public.%I', p_tabla)::regclass and i.indisprimary;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from (select * from %I order by %s offset %s limit %s) x',
                 p_tabla, coalesce(v_ord, 'ctid'), greatest(p_desde, 0), least(greatest(p_limite, 1), 10000)) into v;
  return v;
end $$;

-- Pantalla Sistema (administración)
create or replace function estado_sistema() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return jsonb_build_object(
    'funciones', coalesce((select valor from config where clave = 'funciones'), '{}'),
    'politica_cambios', (select valor from config where clave = 'politica_cambios'),
    'errores', (select coalesce(jsonb_agg(x order by x.ultima desc), '[]') from (
        select e.id, e.mensaje, e.pantalla, e.detalle, e.veces, e.primera, e.ultima, e.resuelto, u.nombre as quien, ub.nombre as sucursal
          from errores_app e left join usuarios u on u.id = e.usuario_id left join ubicaciones ub on ub.id = e.ubicacion_id
         where e.resuelto is null and e.dia > (now() at time zone 'America/Mexico_City')::date - 14 order by e.ultima desc limit 100) x),
    'respaldos', (select coalesce(jsonb_agg(x order by x.inicio desc), '[]') from (
        select id, inicio, fin, estatus, archivo, bytes, tablas, renglones, error from respaldos order by inicio desc limit 15) x),
    'base_mb', round(pg_database_size(current_database()) / 1048576.0, 1));
end $$;

revoke execute on function respaldo_tablas(), respaldo_pagina(text, int, int) from public, anon, authenticated;
grant execute on function respaldo_tablas(), respaldo_pagina(text, int, int) to service_role;
revoke execute on function funcion_activa(text), prender_funcion(text, boolean), funciones_activas(), registrar_error(jsonb), resolver_error(bigint), estado_sistema() from public, anon;
grant execute on function funcion_activa(text), prender_funcion(text, boolean), funciones_activas(), registrar_error(jsonb), resolver_error(bigint), estado_sistema() to authenticated;
grant all on respaldos, errores_app to service_role;
grant usage, select on sequence respaldos_id_seq, errores_app_id_seq to service_role;

-- Todos los días a las 3:10 am (CDMX)
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'respaldo_diario';
  perform cron.schedule('respaldo_diario', '10 9 * * *',
    $c$select net.http_get(url := 'https://stg-pos.vercel.app/api/cron/respaldo',
                           headers := jsonb_build_object('x-cron-token', (select valor from public.app_secretos where clave = 'cron_token')), timeout_milliseconds := 280000)$c$);
exception when others then raise notice 'Programación del respaldo: %', sqlerrm;
end $$;



-- STG POS · Migración 71: ventas guardadas sin internet
-- La caja guarda la venta en la computadora y la sube sola cuando regresa la conexión, con la hora real de la venta.
set search_path = public;

alter table ventas add column if not exists sin_internet boolean not null default false;

create or replace function registrar_venta_sin_internet(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_res jsonb; v_id bigint; v_ubic int := (p->>'ubicacion_id')::int; v_cap timestamptz := (p->>'capturada')::timestamptz; t turnos;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if nullif(p->>'clave', '') is null or v_cap is null then raise exception 'La venta guardada no trae su clave o su hora'; end if;
  if coalesce(p->>'tipo', 'venta') <> 'venta' then raise exception 'Sin internet solo se guardan ventas completas'; end if;
  if v_cap < now() - interval '7 days' then raise exception 'La venta se guardó hace más de 7 días. Revísala con administración.'; end if;
  v_cap := least(v_cap, now());
  v_res := registrar_venta_unica(p - 'capturada' - 'vendio');
  if coalesce((v_res->>'repetida')::boolean, false) then return v_res; end if;
  v_id := (v_res->>'id')::bigint;
  -- El día de caja en que de verdad se cobró
  select * into t from turnos where ubicacion_id = v_ubic and abierto <= v_cap and (cerrado is null or cerrado >= v_cap) order by abierto desc limit 1;
  if t.id is null then select * into t from turnos where ubicacion_id = v_ubic and fecha = (v_cap at time zone 'America/Mexico_City')::date; end if;
  update ventas set fecha = v_cap, turno_id = coalesce(t.id, turno_id), sin_internet = true where id = v_id;
  update pagos set fecha = v_cap, turno_id = coalesce(t.id, turno_id) where venta_id = v_id;
  -- Si ese día ya se había cerrado, su efectivo esperado se corrige (el dinero sí estaba en la caja)
  if t.cerrado is not null then update turnos set efectivo_sistema = efectivo_en_caja(t.id) where id = t.id; end if;
  perform anotar('venta_sin_internet', v_ubic, v_res->>'codigo', jsonb_build_object('capturada', v_cap, 'vendio', left(p->>'vendio', 80), 'dia_ya_cerrado', t.cerrado is not null));
  return v_res;
end $$;
revoke execute on function registrar_venta_sin_internet(jsonb) from public, anon;
grant execute on function registrar_venta_sin_internet(jsonb) to authenticated;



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



-- STG POS · Migración 73: conciliación diaria y cosas por revisar
set search_path = public;

create table if not exists conciliaciones (
  dia date not null, ubicacion_id int not null references ubicaciones,
  medio text not null check (medio in ('mercadopago', 'zettle', 'transferencia', 'efectivo')),
  recibido numeric(12,2) not null check (recibido >= 0),
  nota text, actualizado timestamptz not null default now(), usuario_id uuid references usuarios,
  primary key (dia, ubicacion_id, medio)
);
alter table conciliaciones enable row level security;
revoke all on conciliaciones from anon, authenticated;

-- Caja = lo que registró STG POS. Recibido = lo que dice el banco, la terminal o el conteo del sobre.
create or replace function conciliacion(p_desde date, p_hasta date) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  if p_hasta - p_desde > 62 then raise exception 'Consulta máximo dos meses'; end if;
  return (with caja as (
      select dia_mx(p.fecha) as dia, p.ubicacion_id,
             case when p.metodo = 'transferencia' then 'transferencia' when p.metodo in ('tarjeta_credito', 'tarjeta_debito') then coalesce(p.terminal, 'sin_terminal') end as medio, sum(p.monto) as monto
        from pagos p where p.metodo in ('transferencia', 'tarjeta_credito', 'tarjeta_debito')
         and p.fecha >= (p_desde::timestamp at time zone 'America/Mexico_City') and p.fecha < ((p_hasta + 1)::timestamp at time zone 'America/Mexico_City') group by 1, 2, 3
      union all select t.fecha, t.ubicacion_id, 'efectivo', sum(t.retiro) from turnos t where t.fecha between p_desde and p_hasta and t.cerrado is not null group by 1, 2 having sum(t.retiro) <> 0),
    j as (select coalesce(c.dia, k.dia) dia, coalesce(c.ubicacion_id, k.ubicacion_id) ubicacion_id, coalesce(c.medio, k.medio) medio,
                 coalesce(c.monto, 0) caja, k.recibido, k.nota
            from caja c full join (select * from conciliaciones where dia between p_desde and p_hasta) k on k.dia = c.dia and k.ubicacion_id = c.ubicacion_id and k.medio = c.medio)
    select coalesce(jsonb_agg(jsonb_build_object('dia', j.dia, 'ubicacion_id', j.ubicacion_id, 'sucursal', u.nombre, 'medio', j.medio, 'caja', j.caja, 'recibido', j.recibido,
             'diferencia', j.recibido - j.caja, 'nota', j.nota) order by j.dia desc, u.nombre, j.medio), '[]')
      from j join ubicaciones u on u.id = j.ubicacion_id where j.caja <> 0 or j.recibido is not null);
end $$;

create or replace function guardar_conciliacion(p_dia date, p_ubic int, p_medio text, p_recibido numeric, p_nota text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  if p_recibido is null then
    delete from conciliaciones where dia = p_dia and ubicacion_id = p_ubic and medio = p_medio;
  else
    insert into conciliaciones (dia, ubicacion_id, medio, recibido, nota, usuario_id) values (p_dia, p_ubic, p_medio, p_recibido, nullif(trim(p_nota), ''), mi_usuario())
    on conflict (dia, ubicacion_id, medio) do update set recibido = excluded.recibido, nota = excluded.nota, usuario_id = excluded.usuario_id, actualizado = now();
  end if;
  perform anotar('conciliacion', p_ubic, p_dia || ' ' || p_medio, jsonb_build_object('recibido', p_recibido, 'nota', p_nota));
end $$;

-- ───────── Por revisar ─────────
insert into config (clave, valor) values ('alertas_umbrales', '{"cancelaciones": 3, "descuentos": 3, "regalos": 6, "faltante_efectivo": 100, "mermas": 3, "conteos": 2}') on conflict (clave) do nothing;

-- Interna: la usan la pantalla y el resumen diario. Son señales para revisar, no acusaciones.
create or replace function alertas_armar(p_desde date, p_hasta date) returns jsonb language sql stable security definer set search_path = public as $$
  with k as (select valor v from config where clave = 'alertas_umbrales'),
  r as (select (p_desde::timestamp at time zone 'America/Mexico_City') ini, ((p_hasta + 1)::timestamp at time zone 'America/Mexico_City') fin),
  a as (
    select 'cancelaciones' tipo, u.nombre quien, string_agg(distinct ub.nombre, ', ') sucursal, count(*) n, sum((b.detalle->>'pagado')::numeric) monto,
           'Canceló ' || count(*) || ' ventas' texto, string_agg(b.referencia, ', ' order by b.fecha) detalle
      from bitacora b left join usuarios u on u.id = b.usuario_id left join ubicaciones ub on ub.id = b.ubicacion_id, r
     where b.accion = 'cancelacion' and b.fecha >= r.ini and b.fecha < r.fin group by u.nombre having count(*) >= (select (v->>'cancelaciones')::int from k)
    union all
    select 'descuentos', u.nombre, string_agg(distinct ub.nombre, ', '), count(*), sum((b.detalle->>'minimo')::numeric - (b.detalle->>'total')::numeric),
           count(*) || ' ventas abajo del mínimo', string_agg(b.referencia, ', ' order by b.fecha)
      from bitacora b left join usuarios u on u.id = b.usuario_id left join ubicaciones ub on ub.id = b.ubicacion_id, r
     where b.accion = 'venta_bajo_minimo' and b.fecha >= r.ini and b.fecha < r.fin group by u.nombre having count(*) >= (select (v->>'descuentos')::int from k)
    union all
    select 'regalos', u.nombre, string_agg(distinct ub.nombre, ', '), sum(vi.cantidad), sum(vi.cantidad * vi.precio_lista),
           'Dio ' || sum(vi.cantidad) || ' piezas de regalo', string_agg(distinct v.codigo, ', ')
      from venta_items vi join ventas v on v.id = vi.venta_id join ubicaciones ub on ub.id = v.ubicacion_id
      join lateral (select usuario_id from venta_asesores where venta_id = v.id order by porcentaje desc, usuario_id limit 1) va on true join usuarios u on u.id = va.usuario_id, r
     where vi.precio_unitario = 0 and vi.cantidad > 0 and vi.precio_lista > 0 and v.masterpos_id is null and v.estatus not in ('cancelada', 'devuelta') and v.fecha >= r.ini and v.fecha < r.fin
     group by u.nombre having sum(vi.cantidad) >= (select (v->>'regalos')::int from k)
    union all
    select 'faltante_efectivo', (select nombre from usuarios where id = t.cerrado_por), ub.nombre, 1, t.efectivo_contado - t.efectivo_sistema,
           'Al corte del ' || to_char(t.fecha, 'DD/MM') || case when t.efectivo_contado < t.efectivo_sistema then ' le faltó efectivo' else ' le sobró efectivo' end, t.notas
      from turnos t join ubicaciones ub on ub.id = t.ubicacion_id
     where t.fecha between p_desde and p_hasta and t.cerrado is not null and abs(t.efectivo_contado - t.efectivo_sistema) >= (select (v->>'faltante_efectivo')::numeric from k)
    union all
    select 'sin_cerrar', (select nombre from usuarios where id = t.abierto_por), ub.nombre, 1, null, 'Nadie cerró el día ' || to_char(t.fecha, 'DD/MM') || ' (el nombre es de quien abrió)', null
      from turnos t join ubicaciones ub on ub.id = t.ubicacion_id where t.fecha between p_desde and p_hasta and t.cierre_automatico
    union all
    select 'mermas', null, ub.nombre, sum(-m.cambio), sum(-m.cambio * p.precio_lista), sum(-m.cambio) || ' piezas dadas de baja por merma', string_agg(distinct p.nombre, ', ')
      from movimientos_inventario m join productos p on p.id = m.producto_id join ubicaciones ub on ub.id = m.ubicacion_id, r
     where m.tipo = 'merma' and m.fecha >= r.ini and m.fecha < r.fin group by ub.nombre having sum(-m.cambio) >= (select (v->>'mermas')::int from k)
    union all
    select 'conteos', null, ub.nombre, count(*), null, p.nombre || ': faltó en ' || count(distinct (c.turno_id, c.momento)) || ' conteos', string_agg(distinct to_char(dia_mx(c.creado), 'DD/MM'), ', ')
      from conteos_inventario c join productos p on p.id = c.producto_id join ubicaciones ub on ub.id = c.ubicacion_id, r
     where c.diferencia < 0 and c.creado >= r.ini and c.creado < r.fin group by ub.nombre, p.nombre having count(distinct (c.turno_id, c.momento)) >= (select (v->>'conteos')::int from k)
    union all
    select 'reembolsos', u.nombre, ub.nombre, 1, v.total, 'Regresó dinero en un cambio', v.codigo || ' · ' || coalesce(v.comentarios, '')
      from ventas v join ubicaciones ub on ub.id = v.ubicacion_id left join lateral (select usuario_id from pagos where venta_id = v.id limit 1) pg on true left join usuarios u on u.id = pg.usuario_id, r
     where v.cambio_de is not null and v.total < 0 and v.fecha >= r.ini and v.fecha < r.fin)
  select coalesce(jsonb_agg(to_jsonb(a) order by abs(coalesce(monto, 0)) desc), '[]') from a
$$;
revoke all on function alertas_armar(date, date) from public, anon, authenticated;

create or replace function alertas(p_desde date, p_hasta date) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return jsonb_build_object('umbrales', (select valor from config where clave = 'alertas_umbrales'), 'filas', alertas_armar(p_desde, p_hasta));
end $$;

revoke execute on function conciliacion(date, date), guardar_conciliacion(date, int, text, numeric, text), alertas(date, date) from public, anon;
grant execute on function conciliacion(date, date), guardar_conciliacion(date, int, text, numeric, text), alertas(date, date) to authenticated;



-- STG POS · Migración 74: rescate de demos, recompra, sugerencias en caja y resumen diario
set search_path = public;

-- ───────── Rescate de demos sin compra (call center) ─────────
create table if not exists rescate_gestiones (
  id bigserial primary key,
  demo_id bigint not null references crm_demos on delete cascade,
  usuario_id uuid not null references usuarios, fecha timestamptz not null default now(),
  resultado text not null check (resultado in ('no_contesto', 'interesada', 'cita', 'no_interesa', 'no_contactar')),
  nota text, proxima date
);
create index if not exists rescate_gestiones_demo on rescate_gestiones (demo_id, fecha desc);
alter table rescate_gestiones enable row level security;
revoke all on rescate_gestiones from anon, authenticated;
create index if not exists crm_demos_fecha on crm_demos (fecha);
create index if not exists venta_items_producto on venta_items (producto_id);
create index if not exists venta_items_venta on venta_items (venta_id);

create or replace function rescate_lista(p_dias int default 30) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_hoy date := hoy_mx(); v_ini timestamptz := now() - make_interval(days => least(greatest(p_dias, 1), 120));
begin
  if not puede_crm() then raise exception 'Solo call center y administración'; end if;
  return (with d as (
      select d.*, crm_tel10(d.telefono) tel, row_number() over (partition by crm_tel10(d.telefono) order by d.fecha desc) rn
        from crm_demos d where not d.compro and d.fecha >= v_ini and crm_tel10(d.telefono) is not null),
    cli as (select distinct on (crm_tel10(c.telefono)) crm_tel10(c.telefono) tel, c.id, bool_or(c.no_contactar) over (partition by crm_tel10(c.telefono)) nc from clientes c
             where crm_tel10(c.telefono) in (select tel from d) order by crm_tel10(c.telefono), c.id desc),
    compra as (select d.id demo_id, min(v.fecha) fecha, sum(v.total) total from d join clientes c on crm_tel10(c.telefono) = d.tel join ventas v on v.cliente_id = c.id
                where d.rn = 1 and v.fecha > d.fecha and v.estatus not in ('cancelada', 'devuelta') and v.total > 0 and v.cambio_de is null group by d.id),
    g as (select gg.tel, count(*) n, (array_agg(gg.resultado order by gg.fecha desc))[1] ultimo, (array_agg(gg.nota order by gg.fecha desc))[1] nota,
                 (array_agg(gg.proxima order by gg.fecha desc))[1] proxima, max(gg.fecha) fecha, min(gg.fecha) primera, bool_or(gg.resultado = 'no_contactar') nc
            from (select r.*, crm_tel10(x.telefono) tel from rescate_gestiones r join crm_demos x on x.id = r.demo_id) gg group by gg.tel),
    -- Los primeros 2 días (o hasta la fecha que eligió) le toca al asesor; después pasa al call center
    listos as (select d.* from d left join cli on cli.tel = d.tel left join g on g.tel = d.tel
                where d.rn = 1 and d.seguimiento_hecho is null and coalesce(d.seguimiento, dia_mx(d.fecha) + 2) <= v_hoy
                  and not coalesce(cli.nc, false) and not coalesce(g.nc, false) and coalesce(g.ultimo, '') not in ('no_interesa', 'cita')
                  and coalesce(g.proxima, v_hoy) <= v_hoy and coalesce(g.n, 0) < 5 and not exists (select 1 from compra c where c.demo_id = d.id))
    select jsonb_build_object(
      'filas', (select coalesce(jsonb_agg(x order by x.proxima nulls last, x.fecha desc), '[]') from (
          select l.id, l.fecha, coalesce(l.nombre, 'Sin nombre') nombre, l.tel telefono, l.productos, l.motivo, l.interes, l.nota, u.nombre asesor, ub.nombre sucursal,
                 coalesce(g.n, 0) intentos, g.ultimo, g.nota ultima_nota, g.proxima
            from listos l join usuarios u on u.id = l.usuario_id join ubicaciones ub on ub.id = l.ubicacion_id left join g on g.tel = l.tel limit 300) x),
      'resumen', jsonb_build_object(
          'demos', (select count(*) from crm_demos where not compro and fecha >= v_ini),
          'con_telefono', (select count(*) from crm_demos where not compro and fecha >= v_ini and crm_tel10(telefono) is not null),
          'contactadas', (select count(*) from d join g on g.tel = d.tel where d.rn = 1),
          'compraron', (select count(*) from compra c join d on d.id = c.demo_id join g on g.tel = d.tel and g.primera < c.fecha),
          'vendido', (select coalesce(sum(c.total), 0) from compra c join d on d.id = c.demo_id join g on g.tel = d.tel and g.primera < c.fecha))));
end $$;

create or replace function rescate_registrar(p_demo bigint, p_resultado text, p_nota text default null, p_proxima date default null) returns void language plpgsql security definer set search_path = public as $$
declare v_tel text;
begin
  if not puede_crm() then raise exception 'Solo call center y administración'; end if;
  select crm_tel10(telefono) into v_tel from crm_demos where id = p_demo;
  if v_tel is null then raise exception 'Demo no encontrada'; end if;
  if p_proxima < hoy_mx() then raise exception 'La próxima fecha ya pasó'; end if;
  insert into rescate_gestiones (demo_id, usuario_id, resultado, nota, proxima)
  values (p_demo, mi_usuario(), p_resultado, nullif(left(trim(p_nota), 500), ''), case when p_resultado in ('no_contesto', 'interesada') then coalesce(p_proxima, hoy_mx() + 2) end);
  if p_resultado = 'no_contactar' then
    update clientes set no_contactar = true, no_contactar_motivo = coalesce(nullif(trim(p_nota), ''), 'Lo pidió en el rescate de demos') where crm_tel10(telefono) = v_tel; end if;
end $$;

-- ───────── Recompra ─────────
alter table productos add column if not exists duracion_dias int check (duracion_dias between 5 and 730);
create table if not exists recompra_gestiones (
  venta_item_id bigint not null references venta_items on delete cascade, usuario_id uuid not null references usuarios, fecha timestamptz not null default now(),
  resultado text not null check (resultado in ('enviado', 'interesada', 'no_contesto', 'no_interesa', 'no_contactar')), nota text, proxima date,
  id bigserial primary key);
create index if not exists recompra_gestiones_item on recompra_gestiones (venta_item_id);
alter table recompra_gestiones enable row level security;
revoke all on recompra_gestiones from anon, authenticated;

create or replace function recompra_lista() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_hoy date := hoy_mx();
begin
  if not puede_crm() then raise exception 'Solo call center y administración'; end if;
  return (with c as (
      select vi.id, v.cliente_id, vi.producto_id, v.fecha, v.ubicacion_id, vi.cantidad - coalesce((select sum(cantidad) from cambio_items ci where ci.venta_item_id = vi.id), 0) piezas, p.nombre producto, p.duracion_dias,
             row_number() over (partition by v.cliente_id, vi.producto_id order by v.fecha desc, vi.id desc) rn
        from venta_items vi join ventas v on v.id = vi.venta_id join productos p on p.id = vi.producto_id
       where p.duracion_dias is not null and p.activo and vi.cantidad > 0 and v.cliente_id is not null and v.estatus = 'liquidada' and v.fecha > now() - interval '3 years'),
    t as (select c.*, dia_mx(c.fecha) + c.duracion_dias * least(c.piezas, 6)::int as termina from c where rn = 1 and piezas > 0),
    g as (select venta_item_id, count(*) n, (array_agg(resultado order by fecha desc))[1] ultimo, (array_agg(proxima order by fecha desc))[1] proxima from recompra_gestiones group by 1)
    select coalesce(jsonb_agg(x order by x.termina), '[]') from (
      select t.id, cl.nombre, crm_tel10(cl.telefono) telefono, t.producto, dia_mx(t.fecha) compro, t.piezas, t.termina, ub.nombre sucursal, coalesce(g.n, 0) intentos, g.ultimo
        from t join clientes cl on cl.id = t.cliente_id join ubicaciones ub on ub.id = t.ubicacion_id left join g on g.venta_item_id = t.id
       where t.termina between v_hoy - 45 and v_hoy + 10 and not cl.no_contactar and crm_tel10(cl.telefono) is not null
         and coalesce(g.ultimo, '') not in ('no_interesa', 'no_contactar') and coalesce(g.proxima, v_hoy) <= v_hoy and coalesce(g.n, 0) < 3
       order by t.termina limit 300) x);
end $$;

create or replace function recompra_registrar(p_item bigint, p_resultado text, p_nota text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if not puede_crm() then raise exception 'Solo call center y administración'; end if;
  insert into recompra_gestiones (venta_item_id, usuario_id, resultado, nota, proxima)
  values (p_item, mi_usuario(), p_resultado, nullif(left(trim(p_nota), 500), ''), case when p_resultado in ('enviado', 'interesada', 'no_contesto') then hoy_mx() + 7 end);
  if p_resultado = 'no_contactar' then
    update clientes set no_contactar = true, no_contactar_motivo = coalesce(nullif(trim(p_nota), ''), 'Lo pidió en recompra')
     where id = (select v.cliente_id from venta_items vi join ventas v on v.id = vi.venta_id where vi.id = p_item); end if;
end $$;

-- Cuánto dura cada producto. "Sugerida" = mediana de días entre compras de la misma clienta en tu historial.
create or replace function duraciones() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return (with c as (select v.cliente_id, vi.producto_id, dia_mx(v.fecha) dia, sum(vi.cantidad) q from venta_items vi join ventas v on v.id = vi.venta_id
                      where v.cliente_id is not null and v.estatus = 'liquidada' and vi.cantidad > 0 group by 1, 2, 3),
    s as (select producto_id, (lead(dia) over (partition by cliente_id, producto_id order by dia) - dia) / q::numeric as dias from c),
    m as (select producto_id, count(*) n, round(percentile_cont(0.5) within group (order by dias)) med from s where dias between 10 and 400 group by 1),
    ven as (select producto_id, sum(q) piezas from c where dia > hoy_mx() - 180 group by 1)
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre, 'marca', p.proveedor, 'duracion', p.duracion_dias, 'sugerida', case when m.n >= 5 then m.med end,
             'recompras', coalesce(m.n, 0), 'piezas', coalesce(ven.piezas, 0)) order by coalesce(ven.piezas, 0) desc, p.nombre), '[]')
      from productos p left join m on m.producto_id = p.id left join ven on ven.producto_id = p.id where p.activo and not p.es_paquete and not p.es_servicio);
end $$;
create or replace function fijar_duracion(p_producto int, p_dias int) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  if p_dias is not null and p_dias not between 5 and 730 then raise exception 'La duración va de 5 a 730 días'; end if;
  update productos set duracion_dias = p_dias where id = p_producto;
end $$;

-- ───────── Sugerencias en caja ─────────
create or replace function sugerencias_caja(p_ubic int, p_productos int[], p_cliente int default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if not funcion_activa('sugerencias') then return '{"combina": [], "antes": []}'; end if;
  return jsonb_build_object(
    'combina', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nombre', x.nombre, 'veces', x.n) order by x.n desc), '[]') from (
        select p.id, p.nombre, count(distinct o.venta_id) n
          from venta_items b join ventas v on v.id = b.venta_id and v.fecha > now() - interval '1 year' and v.estatus not in ('cancelada', 'devuelta')
          join venta_items o on o.venta_id = b.venta_id and not o.producto_id = any(p_productos) and o.cantidad > 0
          join productos p on p.id = o.producto_id and p.activo and not p.es_paquete and p.precio_lista > 0
          join inventario i on i.producto_id = p.id and i.ubicacion_id = p_ubic and i.cantidad > 0
         where b.producto_id = any(p_productos) and b.cantidad > 0
           and not exists (select 1 from producto_excluido e where e.producto_id = p.id and e.ubicacion_id = p_ubic)
         group by p.id, p.nombre having count(distinct o.venta_id) >= 3 order by n desc limit 3) x),
    'antes', case when p_cliente is null then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('nombre', x.nombre, 'fecha', x.f) order by x.f desc), '[]') from (
        select p.nombre, max(dia_mx(v.fecha)) f from ventas v join venta_items vi on vi.venta_id = v.id join productos p on p.id = vi.producto_id
         where v.cliente_id = p_cliente and v.estatus not in ('cancelada', 'devuelta') and vi.cantidad > 0 group by p.nombre order by f desc limit 4) x) end);
end $$;

-- ───────── Resumen diario ─────────
create or replace function resumen_armar(p_dia date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_acc jsonb := '[]'; r record;
begin
  with u as (select id, nombre from ubicaciones where activa and tipo <> 'bodega'),
  pg as (select ubicacion_id, dia_mx(fecha) dia, sum(monto) m from pagos where fecha >= ((p_dia - 28)::timestamp at time zone 'America/Mexico_City') and fecha < ((p_dia + 1)::timestamp at time zone 'America/Mexico_City') group by 1, 2),
  s as (select u.id, u.nombre, coalesce((select m from pg where pg.ubicacion_id = u.id and dia = p_dia), 0) venta, meta_dia(u.id, p_dia) meta,
               round(coalesce((select sum(m) from pg where pg.ubicacion_id = u.id and dia in (p_dia - 7, p_dia - 14, p_dia - 21, p_dia - 28)), 0) / 4, 2) normal,
               (select count(*) from ventas v where v.ubicacion_id = u.id and dia_mx(v.fecha) = p_dia and v.estatus not in ('cancelada', 'devuelta') and v.cambio_de is null) tickets,
               (select count(distinct ref) from crm_piso_base(p_dia, p_dia) b where b.ubicacion_id = u.id) demos,
               (select count(distinct ref) from crm_piso_base(p_dia, p_dia) b where b.ubicacion_id = u.id and b.compro) con_venta,
               exists (select 1 from turnos t where t.ubicacion_id = u.id and t.fecha = p_dia) abrio
          from u)
  select jsonb_build_object('dia', p_dia, 'venta', sum(venta), 'meta', sum(meta), 'normal', sum(normal), 'tickets', sum(tickets), 'demos', sum(demos), 'con_venta', sum(con_venta),
           'sucursales', jsonb_agg(to_jsonb(s) order by venta desc)) into v from s;
  -- Qué hacer hoy: reglas claras, de lo más urgente a lo menos
  for r in select * from jsonb_to_recordset(v->'sucursales') as x(id int, nombre text, venta numeric, meta numeric, normal numeric, tickets int, demos int, con_venta int, abrio boolean) loop
    if not r.abrio and r.normal > 0 then v_acc := v_acc || jsonb_build_object('p', 1, 't', r.nombre || ' no abrió el día en el sistema. Confirma si trabajó y si hay ventas sin registrar.');
    elsif r.normal > 0 and r.venta < r.normal * 0.6 then
      v_acc := v_acc || jsonb_build_object('p', 2, 't', r.nombre || ' vendió ' || round(100 - r.venta * 100 / r.normal) || '% menos que un día normal. ' ||
        case when r.demos = 0 then 'No registró demos: revisa el personal o el registro.' when r.demos >= 8 and r.con_venta::numeric / r.demos < 0.1 then 'Sí hubo demos pero casi no cerraron: refuerza el cierre.' else 'Hubo pocas demos: hay que mover el piso.' end);
    end if;
  end loop;
  for r in select u.nombre, count(*) n, sum(v2.total - v2.pagado) saldo from ventas v2 join ubicaciones u on u.id = v2.ubicacion_id
            where v2.tipo = 'apartado' and v2.estatus = 'abierta' and v2.fecha_limite between p_dia + 1 and p_dia + 3 group by 1 loop
    v_acc := v_acc || jsonb_build_object('p', 4, 't', r.nombre || ': ' || r.n || ' apartados vencen en 3 días (por cobrar $' || to_char(r.saldo, 'FM999,999,990') || '). Que les escriban hoy.');
  end loop;
  for r in select u.nombre, string_agg(p.nombre, ', ') ps from (
              select v2.ubicacion_id, vi.producto_id, row_number() over (partition by v2.ubicacion_id order by sum(vi.cantidad) desc) k from venta_items vi join ventas v2 on v2.id = vi.venta_id
               where v2.fecha > now() - interval '30 days' and v2.estatus not in ('cancelada', 'devuelta') and vi.cantidad > 0 group by 1, 2) t
            join inventario i on i.ubicacion_id = t.ubicacion_id and i.producto_id = t.producto_id and i.cantidad <= 0
            join productos p on p.id = t.producto_id and p.activo and not p.es_servicio and not p.es_paquete join ubicaciones u on u.id = t.ubicacion_id and u.activa and u.tipo <> 'bodega' where t.k <= 10 group by 1 loop
    v_acc := v_acc || jsonb_build_object('p', 3, 't', r.nombre || ' está sin existencia de lo que más vende: ' || r.ps || '.');
  end loop;
  return v || jsonb_build_object('acciones', (select coalesce(jsonb_agg(x->>'t' order by (x->>'p')::int), '[]') from jsonb_array_elements(v_acc) x),
    'por_revisar', alertas_armar(p_dia, p_dia),
    'ventas_sin_asesor', (select count(*) from ventas v2 where dia_mx(v2.fecha) = p_dia and v2.masterpos_id is null and v2.estatus not in ('cancelada', 'devuelta') and v2.cambio_de is null and not exists (select 1 from venta_asesores where venta_id = v2.id)),
    'respaldo', (select jsonb_build_object('fin', fin, 'estatus', estatus) from respaldos order by inicio desc limit 1));
end $$;
revoke all on function resumen_armar(date) from public, anon, authenticated;
grant execute on function resumen_armar(date) to service_role;

create or replace function resumen_diario(p_dia date) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return resumen_armar(p_dia);
end $$;

revoke execute on function rescate_lista(int), rescate_registrar(bigint, text, text, date), recompra_lista(), recompra_registrar(bigint, text, text), duraciones(), fijar_duracion(int, int),
  sugerencias_caja(int, int[], int), resumen_diario(date) from public, anon;
grant execute on function rescate_lista(int), rescate_registrar(bigint, text, text, date), recompra_lista(), recompra_registrar(bigint, text, text), duraciones(), fijar_duracion(int, int),
  sugerencias_caja(int, int[], int), resumen_diario(date) to authenticated;

-- Todas las mañanas a las 8:20 (CDMX): resumen de ayer
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'resumen_diario';
  perform cron.schedule('resumen_diario', '20 14 * * *',
    $c$select net.http_get(url := 'https://stg-pos.vercel.app/api/cron/resumen',
                           headers := jsonb_build_object('x-cron-token', (select valor from public.app_secretos where clave = 'cron_token')), timeout_milliseconds := 60000)$c$);
exception when others then raise notice 'Programación del resumen: %', sqlerrm;
end $$;



-- STG POS · Migración 75: bitácora de retiros de efectivo (solo administración), desde el 1 de enero de 2027
set search_path = public;

-- El monto del sobre sale solo del cierre del día (turnos.retiro). Aquí solo se guarda en qué va cada sobre.
create table if not exists retiros (
  dia date not null check (dia >= date '2027-01-01'),
  ubicacion_id int not null references ubicaciones,
  estado text not null default 'en_sucursal' check (estado in ('en_sucursal', 'no_retirado', 'retirado', 'recibido', 'robo')),
  por text,                                -- quién lo retiró
  monto_manual numeric(12,2) check (monto_manual >= 0),   -- solo si el POS no tiene el monto o viene mal
  recibido numeric(12,2) check (recibido >= 0),
  nota text, actualizado timestamptz not null default now(), usuario_id uuid references usuarios,
  primary key (dia, ubicacion_id)
);
alter table retiros enable row level security;
revoke all on retiros from anon, authenticated;

create or replace function retiros_sobres(p_desde date, p_hasta date)
returns table (dia date, ubicacion_id int, cerrado boolean, automatico boolean, monto_pos numeric, monto_manual numeric, monto numeric, divisas jsonb,
               estado text, por text, recibido numeric, nota text, hay_sobre boolean) language sql stable security definer set search_path = public as $$
  select s.*, (coalesce(s.monto, 0) > 0 or s.divisas is not null or s.estado <> 'en_sucursal') from (
    select coalesce(t.fecha, r.dia), coalesce(t.ubicacion_id, r.ubicacion_id), t.cerrado is not null, coalesce(t.cierre_automatico, false),
           case when t.cerrado is not null and not t.cierre_automatico then coalesce(t.retiro, 0) end, r.monto_manual,
           coalesce(r.monto_manual, case when t.cerrado is not null and not t.cierre_automatico then coalesce(t.retiro, 0) end) as monto,
           (select jsonb_object_agg(d.key, d.value) from jsonb_each_text(case when jsonb_typeof(t.divisas_contadas) = 'object' then t.divisas_contadas else '{}' end) d
             where t.cerrado is not null and d.value ~ '^[0-9.]+$' and d.value::numeric > 0) as divisas,
           coalesce(r.estado, 'en_sucursal') as estado, r.por, r.recibido, r.nota
      from (select * from turnos where fecha between greatest(p_desde, date '2027-01-01') and p_hasta) t
      full join (select * from retiros where retiros.dia between p_desde and p_hasta) r on r.dia = t.fecha and r.ubicacion_id = t.ubicacion_id) s;
$$;
revoke all on function retiros_sobres(date, date) from public, anon, authenticated;

create or replace function retiros_mes(p_mes date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_ini date := date_trunc('month', p_mes)::date; v_fin date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return jsonb_build_object(
    'sucursales', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.nombre), '[]') from ubicaciones u
                    where (u.activa and u.tipo <> 'bodega') or exists (select 1 from retiros_sobres(v_ini, v_fin) s where s.ubicacion_id = u.id and s.hay_sobre)),
    'sobres', (select coalesce(jsonb_agg(to_jsonb(s) order by s.dia, s.ubicacion_id), '[]') from retiros_sobres(v_ini, v_fin) s),
    -- Todo lo que falta por recibir, también de meses anteriores
    'pendientes', (select coalesce(jsonb_agg(to_jsonb(s) order by s.dia, s.ubicacion_id), '[]') from retiros_sobres(date '2027-01-01', hoy_mx()) s
                    where s.hay_sobre and s.estado in ('en_sucursal', 'no_retirado', 'retirado')));
end $$;

-- Mueve uno o varios sobres de etapa. p_sobres: [{"dia":"2027-01-01","ubicacion_id":1}]
create or replace function retiros_marcar(p_sobres jsonb, p_estado text, p_por text default null, p_recibido numeric default null, p_nota text default null, p_monto numeric default null)
returns int language plpgsql security definer set search_path = public as $$
declare x record; s record; v_por text := nullif(trim(p_por), ''); v_nota text := nullif(trim(p_nota), ''); v_monto numeric; v_rec numeric; v_n int := 0;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  if p_estado is null or p_estado not in ('en_sucursal', 'no_retirado', 'retirado', 'recibido', 'robo') then raise exception 'Etapa no válida'; end if;
  if jsonb_typeof(p_sobres) is distinct from 'array' or jsonb_array_length(p_sobres) = 0 then raise exception 'Elige al menos un sobre'; end if;
  if jsonb_array_length(p_sobres) > 1 and (p_recibido is not null or p_monto is not null) then raise exception 'El monto se captura sobre por sobre'; end if;
  if p_estado = 'retirado' and v_por is null then raise exception 'Falta quién lo retiró'; end if;
  if p_recibido < 0 or p_monto < 0 then raise exception 'El monto no puede ser negativo'; end if;
  for x in select distinct (e->>'dia')::date as dia, (e->>'ubicacion_id')::int as ubic from jsonb_array_elements(p_sobres) e loop
    if x.dia < date '2027-01-01' then raise exception 'La bitácora empieza el 1 de enero de 2027'; end if;
    if x.dia > hoy_mx() then raise exception 'Ese día todavía no llega'; end if;
    select * into s from retiros_sobres(x.dia, x.dia) z where z.ubicacion_id = x.ubic;
    v_monto := coalesce(p_monto, s.monto);
    if v_monto is null and s.divisas is null then raise exception 'El sobre del % no tiene monto: escríbelo primero', to_char(x.dia, 'DD/MM'); end if;
    v_rec := case p_estado when 'recibido' then coalesce(p_recibido, case when s.estado = 'recibido' and p_monto is null then s.recibido end, v_monto, 0) end;
    insert into retiros as r (dia, ubicacion_id, estado, por, monto_manual, recibido, nota, usuario_id)
    values (x.dia, x.ubic, p_estado, case when p_estado in ('retirado', 'recibido', 'robo') then coalesce(v_por, s.por) end,
            case when p_monto is not null and p_monto is distinct from s.monto_pos then p_monto when p_monto is null then s.monto_manual end, v_rec, coalesce(v_nota, s.nota), mi_usuario())
    on conflict (dia, ubicacion_id) do update set estado = excluded.estado, por = excluded.por, monto_manual = excluded.monto_manual, recibido = excluded.recibido,
           nota = excluded.nota, usuario_id = excluded.usuario_id, actualizado = now();
    -- Lo recibido pasa solo a la conciliación del efectivo; si se regresa de etapa, se quita
    if p_estado in ('recibido', 'robo') then
      insert into conciliaciones (dia, ubicacion_id, medio, recibido, nota, usuario_id)
      values (x.dia, x.ubic, 'efectivo', coalesce(v_rec, 0), concat_ws(': ', case p_estado when 'robo' then 'Robo confirmado' else 'Bitácora de retiros' end, v_nota), mi_usuario())
      on conflict (dia, ubicacion_id, medio) do update set recibido = excluded.recibido, nota = excluded.nota, usuario_id = excluded.usuario_id, actualizado = now();
    elsif s.estado in ('recibido', 'robo') then
      delete from conciliaciones where dia = x.dia and ubicacion_id = x.ubic and medio = 'efectivo';
    end if;
    perform anotar('retiro_efectivo', x.ubic, 'R-' || x.ubic || '-' || x.dia,
      jsonb_strip_nulls(jsonb_build_object('estado', p_estado, 'antes', s.estado, 'por', v_por, 'monto', v_monto, 'recibido', v_rec, 'nota', v_nota)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function retiros_historia(p_dia date, p_ubic int) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('fecha', b.fecha, 'quien', u.nombre, 'detalle', b.detalle) order by b.id desc), '[]')
            from bitacora b left join usuarios u on u.id = b.usuario_id where b.accion = 'retiro_efectivo' and b.referencia = 'R-' || p_ubic || '-' || p_dia);
end $$;

revoke execute on function retiros_mes(date), retiros_marcar(jsonb, text, text, numeric, text, numeric), retiros_historia(date, int) from public, anon;
grant execute on function retiros_mes(date), retiros_marcar(jsonb, text, text, numeric, text, numeric), retiros_historia(date, int) to authenticated;



-- STG POS · Migración 76: diciembre de 2026 en la bitácora de retiros, en modo prueba
-- No toca la conciliación ni se mezcla con lo pendiente de enero.
set search_path = public;

alter table retiros drop constraint if exists retiros_dia_check;
alter table retiros add constraint retiros_dia_check check (dia >= date '2026-12-01');

-- Total de efectivo por día según el reporte del mes (pestaña EFECTIVO), para comparar contra lo capturado
create table if not exists retiros_efectivo_dia (dia date primary key, total numeric(12,2) not null);
alter table retiros_efectivo_dia enable row level security;
revoke all on retiros_efectivo_dia from anon, authenticated;

create or replace function retiros_sobres(p_desde date, p_hasta date)
returns table (dia date, ubicacion_id int, cerrado boolean, automatico boolean, monto_pos numeric, monto_manual numeric, monto numeric, divisas jsonb,
               estado text, por text, recibido numeric, nota text, hay_sobre boolean) language sql stable security definer set search_path = public as $$
  select s.*, (coalesce(s.monto, 0) > 0 or s.divisas is not null or s.estado <> 'en_sucursal') from (
    select coalesce(t.fecha, r.dia), coalesce(t.ubicacion_id, r.ubicacion_id), coalesce(t.cerrado, false), coalesce(t.automatico, false),
           t.monto as monto_pos, r.monto_manual,
           coalesce(r.monto_manual, t.monto) as monto,
           (select jsonb_object_agg(d.key, d.value) from jsonb_each_text(case when jsonb_typeof(t.divisas_contadas) = 'object' then t.divisas_contadas else '{}' end) d
             where t.cerrado and d.value ~ '^[0-9.]+$' and d.value::numeric > 0) as divisas,
           coalesce(r.estado, 'en_sucursal') as estado, r.por, r.recibido, r.nota
      from (
        -- Desde enero: lo que se guardó en el sobre al cerrar
        select x.fecha, x.ubicacion_id, x.cerrado is not null as cerrado, x.cierre_automatico as automatico, x.divisas_contadas,
               case when x.cerrado is not null and not x.cierre_automatico then coalesce(x.retiro, 0) end as monto
          from turnos x where x.fecha between greatest(p_desde, date '2027-01-01') and p_hasta
        union all
        -- Diciembre (prueba): el efectivo cobrado en STG POS ese día
        select coalesce(x.fecha, c.dia), coalesce(x.ubicacion_id, c.ubicacion_id), x.id is null or x.cerrado is not null, false, x.divisas_contadas,
               case when c.total is not null then greatest(c.total, 0) when x.cerrado is not null and not x.cierre_automatico then 0 end
          from (select * from turnos where fecha between greatest(p_desde, date '2026-12-01') and least(p_hasta, date '2026-12-31')) x
          full join (select dia_mx(p.fecha) as dia, p.ubicacion_id, sum(p.monto) as total from pagos p
                      where p.metodo = 'efectivo' and p.moneda = 'MXN' and dia_mx(p.fecha) between greatest(p_desde, date '2026-12-01') and least(p_hasta, date '2026-12-31') group by 1, 2) c
            on c.dia = x.fecha and c.ubicacion_id = x.ubicacion_id) t
      full join (select * from retiros where retiros.dia between p_desde and p_hasta) r on r.dia = t.fecha and r.ubicacion_id = t.ubicacion_id) s;
$$;
revoke all on function retiros_sobres(date, date) from public, anon, authenticated;

create or replace function retiros_mes(p_mes date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_ini date := date_trunc('month', p_mes)::date; v_fin date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return jsonb_build_object(
    'prueba', v_ini < date '2027-01-01',
    'efectivo_dia', (select coalesce(jsonb_object_agg(e.dia, e.total), '{}') from retiros_efectivo_dia e where e.dia between v_ini and v_fin),
    'sucursales', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.nombre), '[]') from ubicaciones u
                    where (u.activa and u.tipo <> 'bodega') or exists (select 1 from retiros_sobres(v_ini, v_fin) s where s.ubicacion_id = u.id and s.hay_sobre)),
    'sobres', (select coalesce(jsonb_agg(to_jsonb(s) order by s.dia, s.ubicacion_id), '[]') from retiros_sobres(v_ini, v_fin) s),
    -- Todo lo que falta por recibir, también de meses anteriores
    'pendientes', (select coalesce(jsonb_agg(to_jsonb(s) order by s.dia, s.ubicacion_id), '[]') from retiros_sobres(case when v_ini < date '2027-01-01' then v_ini else date '2027-01-01' end, case when v_ini < date '2027-01-01' then v_fin else hoy_mx() end) s
                    where s.hay_sobre and s.estado in ('en_sucursal', 'no_retirado', 'retirado')));
end $$;

create or replace function retiros_marcar(p_sobres jsonb, p_estado text, p_por text default null, p_recibido numeric default null, p_nota text default null, p_monto numeric default null)
returns int language plpgsql security definer set search_path = public as $$
declare x record; s record; v_por text := nullif(trim(p_por), ''); v_nota text := nullif(trim(p_nota), ''); v_monto numeric; v_rec numeric; v_n int := 0;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  if p_estado is null or p_estado not in ('en_sucursal', 'no_retirado', 'retirado', 'recibido', 'robo') then raise exception 'Etapa no válida'; end if;
  if jsonb_typeof(p_sobres) is distinct from 'array' or jsonb_array_length(p_sobres) = 0 then raise exception 'Elige al menos un sobre'; end if;
  if jsonb_array_length(p_sobres) > 1 and (p_recibido is not null or p_monto is not null) then raise exception 'El monto se captura sobre por sobre'; end if;
  if p_estado = 'retirado' and v_por is null then raise exception 'Falta quién lo retiró'; end if;
  if p_recibido < 0 or p_monto < 0 then raise exception 'El monto no puede ser negativo'; end if;
  for x in select distinct (e->>'dia')::date as dia, (e->>'ubicacion_id')::int as ubic from jsonb_array_elements(p_sobres) e loop
    if x.dia < date '2026-12-01' then raise exception 'La bitácora empieza en diciembre de 2026'; end if;
    if x.dia > hoy_mx() then raise exception 'Ese día todavía no llega'; end if;
    select * into s from retiros_sobres(x.dia, x.dia) z where z.ubicacion_id = x.ubic;
    v_monto := coalesce(p_monto, s.monto);
    if v_monto is null and s.divisas is null then raise exception 'El sobre del % no tiene monto: escríbelo primero', to_char(x.dia, 'DD/MM'); end if;
    v_rec := case p_estado when 'recibido' then coalesce(p_recibido, case when s.estado = 'recibido' and p_monto is null then s.recibido end, v_monto, 0) end;
    insert into retiros as r (dia, ubicacion_id, estado, por, monto_manual, recibido, nota, usuario_id)
    values (x.dia, x.ubic, p_estado, case when p_estado in ('retirado', 'recibido', 'robo') then coalesce(v_por, s.por) end,
            case when p_monto is not null and p_monto is distinct from s.monto_pos then p_monto when p_monto is null then s.monto_manual end, v_rec, coalesce(v_nota, s.nota), mi_usuario())
    on conflict (dia, ubicacion_id) do update set estado = excluded.estado, por = excluded.por, monto_manual = excluded.monto_manual, recibido = excluded.recibido,
           nota = excluded.nota, usuario_id = excluded.usuario_id, actualizado = now();
    -- Lo recibido pasa solo a la conciliación del efectivo; si se regresa de etapa, se quita
    if x.dia < date '2027-01-01' then null;   -- la prueba de diciembre no toca la conciliación
    elsif p_estado in ('recibido', 'robo') then
      insert into conciliaciones (dia, ubicacion_id, medio, recibido, nota, usuario_id)
      values (x.dia, x.ubic, 'efectivo', coalesce(v_rec, 0), concat_ws(': ', case p_estado when 'robo' then 'Robo confirmado' else 'Bitácora de retiros' end, v_nota), mi_usuario())
      on conflict (dia, ubicacion_id, medio) do update set recibido = excluded.recibido, nota = excluded.nota, usuario_id = excluded.usuario_id, actualizado = now();
    elsif s.estado in ('recibido', 'robo') then
      delete from conciliaciones where dia = x.dia and ubicacion_id = x.ubic and medio = 'efectivo';
    end if;
    perform anotar('retiro_efectivo', x.ubic, 'R-' || x.ubic || '-' || x.dia,
      jsonb_strip_nulls(jsonb_build_object('estado', p_estado, 'antes', s.estado, 'por', v_por, 'monto', v_monto, 'recibido', v_rec, 'nota', v_nota)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

insert into retiros_efectivo_dia (dia, total) values
  ('2026-12-01', 10950), ('2026-12-02', 3550), ('2026-12-03', 2650), ('2026-12-04', 5350), ('2026-12-05', 3100), ('2026-12-06', 800), ('2026-12-07', 14180), ('2026-12-08', 10150), ('2026-12-09', 1450), ('2026-12-10', 6355.17), ('2026-12-11', 16300), ('2026-12-12', 7950), ('2026-12-13', 6950), ('2026-12-14', 11860), ('2026-12-15', 9000), ('2026-12-16', 4700), ('2026-12-17', 1350), ('2026-12-18', 1800)
on conflict (dia) do nothing;

-- Lo que la hoja «BITACORA DE RETIRO» marca como Recibido (la hoja no trae montos)
insert into retiros (dia, ubicacion_id, estado)
select v.dia::date, u.id, 'recibido' from (values
  ('2026-12-01', 'Toreo 1'), ('2026-12-01', 'Delta'), ('2026-12-01', 'Lindavista 1'), ('2026-12-01', 'Lindavista 2'), ('2026-12-01', 'Tepeyac'), ('2026-12-01', 'STG Satélite'),
  ('2026-12-02', 'Tlalne'), ('2026-12-02', 'Satélite 1'), ('2026-12-02', 'Delta'), ('2026-12-02', 'Lindavista 1'), ('2026-12-02', 'Tepeyac'),
  ('2026-12-03', 'Tlalne'), ('2026-12-03', 'Toreo 1'), ('2026-12-03', 'Lindavista 1'), ('2026-12-03', 'Tepeyac'),
  ('2026-12-04', 'Satélite 1'), ('2026-12-04', 'Delta'), ('2026-12-04', 'Lindavista 2'),
  ('2026-12-05', 'Toreo 1'), ('2026-12-05', 'Lindavista 1'), ('2026-12-05', 'Tepeyac'),
  ('2026-12-06', 'Lindavista 1'), ('2026-12-06', 'Tepeyac'),
  ('2026-12-07', 'Tlalne'), ('2026-12-07', 'Lindavista 2'), ('2026-12-07', 'Tepeyac'),
  ('2026-12-08', 'Tlalne'), ('2026-12-08', 'Lindavista 2'),
  ('2026-12-10', 'Satélite 1'), ('2026-12-10', 'Lindavista 2'),
  ('2026-12-11', 'Tlalne'), ('2026-12-11', 'STG Satélite'),
  ('2026-12-12', 'Satélite 1'), ('2026-12-12', 'Delta'),
  ('2026-12-13', 'Lindavista 2'),
  ('2026-12-14', 'Delta'), ('2026-12-14', 'Lindavista 2')) v (dia, nombre) join ubicaciones u on u.nombre = v.nombre
on conflict (dia, ubicacion_id) do nothing;



-- STG POS · Migración 77: un solo sobre por sucursal y día en la bitácora de retiros,
-- aunque la sucursal haya cerrado y vuelto a abrir el mismo día (se suma lo de cada cierre).
set search_path = public;

create or replace function retiros_sobres(p_desde date, p_hasta date)
returns table (dia date, ubicacion_id int, cerrado boolean, automatico boolean, monto_pos numeric, monto_manual numeric, monto numeric, divisas jsonb,
               estado text, por text, recibido numeric, nota text, hay_sobre boolean) language sql stable security definer set search_path = public as $$
  with dias as (
    select x.fecha, x.ubicacion_id, bool_and(x.cerrado is not null) as cerrado, bool_or(coalesce(x.cierre_automatico, false)) as automatico,
           coalesce(sum(x.retiro) filter (where x.cerrado is not null and not coalesce(x.cierre_automatico, false)), 0) as retiro
      from turnos x where x.fecha between greatest(p_desde, date '2026-12-01') and p_hasta group by 1, 2),
  billetes as (
    select b.fecha, b.ubicacion_id, jsonb_object_agg(b.key, b.total) as divisas from (
      select x.fecha, x.ubicacion_id, d.key, sum(d.value::numeric) as total
        from turnos x cross join lateral jsonb_each_text(case when jsonb_typeof(x.divisas_contadas) = 'object' then x.divisas_contadas else '{}' end) d
       where x.fecha between greatest(p_desde, date '2026-12-01') and p_hasta and x.cerrado is not null and d.value ~ '^[0-9]+([.][0-9]+)?$'
       group by 1, 2, 3 having sum(d.value::numeric) > 0) b group by 1, 2),
  cobrado as (
    select dia_mx(p.fecha) as fecha, p.ubicacion_id, greatest(sum(p.monto), 0) as total from pagos p
     where p.metodo = 'efectivo' and p.moneda = 'MXN' and dia_mx(p.fecha) between greatest(p_desde, date '2026-12-01') and least(p_hasta, date '2026-12-31') group by 1, 2),
  base as (
    -- Desde enero: lo que se guardó en el sobre al cerrar. Si nadie contó (cierre automático) y no hay nada guardado, falta el monto
    select d.fecha, d.ubicacion_id, d.cerrado, d.automatico, case when d.cerrado and (d.retiro > 0 or not d.automatico) then d.retiro end as monto
      from dias d where d.fecha >= date '2027-01-01'
    union all
    -- Diciembre (prueba): el efectivo cobrado en STG POS ese día
    select coalesce(d.fecha, c.fecha), coalesce(d.ubicacion_id, c.ubicacion_id), coalesce(d.cerrado, true), false,
           case when c.total is not null then c.total when d.cerrado then 0 end
      from (select * from dias where fecha < date '2027-01-01') d full join cobrado c on c.fecha = d.fecha and c.ubicacion_id = d.ubicacion_id)
  select s.*, (coalesce(s.monto, 0) > 0 or s.divisas is not null or s.estado <> 'en_sucursal') from (
    select coalesce(t.fecha, r.dia), coalesce(t.ubicacion_id, r.ubicacion_id), coalesce(t.cerrado, false), coalesce(t.automatico, false),
           t.monto as monto_pos, r.monto_manual, coalesce(r.monto_manual, t.monto) as monto, b.divisas,
           coalesce(r.estado, 'en_sucursal') as estado, r.por, r.recibido, r.nota
      from base t
      left join billetes b on b.fecha = t.fecha and b.ubicacion_id = t.ubicacion_id
      full join (select * from retiros where retiros.dia between p_desde and p_hasta) r on r.dia = t.fecha and r.ubicacion_id = t.ubicacion_id) s;
$$;
revoke all on function retiros_sobres(date, date) from public, anon, authenticated;



select 'LISTO: etapas instaladas y apagadas' as resultado,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
          and p.proname in ('registrar_error', 'respaldo_tablas', 'registrar_venta_sin_internet', 'registrar_cambio', 'conciliacion', 'alertas', 'rescate_lista', 'recompra_lista', 'sugerencias_caja', 'resumen_diario', 'retiros_mes')) || ' de 11' as funciones,
       (select count(*) from retiros where dia < date '2027-01-01') || ' de 37' as diciembre,
       (select string_agg(jobname, ', ') from cron.job where jobname in ('respaldo_diario', 'resumen_diario')) as programados,
       (select valor from config where clave = 'funciones') as encendidas;
