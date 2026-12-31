-- 68: Cobros a prueba de errores (30-dic-2026)
-- 1) Si el internet de la plaza falla y el asesor vuelve a tocar "Cobrar" o "Abonar", NO se duplica la venta ni el abono.
-- 2) Un pago con monto negativo ya no se acepta (antes inflaba lo cobrado).

create table if not exists operaciones_unicas (
  clave text primary key,
  usuario_id uuid,
  resultado jsonb not null,
  creado timestamptz not null default now()
);
alter table operaciones_unicas enable row level security;

-- Venta / apartado con clave única por carrito
create or replace function registrar_venta_unica(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_clave text := nullif(p->>'clave', ''); v_res jsonb;
begin
  if v_clave is null then return registrar_venta(p); end if;
  perform pg_advisory_xact_lock(hashtext('venta:' || v_clave));
  select resultado into v_res from operaciones_unicas where clave = 'venta:' || v_clave;
  if v_res is not null then return v_res || jsonb_build_object('repetida', true); end if;
  v_res := registrar_venta(p - 'clave');
  insert into operaciones_unicas(clave, usuario_id, resultado) values ('venta:' || v_clave, mi_usuario(), v_res);
  return v_res;
end $$;

-- Abono con clave única por intento
create or replace function registrar_abono_unico(p_clave text, p_venta bigint, p_ubic integer, p_metodo metodo_pago, p_monto numeric,
  p_ultimos4 text default null, p_terminal text default null, p_msi smallint default 0, p_moneda text default null,
  p_monto_moneda numeric default null, p_tipo_cambio numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_res jsonb;
begin
  if nullif(p_clave, '') is null then
    return registrar_abono(p_venta, p_ubic, p_metodo, p_monto, p_ultimos4, p_terminal, coalesce(p_msi, 0::smallint), p_moneda, p_monto_moneda, p_tipo_cambio);
  end if;
  perform pg_advisory_xact_lock(hashtext('abono:' || p_clave));
  select resultado into v_res from operaciones_unicas where clave = 'abono:' || p_clave;
  if v_res is not null then return v_res || jsonb_build_object('repetida', true); end if;
  v_res := registrar_abono(p_venta, p_ubic, p_metodo, p_monto, p_ultimos4, p_terminal, coalesce(p_msi, 0::smallint), p_moneda, p_monto_moneda, p_tipo_cambio);
  insert into operaciones_unicas(clave, usuario_id, resultado) values ('abono:' || p_clave, mi_usuario(), v_res);
  return v_res;
end $$;

grant execute on function registrar_venta_unica(jsonb) to authenticated;
grant execute on function registrar_abono_unico(text, bigint, integer, metodo_pago, numeric, text, text, smallint, text, numeric, numeric) to authenticated;

-- Pagos negativos: rechazados
do $$ declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('registrar_venta(jsonb)'::regprocedure);
  if position('Hay un pago con monto negativo' in v_def) > 0 then return; end if;
  v_nuevo := replace(v_def,
    $q$  select coalesce(sum((x->>'monto')::numeric),0) into v_pagado from jsonb_array_elements(coalesce(p->'pagos','[]')) x;$q$,
    $q$  if exists (select 1 from jsonb_array_elements(coalesce(p->'pagos','[]')) x where coalesce(nullif(x->>'monto','')::numeric, 0) < 0) then
    raise exception 'Hay un pago con monto negativo. Revisa los montos.';
  end if;
  select coalesce(sum((x->>'monto')::numeric),0) into v_pagado from jsonb_array_elements(coalesce(p->'pagos','[]')) x;$q$);
  if v_nuevo = v_def then raise exception 'No encontré el cálculo de pagos en registrar_venta'; end if;
  execute v_nuevo;
end $$;

-- 3) Seguridad: funciones internas que nadie debe poder llamar directo desde la app
--    (mover_inventario cambiaba piezas sin revisar quién lo pedía; ahora solo la usan las otras funciones del sistema)
revoke execute on function mover_inventario(int, int, int, tipo_mov, text, text) from public, anon, authenticated;
revoke execute on function cabina_estado(int, int, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function cabina_libre(int, timestamptz, int, boolean, bigint) from public, anon, authenticated;

select 'COBROS A PRUEBA DE ERRORES: LISTO' as resultado;
