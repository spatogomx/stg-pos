-- 66: Tablero de Operaciones (30-dic-2026, definido con Tom para Joseph)
-- Venta de la empresa contra venta mínima y metas 1-3, semáforo de sucursales, pods (quién le rinde a quién),
-- asesores (ranking, candidatos a strike, asistencia) y seguimiento. Lo ven administración y operaciones. Sin costos.
set search_path = public;

-- ───────── Pods: un gerente, sus sucursales y sus asesores ─────────
create table if not exists pods (
  id serial primary key,
  nombre text not null,
  gerente_id uuid references usuarios,
  activo boolean not null default true,
  creado timestamptz default now()
);
alter table pods enable row level security;
drop policy if exists "pods ver" on pods;
create policy "pods ver" on pods for select to authenticated using (true);
grant select on pods to authenticated;
alter table ubicaciones add column if not exists pod_id int references pods on delete set null;
alter table usuarios add column if not exists pod_id int references pods on delete set null;

create or replace function ve_operaciones() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(mi_rol() in ('admin', 'operaciones'), false) $$;

create or replace function guardar_pod(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_id int := nullif(p->>'id', '')::int;
begin
  if not ve_operaciones() then raise exception 'Solo administración u operaciones arman los pods'; end if;
  if coalesce(trim(p->>'nombre'), '') = '' then raise exception 'Ponle nombre al pod'; end if;
  if v_id is null then
    insert into pods (nombre, gerente_id) values (trim(p->>'nombre'), nullif(p->>'gerente_id', '')::uuid) returning id into v_id;
  else
    update pods set nombre = trim(p->>'nombre'), gerente_id = nullif(p->>'gerente_id', '')::uuid where id = v_id;
    if not found then raise exception 'Pod no encontrado'; end if;
  end if;
  -- Sucursales y asesores: los que vienen en la lista quedan en este pod; los que ya no vienen, sin pod
  update ubicaciones set pod_id = null where pod_id = v_id and id not in (select jsonb_array_elements_text(coalesce(p->'sucursales', '[]'))::int);
  update ubicaciones set pod_id = v_id where id in (select jsonb_array_elements_text(coalesce(p->'sucursales', '[]'))::int);
  update usuarios set pod_id = null where pod_id = v_id and id not in (select jsonb_array_elements_text(coalesce(p->'asesores', '[]'))::uuid);
  update usuarios set pod_id = v_id where id in (select jsonb_array_elements_text(coalesce(p->'asesores', '[]'))::uuid);
  if nullif(p->>'gerente_id', '') is not null then update usuarios set pod_id = v_id where id = (p->>'gerente_id')::uuid; end if;
  return v_id;
end $$;

create or replace function borrar_pod(p_id int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not ve_operaciones() then raise exception 'Solo administración u operaciones arman los pods'; end if;
  update ubicaciones set pod_id = null where pod_id = p_id;
  update usuarios set pod_id = null where pod_id = p_id;
  delete from pods where id = p_id;
end $$;

-- ───────── Referencias de venta de la empresa (solo administración las cambia) ─────────
insert into config (clave, valor) values
  ('metas_empresa_semana', '{"minima": 750000, "meta1": 1000000, "meta2": 1350000, "meta3": null}'::jsonb),
  ('hora_entrada_limite', '"11:10"'::jsonb)
on conflict (clave) do nothing;

create or replace function fijar_metas_empresa(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración cambia las metas de la empresa'; end if;
  update config set valor = jsonb_build_object(
    'minima', nullif(p->>'minima', '')::numeric, 'meta1', nullif(p->>'meta1', '')::numeric,
    'meta2', nullif(p->>'meta2', '')::numeric, 'meta3', nullif(p->>'meta3', '')::numeric)
  where clave = 'metas_empresa_semana';
end $$;

-- ───────── El tablero ─────────
create or replace function tablero_operaciones(p_semana date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_lun date := date_trunc('week', coalesce(p_semana, hoy_mx()))::date;
  v_hoy date := hoy_mx();
  v_corte date; v_dow int; v_share numeric; v_metas jsonb; v_metas_nivel jsonb; v_limite time;
begin
  if not ve_operaciones() then raise exception 'Solo administración y operaciones ven este tablero'; end if;
  v_corte := least(v_hoy, v_lun + 6);
  v_dow := (v_corte - v_lun) + 1;                         -- días de la semana ya transcurridos (1 = lunes)
  select valor into v_metas from config where clave = 'metas_empresa_semana';
  select valor into v_metas_nivel from config where clave = 'meta_semanal_nivel';
  v_limite := coalesce((select valor #>> '{}' from config where clave = 'hora_entrada_limite'), '11:10')::time;

  -- Qué parte de la semana se vende normalmente hasta este día (últimas 8 semanas completas):
  -- así la proyección respeta que el fin de semana pesa más que el lunes.
  select avg(x.parte) into v_share from (
    select sum(p.monto) filter (where dia_mx(p.fecha) - w.lun < v_dow) / nullif(sum(p.monto), 0) as parte
    from (select (v_lun - 7 * k) as lun from generate_series(1, 8) k) w
    join pagos p on p.fecha >= (w.lun::timestamp at time zone 'America/Mexico_City')
                and p.fecha <  ((w.lun + 7)::timestamp at time zone 'America/Mexico_City')
    group by w.lun) x where x.parte is not null;
  v_share := coalesce(v_share, v_dow / 7.0);

  return (
  with dias as (select (v_lun + i) as dia, i from generate_series(0, 6) i),
  pag as (
    select dia_mx(p.fecha) as dia, p.ubicacion_id, sum(p.monto) as monto
    from pagos p
    where (p.fecha >= (v_lun::timestamp at time zone 'America/Mexico_City') and p.fecha < ((v_lun + 7)::timestamp at time zone 'America/Mexico_City'))
       or (p.fecha >= ((v_lun - 7)::timestamp at time zone 'America/Mexico_City') and p.fecha < (v_lun::timestamp at time zone 'America/Mexico_City'))
       or (p.fecha >= ((v_lun - 364)::timestamp at time zone 'America/Mexico_City') and p.fecha < ((v_lun - 357)::timestamp at time zone 'America/Mexico_City'))
    group by 1, 2),
  ven as (
    select v.ubicacion_id, count(*) filter (where v.tipo = 'venta') as tickets,
           sum(v.total) filter (where v.tipo = 'venta') as venta_tickets,
           count(*) filter (where v.tipo = 'apartado') as apartados
    from ventas v
    where v.estatus not in ('cancelada', 'devuelta') and dia_mx(v.fecha) between v_lun and v_corte
    group by 1),
  suc as (
    select u.id, u.nombre, u.tipo::text as tipo, u.pod_id,
           coalesce((select sum(monto) from pag where pag.ubicacion_id = u.id and pag.dia between v_lun and v_corte), 0) as venta,
           coalesce((select sum(monto) from pag where pag.ubicacion_id = u.id and pag.dia between v_lun - 7 and v_corte - 7), 0) as venta_ant,
           (select sum(meta_dia(u.id, v_lun + d)) from generate_series(0, v_corte - v_lun) d) as minimo_a_hoy,
           (select sum(meta_dia(u.id, v_lun + d)) from generate_series(0, 6) d) as minimo_semana,
           coalesce(ven.tickets, 0) as tickets, ven.venta_tickets, coalesce(ven.apartados, 0) as apartados
    from ubicaciones u left join ven on ven.ubicacion_id = u.id
    where u.activa and u.tipo <> 'bodega'),
  -- Asesores: venta (con su %), demos registradas, días checados
  base as (select * from metricas_base(v_lun, v_corte, null)),
  piso as (select * from crm_piso_base(v_lun, v_corte, null)),
  jor as (select * from crm_jornadas where dia between v_lun and v_corte and inicio is not null),
  ase as (
    select u.id, u.nombre, coalesce(nullif(u.nivel, ''), 'N1') as nivel, u.pod_id,
           coalesce((select sum(b.venta) from base b where b.usuario_id = u.id), 0) as venta,
           coalesce((select sum(b.tickets) from base b where b.usuario_id = u.id), 0) as tickets,
           (select count(distinct pi.ref) from piso pi where pi.usuario_id = u.id) as demos,
           (select count(distinct pi.ref) filter (where pi.compro) from piso pi where pi.usuario_id = u.id) as con_venta,
           (select count(*) from jor j where j.usuario_id = u.id) as dias,
           (select count(*) from jor j where j.usuario_id = u.id
              and not exists (select 1 from piso pi where pi.usuario_id = u.id and dia_mx(pi.fecha) = j.dia)) as dias_sin_registro,
           (select count(*) from jor j where j.usuario_id = u.id and (j.inicio at time zone 'America/Mexico_City')::time > v_limite) as retardos,
           (select round(sum(greatest(extract(epoch from (j.fin - j.inicio)) / 3600 - j.comida_min / 60.0, 0))::numeric, 1)
              from jor j where j.usuario_id = u.id and j.fin is not null) as horas,
           (select ub.nombre from jor j join ubicaciones ub on ub.id = j.ubicacion_id where j.usuario_id = u.id
              group by ub.nombre order by count(*) desc limit 1) as sucursal,
           coalesce((select m.meta from metas_semanales m where m.usuario_id = u.id and m.semana = v_lun),
                    (v_metas_nivel ->> coalesce(nullif(u.nivel, ''), 'N1'))::numeric) as meta
    from usuarios u
    where u.activo and u.rol in ('asesor', 'gerente')
      and (exists (select 1 from jor j where j.usuario_id = u.id) or exists (select 1 from base b where b.usuario_id = u.id)
           or exists (select 1 from piso pi where pi.usuario_id = u.id))),
  pend as (
    select usuario_id, count(*) as n from crm_piso_base(v_hoy - 30, v_hoy, null)
    where telefono is not null and seguimiento <= v_hoy and hecho is null group by 1),
  apa as (
    select v.ubicacion_id, count(*) as n, sum(v.total - v.pagado) as saldo,
           count(*) filter (where v.fecha_limite < v_hoy) as vencidos,
           count(*) filter (where coalesce((select max(pg.fecha) from pagos pg where pg.venta_id = v.id), v.fecha) < now() - interval '30 days') as sin_abono_30
    from ventas v where v.tipo = 'apartado' and v.estatus = 'abierta' and v.total > v.pagado group by 1)
  select jsonb_build_object(
    'semana', v_lun, 'corte', v_corte, 'hoy', v_hoy, 'dias_transcurridos', v_dow, 'parte_normal', round(v_share, 3),
    'metas', v_metas, 'es_admin', es_admin(),
    'empresa', jsonb_build_object(
      'venta', (select coalesce(sum(monto), 0) from pag where dia between v_lun and v_corte),
      'venta_ant', (select coalesce(sum(monto), 0) from pag where dia between v_lun - 7 and v_corte - 7),
      'venta_ant_total', (select coalesce(sum(monto), 0) from pag where dia between v_lun - 7 and v_lun - 1),
      'venta_anio', (select coalesce(sum(monto), 0) from pag where dia between v_lun - 364 and v_corte - 364),
      'venta_anio_total', (select coalesce(sum(monto), 0) from pag where dia between v_lun - 364 and v_lun - 358),
      'proyeccion', round((select coalesce(sum(monto), 0) from pag where dia between v_lun and v_corte) / nullif(v_share, 0), 0),
      'dias', (select jsonb_agg(jsonb_build_object('dia', d.dia,
                 'venta', case when d.dia <= v_corte then (select coalesce(sum(monto), 0) from pag where pag.dia = d.dia) end,
                 'venta_ant', (select coalesce(sum(monto), 0) from pag where pag.dia = d.dia - 7),
                 'venta_anio', (select coalesce(sum(monto), 0) from pag where pag.dia = d.dia - 364)) order by d.dia) from dias d)),
    'sucursales', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre, 'tipo', s.tipo,
                     'pod', (select nombre from pods where pods.id = s.pod_id),
                     'venta', s.venta, 'venta_ant', s.venta_ant, 'minimo_a_hoy', round(s.minimo_a_hoy, 0), 'minimo_semana', round(s.minimo_semana, 0),
                     'avance', case when s.minimo_a_hoy > 0 then round(s.venta * 100 / s.minimo_a_hoy, 0) end,
                     'tickets', s.tickets, 'ticket_promedio', case when s.tickets > 0 then round(s.venta_tickets / s.tickets, 0) end,
                     'apartados', s.apartados,
                     'apartados_saldo', (select saldo from apa where apa.ubicacion_id = s.id),
                     'apartados_vencidos', (select vencidos from apa where apa.ubicacion_id = s.id),
                     'apartados_30', (select sin_abono_30 from apa where apa.ubicacion_id = s.id))
                   order by case when s.minimo_a_hoy > 0 then s.venta / s.minimo_a_hoy end nulls last, s.venta), '[]')
                   from suc s where s.venta > 0 or s.venta_ant > 0 or s.minimo_semana > 0),
    'pods', (select coalesce(jsonb_agg(jsonb_build_object('id', pd.id, 'nombre', pd.nombre, 'gerente_id', pd.gerente_id,
               'gerente', (select nombre from usuarios where id = pd.gerente_id),
               'sucursales', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.nombre), '[]') from ubicaciones u where u.pod_id = pd.id),
               'asesores', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.nombre), '[]') from usuarios u where u.pod_id = pd.id and u.activo),
               'venta', (select coalesce(sum(venta), 0) from suc where suc.pod_id = pd.id),
               'minimo_a_hoy', (select round(sum(minimo_a_hoy), 0) from suc where suc.pod_id = pd.id),
               'sin_registro', (select count(*) from ase where ase.pod_id = pd.id and ase.dias_sin_registro >= 2),
               'en_riesgo', (select count(*) from ase where ase.pod_id = pd.id and ase.meta > 0 and ase.venta < ase.meta * v_share))
             order by pd.nombre), '[]') from pods pd where pd.activo),
    'asesores', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombre, 'nivel', a.nivel, 'sucursal', a.sucursal,
                   'pod', (select nombre from pods where pods.id = a.pod_id),
                   'venta', round(a.venta, 0), 'meta', a.meta, 'esperado', round(a.meta * v_share, 0),
                   'demos', a.demos, 'con_venta', a.con_venta,
                   'conversion', case when a.demos > 0 then round(a.con_venta * 100.0 / a.demos, 0) end,
                   'ticket', case when a.tickets > 0 then round(a.venta / a.tickets, 0) end,
                   'dias', a.dias, 'dias_sin_registro', a.dias_sin_registro, 'retardos', a.retardos, 'horas', a.horas,
                   'pendientes', coalesce((select n from pend where pend.usuario_id = a.id), 0),
                   'riesgo_venta', a.meta > 0 and a.venta < a.meta * v_share,
                   'riesgo_registro', a.dias_sin_registro >= 2)
                 order by a.venta desc, a.demos desc), '[]') from ase a),
    'cierres', (select coalesce(jsonb_agg(jsonb_build_object('sucursal', u.nombre, 'fecha', t.fecha, 'cerrado', t.cerrado,
                  'cerro', (select nombre from usuarios where id = t.cerrado_por),
                  'diferencia', round(coalesce(t.efectivo_contado, 0) - coalesce(t.efectivo_sistema, 0), 2),
                  'automatico', t.cierre_automatico,
                  'faltantes', (select count(*) from conteos_inventario c where c.turno_id = t.id and c.momento = 'cierre' and c.diferencia < 0))
                order by t.cerrado desc), '[]')
                from turnos t join ubicaciones u on u.id = t.ubicacion_id
                where t.cerrado is not null and dia_mx(t.abierto) between v_lun and v_corte
                  and (t.cierre_automatico or abs(coalesce(t.efectivo_contado, 0) - coalesce(t.efectivo_sistema, 0)) >= 1
                       or exists (select 1 from conteos_inventario c where c.turno_id = t.id and c.momento = 'cierre' and c.diferencia < 0))),
    -- Todo lo que el equipo escribe, en un solo lugar: notas de apertura/cierre, de conteo, de demos y reportes de jornada
    'notas', (select coalesce(jsonb_agg(n order by n.fecha desc), '[]') from (
        select t.cerrado as fecha, 'Cierre / apertura' as tipo, u.nombre as sucursal,
               (select nombre from usuarios where id = coalesce(t.cerrado_por, t.abierto_por)) as quien, t.notas as texto
          from turnos t join ubicaciones u on u.id = t.ubicacion_id
          where coalesce(trim(t.notas), '') <> '' and dia_mx(t.abierto) between v_lun and v_corte
        union all
        select c.creado, 'Conteo: ' || p.nombre || ' (sistema ' || c.sistema || ', contado ' || c.contado || ')', u.nombre,
               (select nombre from usuarios where id = c.usuario_id), c.comentario
          from conteos_inventario c join ubicaciones u on u.id = c.ubicacion_id join productos p on p.id = c.producto_id
          where coalesce(trim(c.comentario), '') <> '' and dia_mx(c.creado) between v_lun and v_corte
        union all
        select d.fecha, 'Demo' || coalesce(' · ' || d.nombre, ''), u.nombre, us.nombre, d.nota
          from crm_demos d join ubicaciones u on u.id = d.ubicacion_id join usuarios us on us.id = d.usuario_id
          where coalesce(trim(d.nota), '') <> '' and dia_mx(d.fecha) between v_lun and v_corte
        union all
        select j.inicio, 'Reporte de jornada', u.nombre, us.nombre, j.reporte
          from crm_jornadas j left join ubicaciones u on u.id = j.ubicacion_id join usuarios us on us.id = j.usuario_id
          where coalesce(trim(j.reporte), '') <> '' and j.dia between v_lun and v_corte
      ) n)
  ));
end $$;

revoke all on function tablero_operaciones(date) from public, anon;
grant execute on function tablero_operaciones(date), guardar_pod(jsonb), borrar_pod(int), fijar_metas_empresa(jsonb), ve_operaciones() to authenticated;

select 'TABLERO DE OPERACIONES: LISTO' as resultado;
