-- STG POS · Migración 38 (24-dic-2026): fecha límite para liquidar apartados
set search_path = public;

alter table ventas add column if not exists fecha_limite date;

-- Todo apartado nuevo nace con 30 días de plazo si no se indica otra fecha
create or replace function ventas_fecha_limite_default() returns trigger language plpgsql as $$
begin
  if new.tipo = 'apartado' and new.fecha_limite is null and new.masterpos_id is null then
    new.fecha_limite := (coalesce(new.fecha, now()) at time zone 'America/Mexico_City')::date + 30;
  end if;
  return new;
end $$;
drop trigger if exists trg_ventas_fecha_limite on ventas;
create trigger trg_ventas_fecha_limite before insert on ventas for each row execute function ventas_fecha_limite_default();

-- Fijar o cambiar la fecha límite de un apartado abierto (queda en bitácora)
create or replace function fijar_fecha_limite(p_venta bigint, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_fecha is null then raise exception 'Indica la fecha límite'; end if;
  select id, tipo, estatus, ubicacion_id, codigo, fecha_limite into v from ventas where id = p_venta;
  if v.id is null or v.tipo <> 'apartado' then raise exception 'Apartado no encontrado'; end if;
  if v.estatus <> 'abierta' then raise exception 'El apartado ya no está abierto'; end if;
  if p_fecha < hoy_mx() then raise exception 'La fecha límite no puede ser anterior a hoy'; end if;
  if v.fecha_limite is not distinct from p_fecha then return; end if;
  update ventas set fecha_limite = p_fecha where id = p_venta;
  perform anotar('fecha_limite_apartado', v.ubicacion_id, v.codigo, jsonb_build_object('antes', v.fecha_limite, 'ahora', p_fecha));
end $$;
grant execute on function fijar_fecha_limite(bigint, date) to authenticated;

create or replace function apartados_por_cobrar(p_ubic int default null, p_q text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); v_ase boolean := not es_gerente(); v_q text := nullif(trim(coalesce(p_q,'')), '');
        v_dig text := regexp_replace(coalesce(p_q,''), '\D', '', 'g'); v_hoy date := hoy_mx();
begin
  if v_yo is null then raise exception 'Sesión no válida'; end if;
  return (with a as (
    select v.id, v.codigo, v.fecha, v.total, v.pagado, v.total - v.pagado as saldo, v.ubicacion_id, u.nombre as sucursal, v.fecha_limite,
           coalesce(c.nombre, v.cliente_nombre) as cliente, c.telefono,
           (select max(p.fecha) from pagos p where p.venta_id = v.id and p.monto > 0) as ultimo_abono,
           (select string_agg(us.nombre, ', ' order by va.porcentaje desc) from venta_asesores va join usuarios us on us.id = va.usuario_id where va.venta_id = v.id) as asesores,
           exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = v_yo) as mio
    from ventas v join ubicaciones u on u.id = v.ubicacion_id left join clientes c on c.id = v.cliente_id
    where v.tipo = 'apartado' and v.estatus = 'abierta' and v.total - v.pagado > 0.009
      and case when v_q is not null then
             (length(v_dig) >= 7 and c.telefono like '%' || v_dig || '%') or v.codigo ilike '%' || v_q || '%'
             or (length(v_q) >= 3 and (coalesce(c.nombre, v.cliente_nombre) ilike '%' || v_q || '%'))
           else (p_ubic is null or v.ubicacion_id = p_ubic)
             and (not v_ase or exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = v_yo)) end
    ),
  f as (select a.*, v_hoy - (coalesce(a.ultimo_abono, a.fecha) at time zone 'America/Mexico_City')::date as dias_sin_abono,
               v_hoy - (a.fecha at time zone 'America/Mexico_City')::date as dias_abierto,
               a.fecha_limite - v_hoy as dias_para_vencer from a)
  select jsonb_build_object(
    'resumen', jsonb_build_object('numero', count(*), 'saldo', coalesce(sum(saldo),0),
       'atrasados', count(*) filter (where dias_sin_abono > 30), 'saldo_atrasado', coalesce(sum(saldo) filter (where dias_sin_abono > 30), 0),
       'casi', count(*) filter (where pagado / nullif(total,0) >= 0.7),
       'vencidos', count(*) filter (where dias_para_vencer < 0), 'saldo_vencido', coalesce(sum(saldo) filter (where dias_para_vencer < 0), 0),
       'por_vencer', count(*) filter (where dias_para_vencer between 0 and 7)),
    'filas', coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'fecha', fecha, 'total', total, 'pagado', pagado, 'saldo', saldo,
       'sucursal', sucursal, 'cliente', cliente, 'telefono', telefono, 'ultimo_abono', ultimo_abono, 'asesores', asesores, 'mio', mio,
       'dias_sin_abono', dias_sin_abono, 'dias_abierto', dias_abierto, 'fecha_limite', fecha_limite, 'dias_para_vencer', dias_para_vencer) order by dias_sin_abono desc), '[]'))
  from f);
end $$;
grant execute on function apartados_por_cobrar(int, text) to authenticated;
