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

select 'MIGRACIÓN 71 LISTA: vender sin internet' as resultado;
