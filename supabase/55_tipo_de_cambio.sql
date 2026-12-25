-- STG POS · Migración 55 (24-dic-2026): tipo de cambio y cobro en efectivo con dólares, euros u otras monedas
set search_path = public;

-- ───────── Tipos de cambio ─────────
-- casa: el que se usa para cobrar (lo fija administración) · referencia: el del mercado, se actualiza solo cada mañana
create table if not exists tipos_cambio (
  moneda text primary key,
  nombre text not null,
  simbolo text not null default '$',
  casa numeric(10,4),
  referencia numeric(10,4),
  referencia_fecha date,
  auto boolean not null default false,       -- si es true, casa = referencia − margen cada mañana
  margen numeric(10,4) not null default 0,
  activa boolean not null default true,
  actualizado timestamptz,
  actualizado_por uuid references usuarios
);
alter table tipos_cambio enable row level security;
drop policy if exists "tipos de cambio leer" on tipos_cambio;
create policy "tipos de cambio leer" on tipos_cambio for select to authenticated using (true);
insert into tipos_cambio (moneda, nombre, simbolo, activa) values
  ('USD', 'Dólar estadounidense', 'US$', true), ('EUR', 'Euro', '€', true), ('CAD', 'Dólar canadiense', 'C$', false), ('GBP', 'Libra esterlina', '£', false)
on conflict (moneda) do nothing;

-- Administración fija el tipo de cambio de la casa
create or replace function fijar_tipo_cambio(p_moneda text, p_casa numeric, p_auto boolean, p_margen numeric, p_activa boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not es_admin() then raise exception 'Solo administración fija el tipo de cambio'; end if;
  if p_casa is not null and (p_casa <= 0 or p_casa > 1000) then raise exception 'Tipo de cambio no válido'; end if;
  select * into v from tipos_cambio where moneda = p_moneda;
  if v.moneda is null then raise exception 'Moneda no encontrada'; end if;
  update tipos_cambio set
    casa = case when p_auto and referencia is not null then round(referencia - coalesce(p_margen, 0), 2) else p_casa end,
    auto = coalesce(p_auto, false), margen = coalesce(p_margen, 0), activa = coalesce(p_activa, activa),
    actualizado = now(), actualizado_por = mi_usuario()
   where moneda = p_moneda;
  perform anotar('tipo_cambio', null, p_moneda, jsonb_build_object('antes', v.casa, 'casa', p_casa, 'auto', p_auto, 'margen', p_margen, 'activa', p_activa));
end $$;
grant execute on function fijar_tipo_cambio(text, numeric, boolean, numeric, boolean) to authenticated;

-- El servidor de la app guarda el tipo de cambio de referencia (y ajusta los automáticos)
create or replace function guardar_referencias(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare k text;
begin
  for k in select jsonb_object_keys(p->'tasas') loop
    update tipos_cambio set referencia = (p->'tasas'->>k)::numeric, referencia_fecha = (p->>'fecha')::date,
      casa = case when auto then round((p->'tasas'->>k)::numeric - margen, 2) else casa end,
      actualizado = case when auto then now() else actualizado end
     where moneda = k;
  end loop;
end $$;
revoke all on function guardar_referencias(jsonb) from public, anon, authenticated;
grant execute on function guardar_referencias(jsonb) to service_role;

-- ───────── Pagos en otra moneda ─────────
alter table pagos add column if not exists moneda text not null default 'MXN';
alter table pagos add column if not exists monto_moneda numeric(12,2);
alter table pagos add column if not exists tipo_cambio numeric(10,4);

-- La base revisa que el monto en pesos cuadre con el tipo de cambio de la casa (no se puede alterar desde la caja)
create or replace function validar_pago_divisa() returns trigger language plpgsql security definer set search_path = public as $$
declare v_tc numeric;
begin
  if coalesce(new.moneda, 'MXN') = 'MXN' then new.moneda := 'MXN'; return new; end if;
  if new.monto < 0 then return new; end if;
  if new.metodo <> 'efectivo' then raise exception 'Solo el efectivo se puede cobrar en otra moneda'; end if;
  if coalesce(new.monto_moneda, 0) <= 0 then raise exception 'Falta la cantidad recibida en %', new.moneda; end if;
  select casa into v_tc from tipos_cambio where moneda = new.moneda and activa;
  if v_tc is null then raise exception 'No hay tipo de cambio para %. Pídele a administración que lo fije.', new.moneda; end if;
  if new.tipo_cambio is not null and abs(new.tipo_cambio - v_tc) > 0.0001 then
    raise exception 'El tipo de cambio del % cambió a $%. Vuelve a cobrar.', new.moneda, v_tc; end if;
  new.tipo_cambio := v_tc;
  -- El monto en pesos debe cuadrar con el tipo de cambio de la casa (se toleran centavos de redondeo)
  if abs(coalesce(new.monto, 0) - round(new.monto_moneda * v_tc, 2)) > 0.5 then
    raise exception 'El monto en pesos no cuadra: % % a $% son $%', new.monto_moneda, new.moneda, v_tc, round(new.monto_moneda * v_tc, 2); end if;
  return new;
end $$;
drop trigger if exists validar_pago_divisa on pagos;
create trigger validar_pago_divisa before insert on pagos for each row execute function validar_pago_divisa();

-- La caja guarda la moneda de cada pago
do $$ declare d text; n text; begin
  d := pg_get_functiondef('registrar_venta(jsonb)'::regprocedure);
  if position('monto_moneda' in d) = 0 then
    n := regexp_replace(d, 'insert into pagos \(venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id, terminal, msi\)',
      'insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id, terminal, msi, moneda, monto_moneda, tipo_cambio)');
    n := regexp_replace(n, 'else 0 end(\s+)from jsonb_array_elements\(coalesce\(p->''pagos''',
      'else 0 end, coalesce(nullif(x->>''moneda'',''''), ''MXN''), nullif(x->>''monto_moneda'','''')::numeric, nullif(x->>''tipo_cambio'','''')::numeric\1from jsonb_array_elements(coalesce(p->''pagos''');
    -- Al convertir divisas pueden sobrar centavos: se aceptan hasta 50 centavos de más
    n := replace(n, 'if v_pagado > v_total then raise exception', 'if v_pagado > v_total + 0.5 then raise exception');
    if position('nullif(x->>''monto_moneda''' in n) = 0 or position('v_total + 0.5' in n) = 0 then raise exception 'No se pudo ajustar registrar_venta'; end if;
    execute n;
  end if;
end $$;

-- Abonos de apartados en otra moneda
drop function if exists registrar_abono(bigint, int, metodo_pago, numeric, text, text, smallint);
create or replace function registrar_abono(p_venta bigint, p_ubic int, p_metodo metodo_pago, p_monto numeric, p_ultimos4 text default null,
                                           p_terminal text default null, p_msi smallint default 0,
                                           p_moneda text default 'MXN', p_monto_moneda numeric default null, p_tipo_cambio numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_turno int; v record; v_tc numeric; v_monto numeric := p_monto;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_metodo = 'migracion' then raise exception 'Método inválido'; end if;
  select id into v_turno from turnos where ubicacion_id = p_ubic and cerrado is null;
  if v_turno is null then raise exception 'Primero abre el día en esta sucursal'; end if;
  select * into v from ventas where id = p_venta for update;
  if v.estatus <> 'abierta' then raise exception 'Este apartado no está abierto'; end if;
  if coalesce(p_moneda, 'MXN') <> 'MXN' then
    select casa into v_tc from tipos_cambio where moneda = p_moneda and activa;
    if v_tc is null then raise exception 'No hay tipo de cambio para %', p_moneda; end if;
    v_monto := round(coalesce(p_monto_moneda, 0) * v_tc, 2);
    if v_monto > v.total - v.pagado and v_monto - (v.total - v.pagado) <= 0.5 then v_monto := v.total - v.pagado; end if;  -- centavos de redondeo
  end if;
  if v_monto <= 0 or v_monto > v.total - v.pagado then
    raise exception 'El abono debe ser entre $0 y $% (saldo pendiente)', v.total - v.pagado; end if;
  insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id, terminal, msi, moneda, monto_moneda, tipo_cambio)
  values (p_venta, p_ubic, v_turno, p_metodo, v_monto, p_ultimos4, mi_usuario(), nullif(p_terminal,''),
          case when p_metodo = 'tarjeta_credito' then coalesce(p_msi, 0) else 0 end,
          coalesce(p_moneda, 'MXN'), p_monto_moneda, p_tipo_cambio);
  select * into v from ventas where id = p_venta;
  return jsonb_build_object('pagado', v.pagado, 'pendiente', v.total - v.pagado, 'estatus', v.estatus);
end $$;
grant execute on function registrar_abono(bigint, int, metodo_pago, numeric, text, text, smallint, text, numeric, numeric) to authenticated;

-- ───────── Corte de caja: las divisas se cuentan aparte ─────────
-- El efectivo en pesos ya no incluye lo que se cobró en otra moneda
create or replace function efectivo_en_caja(p_turno int) returns numeric language sql stable security definer set search_path = public as $$
  select t.efectivo_inicial + coalesce((select sum(monto) from pagos where turno_id = t.id and metodo = 'efectivo' and moneda = 'MXN'),0)
  from turnos t where t.id = p_turno $$;
revoke execute on function efectivo_en_caja(int) from public, anon, authenticated;

alter table turnos add column if not exists divisas_contadas jsonb;

-- Qué monedas hay que contar al cerrar (sin decir cuánto: arqueo ciego)
create or replace function monedas_del_turno(p_turno int) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct moneda order by moneda), '{}') from pagos where turno_id = p_turno and moneda <> 'MXN' and mi_usuario() is not null;
$$;
-- Lo que debería haber de cada moneda (solo administración)
create or replace function divisas_turno(p_turno int) returns jsonb language sql stable security definer set search_path = public as $$
  select case when es_admin() then coalesce(jsonb_object_agg(moneda, total), '{}') end
    from (select moneda, sum(monto_moneda) total from pagos where turno_id = p_turno and moneda <> 'MXN' group by moneda) x;
$$;
create or replace function guardar_divisas(p_turno int, p_conteo jsonb) returns void language plpgsql security definer set search_path = public as $$
declare k text; v_esp numeric; v_dif jsonb := '{}'::jsonb; t record;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select * into t from turnos where id = p_turno;
  if t.id is null or t.cerrado is not null then raise exception 'Este día ya está cerrado'; end if;
  update turnos set divisas_contadas = p_conteo where id = p_turno;
  for k in select distinct moneda from pagos where turno_id = p_turno and moneda <> 'MXN' loop
    select coalesce(sum(monto_moneda), 0) into v_esp from pagos where turno_id = p_turno and moneda = k;
    if abs(coalesce((p_conteo->>k)::numeric, 0) - v_esp) >= 1 then
      v_dif := v_dif || jsonb_build_object(k, jsonb_build_object('contado', coalesce((p_conteo->>k)::numeric, 0), 'sistema', v_esp));
    end if;
  end loop;
  if v_dif <> '{}'::jsonb then perform anotar('divisas_con_diferencia', t.ubicacion_id, p_turno::text, v_dif); end if;
end $$;
grant execute on function monedas_del_turno(int), divisas_turno(int), guardar_divisas(int, jsonb) to authenticated;

-- ───────── Actualización diaria del tipo de cambio de referencia (9:15 am CDMX) ─────────
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'tipo_cambio';
  perform cron.schedule('tipo_cambio', '15 15 * * *',
    $c$select net.http_get(url := 'https://stg-pos.vercel.app/api/cron/tipo-cambio',
                           headers := jsonb_build_object('x-cron-token', (select valor from public.app_secretos where clave = 'cron_token')))$c$);
exception when others then raise notice 'Programación del tipo de cambio: %', sqlerrm;
end $$;

select 'listo' as migracion_55, (select string_agg(moneda, ', ') from tipos_cambio where activa) as monedas_activas;
