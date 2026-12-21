-- 21-dic-2026: el checador abre y cierra la jornada de Piso; Piso del equipo solo para administración; apartados para cobrar
set search_path = public;

-- ───────── El checador manda la jornada de Piso ─────────
create or replace function asistencia_a_jornada() returns trigger language plpgsql security definer set search_path = public as $$
declare v_dia date := (new.fecha at time zone 'America/Mexico_City')::date;
begin
  if new.evento = 'entrada' then
    insert into crm_jornadas (usuario_id, dia, ubicacion_id, turno, inicio)
    values (new.usuario_id, v_dia, new.ubicacion_id,
            case when extract(hour from new.fecha at time zone 'America/Mexico_City') < 13 then 'Apertura' else 'Cierre' end, new.fecha)
    on conflict (usuario_id, dia) do update set ubicacion_id = excluded.ubicacion_id, descanso = false, fin = null,
      inicio = coalesce(crm_jornadas.inicio, excluded.inicio), turno = coalesce(crm_jornadas.turno, excluded.turno);
  elsif new.evento = 'inicio_descanso' then
    update crm_jornadas set comida_inicio = coalesce(comida_inicio, new.fecha) where usuario_id = new.usuario_id and dia = v_dia;
  elsif new.evento in ('fin_descanso', 'salida') then
    update crm_jornadas set comida_min = comida_min + coalesce(round(extract(epoch from new.fecha - comida_inicio) / 60)::int, 0), comida_inicio = null,
      fin = case when new.evento = 'salida' then new.fecha else fin end
    where usuario_id = new.usuario_id and dia = v_dia;
  end if;
  return new;
exception when others then return new;  -- el checador nunca debe fallar por Piso
end $$;
drop trigger if exists asistencia_a_jornada on asistencia;
create trigger asistencia_a_jornada after insert on asistencia for each row execute function asistencia_a_jornada();

-- Entradas de hoy que ya se marcaron en el checador
insert into crm_jornadas (usuario_id, dia, ubicacion_id, turno, inicio)
select distinct on (a.usuario_id) a.usuario_id, hoy_mx(), a.ubicacion_id,
       case when extract(hour from a.fecha at time zone 'America/Mexico_City') < 13 then 'Apertura' else 'Cierre' end, a.fecha
from asistencia a where a.evento = 'entrada' and (a.fecha at time zone 'America/Mexico_City')::date = hoy_mx()
order by a.usuario_id, a.fecha
on conflict (usuario_id, dia) do nothing;

-- ───────── Piso del equipo: solo administración ─────────
create or replace function crm_piso_equipo(p_desde date, p_hasta date, p_ubic int default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
if not es_admin() then raise exception 'Solo administración ve el piso del equipo'; end if;
return (with b as materialized (
select x.*, x.manual and x.fecha - lag(x.fecha) over (partition by x.usuario_id, x.manual order by x.fecha) < interval '1 minute' as seguida
from crm_piso_base(p_desde, p_hasta) x where p_ubic is null or x.ubicacion_id = p_ubic),
j as materialized (select * from crm_jornadas where dia between p_desde and p_hasta and inicio is not null and (p_ubic is null or ubicacion_id = p_ubic)),
su as (select ubicacion_id, usuario_id, count(*) as demos, count(*) filter (where compro) as ventas, sum(monto) as monto from b group by 1, 2)
select jsonb_build_object(
'kpis', (select jsonb_build_object('monto', coalesce(sum(monto), 0), 'ventas', count(distinct ref) filter (where compro), 'demos', count(distinct ref), 'nuevos', count(distinct ref) filter (where compro and nuevo),
'segundo_si', count(distinct ref) filter (where segundo), 'segundo_no', count(distinct ref) filter (where segundo = false),
'personas', (select count(*) from (select usuario_id from b union select usuario_id from j) z), 'checkins', (select count(*) from j),
'sucursales', (select count(*) from (select ubicacion_id from b union select ubicacion_id from j) z)) from b),
'dias', (select coalesce(jsonb_agg(x order by x.dia), '[]') from (select dia_mx(fecha) as dia, count(distinct ref) as demos, count(distinct ref) filter (where compro) as ventas, sum(monto) as monto from b group by 1) x),
'sucursales', (select coalesce(jsonb_agg(x order by x.monto desc, x.demos desc), '[]') from (
select ub.id, ub.nombre, (select count(*) from j where j.ubicacion_id = ub.id) as checkins, count(distinct b.ref) as demos, count(distinct b.ref) filter (where b.compro) as ventas, coalesce(sum(b.monto), 0) as monto,
(select coalesce(jsonb_agg(t), '[]') from (select u.nombre, su.demos, su.ventas, su.monto from su join usuarios u on u.id = su.usuario_id where su.ubicacion_id = ub.id order by su.monto desc, su.demos desc limit 3) t) as top
from ubicaciones ub left join b on b.ubicacion_id = ub.id where ub.id in (select ubicacion_id from b union select ubicacion_id from j) group by ub.id, ub.nombre) x),
'asesores', (select coalesce(jsonb_agg(x order by x.monto desc, x.demos desc, x.nombre), '[]') from (
select u.id, u.nombre, u.nivel, (select count(*) from j where j.usuario_id = u.id) as dias, count(b.ref) as demos, count(*) filter (where b.compro) as ventas, coalesce(sum(b.monto), 0) as monto,
count(*) filter (where b.compro and b.nuevo) as nuevos, count(*) filter (where b.segundo) as segundo_si, count(*) filter (where b.segundo = false) as segundo_no,
count(*) filter (where b.telefono is not null) as telefonos, count(*) filter (where b.seguida) as seguidas, count(*) filter (where b.seguimiento <= hoy_mx() and b.hecho is null) as vencidos,
mode() within group (order by b.motivo) as motivo,
(select coalesce(jsonb_agg(t), '[]') from (select ub.nombre, su.demos, su.ventas, su.monto from su join ubicaciones ub on ub.id = su.ubicacion_id where su.usuario_id = u.id order by su.monto desc, su.demos desc) t) as sucursales
from usuarios u left join b on b.usuario_id = u.id where u.id in (select usuario_id from b union select usuario_id from j) group by u.id, u.nombre, u.nivel) x),
'productos', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (select p as nombre, count(distinct b.ref) as n, count(distinct b.ref) filter (where b.compro) as ventas from b, unnest(b.productos) p group by 1) x),
'motivos', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (select motivo, count(*) as n from b where motivo is not null group by 1) x),
'motivos_segundo', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (select motivo_segundo as motivo, count(*) as n from b where motivo_segundo is not null group by 1) x)));
end $$;
create or replace function crm_piso_hoy() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
if not es_admin() then raise exception 'Solo administración ve el piso del equipo'; end if;
return jsonb_build_object('misiones', (select valor from config where clave = 'metas_piso'), 'personas', (
with b as materialized (select * from crm_piso_base(date_trunc('week', hoy_mx())::date, hoy_mx()))
select coalesce(jsonb_agg(x order by x.sucursal nulls last, x.nombre), '[]') from (
select u.id, u.nombre, ub.nombre as sucursal, j.descanso, j.turno, j.inicio, j.fin, j.comida_inicio, j.comida_min, j.reporte, crm_meta_piso(u.id) as meta,
count(b.ref) filter (where dia_mx(b.fecha) = hoy_mx()) as demos, count(b.ref) filter (where b.compro and dia_mx(b.fecha) = hoy_mx()) as ventas,
count(b.ref) filter (where b.compro and b.nuevo) as nuevos, coalesce(sum(b.monto), 0) as semana
from usuarios u left join crm_jornadas j on j.usuario_id = u.id and j.dia = hoy_mx() left join ubicaciones ub on ub.id = j.ubicacion_id left join b on b.usuario_id = u.id
where u.activo and (j.usuario_id is not null or b.ref is not null)
group by u.id, u.nombre, ub.nombre, j.descanso, j.turno, j.inicio, j.fin, j.comida_inicio, j.comida_min, j.reporte) x));
end $$;
create or replace function crm_piso_demos(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_txt text := nullif(lower(trim(p->>'texto')), ''); v_lim int := least(coalesce((p->>'limite')::int, 100), 5000);
begin
if not es_admin() then raise exception 'Solo administración ve el piso del equipo'; end if;
return (with b as (
select x.ref, x.demo_id, x.fecha, x.compro, x.productos, x.monto, x.nuevo, x.motivo, x.segundo, x.motivo_segundo, x.nota, x.nombre, x.telefono, x.manual, u.nombre as asesor, ub.nombre as sucursal
from crm_piso_base((p->>'desde')::date, (p->>'hasta')::date, nullif(p->>'usuario','')::uuid) x join usuarios u on u.id = x.usuario_id join ubicaciones ub on ub.id = x.ubicacion_id
where (nullif(p->>'ubic','') is null or x.ubicacion_id = (p->>'ubic')::int)
and (nullif(p->>'producto','') is null or p->>'producto' = any(x.productos))
and (nullif(p->>'resultado','') is null or x.compro = (p->>'resultado' = 'venta'))
and (nullif(p->>'motivo','') is null or p->>'motivo' in (x.motivo, x.motivo_segundo))
and (v_txt is null or position(v_txt in lower(concat_ws(' ', u.nombre, ub.nombre, x.nombre, x.telefono, x.nota, x.motivo, x.motivo_segundo, array_to_string(x.productos, ' ')))) > 0))
select jsonb_build_object('total', (select count(*) from b), 'filas', (select coalesce(jsonb_agg(x), '[]') from (select * from b order by fecha desc limit v_lim) x)));
end $$;
drop policy if exists "crm leer" on crm_jornadas;
create policy "crm leer" on crm_jornadas for select to authenticated using (usuario_id = mi_usuario() or es_admin());

-- ───────── Apartados para cobrar ─────────
-- Sin búsqueda: los de la sucursal (el asesor, solo los suyos). Con teléfono, código o nombre: cualquiera, para poder cobrarlo.
create or replace function apartados_por_cobrar(p_ubic int default null, p_q text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); v_ase boolean := not es_gerente(); v_q text := nullif(trim(coalesce(p_q,'')), '');
        v_dig text := regexp_replace(coalesce(p_q,''), '\D', '', 'g'); v_hoy date := hoy_mx();
begin
  if v_yo is null then raise exception 'Sesión no válida'; end if;
  return (with a as (
    select v.id, v.codigo, v.fecha, v.total, v.pagado, v.total - v.pagado as saldo, v.ubicacion_id, u.nombre as sucursal,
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
    limit 400),
  f as (select a.*, v_hoy - (coalesce(a.ultimo_abono, a.fecha) at time zone 'America/Mexico_City')::date as dias_sin_abono,
               v_hoy - (a.fecha at time zone 'America/Mexico_City')::date as dias_abierto from a)
  select jsonb_build_object(
    'resumen', jsonb_build_object('numero', count(*), 'saldo', coalesce(sum(saldo),0),
       'atrasados', count(*) filter (where dias_sin_abono > 30), 'saldo_atrasado', coalesce(sum(saldo) filter (where dias_sin_abono > 30), 0),
       'casi', count(*) filter (where pagado / nullif(total,0) >= 0.7)),
    'filas', coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'fecha', fecha, 'total', total, 'pagado', pagado, 'saldo', saldo,
       'sucursal', sucursal, 'cliente', cliente, 'telefono', telefono, 'ultimo_abono', ultimo_abono, 'asesores', asesores, 'mio', mio,
       'dias_sin_abono', dias_sin_abono, 'dias_abierto', dias_abierto) order by dias_sin_abono desc), '[]'))
  from f);
end $$;
grant execute on function apartados_por_cobrar(int, text) to authenticated;
