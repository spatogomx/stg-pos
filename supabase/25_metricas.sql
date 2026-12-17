-- 17-dic-2026: pestaña Métricas de asesores (solo administración)
set search_path = public;

-- Meta semanal por nivel cuando el asesor no tiene meta capturada esa semana, y días laborales por semana
insert into config (clave, valor) values
  ('meta_semanal_nivel', '{"N1":17500,"N2":21000,"N3":30000,"N4":35000,"N5":40000,"ESP":40000}'::jsonb),
  ('dias_laborales_semana', '6'::jsonb)
on conflict (clave) do nothing;

create index if not exists venta_asesores_usuario on venta_asesores (usuario_id);

-- Base por asesor y día: su parte de cada venta (sin canceladas), piezas, tickets, descuento vs lista
create or replace function metricas_base(p_desde date, p_hasta date, p_ubic int)
returns table (usuario_id uuid, dia date, venta numeric, piezas numeric, tickets numeric, lista numeric,
               apartados numeric, canceladas numeric, clientes int[])
language sql stable security definer set search_path = public as $$
  select va.usuario_id, (v.fecha at time zone 'America/Mexico_City')::date,
         sum(v.total * va.porcentaje / 100) filter (where v.estatus not in ('cancelada','devuelta')),
         sum(coalesce(it.piezas,0) * va.porcentaje / 100) filter (where v.estatus not in ('cancelada','devuelta')),
         sum(va.porcentaje / 100) filter (where v.estatus not in ('cancelada','devuelta')),
         sum(coalesce(it.lista,0) * va.porcentaje / 100) filter (where v.estatus not in ('cancelada','devuelta')),
         sum(va.porcentaje / 100) filter (where v.tipo = 'apartado' and v.estatus not in ('cancelada','devuelta')),
         sum(va.porcentaje / 100) filter (where v.estatus in ('cancelada','devuelta')),
         array_agg(distinct v.cliente_id) filter (where v.cliente_id is not null and v.estatus not in ('cancelada','devuelta'))
  from ventas v
  join venta_asesores va on va.venta_id = v.id
  left join lateral (select sum(vi.cantidad) as piezas, sum(vi.cantidad * vi.precio_lista) as lista
                     from venta_items vi where vi.venta_id = v.id) it on true
  where (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
    and (p_ubic is null or v.ubicacion_id = p_ubic)
  group by 1, 2
$$;
revoke all on function metricas_base(date, date, int) from public, anon, authenticated;

create or replace function metricas_asesores(p_desde date, p_hasta date, p_desde_cmp date, p_hasta_cmp date, p_ubic int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_metas jsonb; v_dias numeric;
begin
  if not es_admin() then raise exception 'Solo administración ve las métricas de asesores'; end if;
  select valor into v_metas from config where clave = 'meta_semanal_nivel';
  select coalesce((select valor::text::numeric from config where clave = 'dias_laborales_semana'), 6) into v_dias;
  return (
    with b as (select * from metricas_base(p_desde, p_hasta, p_ubic)),
    cmp as (select usuario_id, sum(venta) as venta, sum(tickets) as tickets from metricas_base(p_desde_cmp, p_hasta_cmp, p_ubic) group by 1),
    -- Días trabajados: con entrada en el checador o con alguna venta
    trab as (
      select a.usuario_id, (a.fecha at time zone 'America/Mexico_City')::date as dia from asistencia a
      where a.evento = 'entrada' and (a.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
        and (p_ubic is null or a.ubicacion_id = p_ubic)
      union select usuario_id, dia from b),
    dias as (
      select t.usuario_id, t.dia, coalesce(b.venta, 0) as venta,
             coalesce((select m.meta from metas_semanales m where m.usuario_id = t.usuario_id and m.semana = date_trunc('week', t.dia)::date),
                      (v_metas ->> coalesce(nullif(u.nivel,''),'N1'))::numeric) / v_dias as meta_dia
      from trab t join usuarios u on u.id = t.usuario_id left join b on b.usuario_id = t.usuario_id and b.dia = t.dia),
    -- Clientes que ya habían comprado antes del periodo (recurrentes)
    cli as (
      select x.usuario_id, count(distinct x.c) as clientes,
             count(distinct x.c) filter (where exists (select 1 from ventas v0 where v0.cliente_id = x.c and v0.estatus not in ('cancelada','devuelta')
                    and (v0.fecha at time zone 'America/Mexico_City')::date < p_desde)) as recurrentes
      from (select usuario_id, unnest(clientes) as c from b) x group by 1),
    tot as (
      select b.usuario_id, sum(b.venta) as venta, sum(b.piezas) as piezas, sum(b.tickets) as tickets, sum(b.lista) as lista,
             sum(b.apartados) as apartados, sum(b.canceladas) as canceladas
      from b group by 1),
    res as (
      select u.id as usuario_id, u.nombre, u.usuario, coalesce(nullif(u.nivel,''),'N1') as nivel, u.activo,
             round(coalesce(tot.venta,0), 2) as venta,
             round(coalesce(cmp.venta,0), 2) as venta_cmp,
             case when coalesce(cmp.venta,0) > 0 then round((coalesce(tot.venta,0) / cmp.venta - 1) * 100, 1) end as variacion,
             round(coalesce(tot.piezas,0), 1) as piezas,
             round(coalesce(tot.tickets,0), 1) as tickets,
             case when coalesce(tot.tickets,0) > 0 then round(tot.venta / tot.tickets, 2) end as ticket_promedio,
             case when coalesce(cmp.tickets,0) > 0 then round(cmp.venta / cmp.tickets, 2) end as ticket_promedio_cmp,
             case when coalesce(tot.tickets,0) > 0 then round(tot.piezas / tot.tickets, 2) end as piezas_por_ticket,
             (select count(*) from dias d where d.usuario_id = u.id) as dias_trabajados,
             (select count(*) from dias d where d.usuario_id = u.id and d.meta_dia > 0 and d.venta >= d.meta_dia) as dias_meta,
             (select count(*) from dias d where d.usuario_id = u.id and d.venta <= 0) as dias_cero,
             case when (select count(*) from dias d where d.usuario_id = u.id) > 0
                  then round(coalesce(tot.venta,0) / (select count(*) from dias d where d.usuario_id = u.id), 2) end as promedio_diario,
             case when coalesce(tot.lista,0) > 0 then round((1 - tot.venta / tot.lista) * 100, 1) end as descuento_pct,
             round(coalesce(tot.apartados,0), 1) as apartados,
             round(coalesce(tot.canceladas,0), 1) as canceladas,
             coalesce(cli.clientes, 0) as clientes,
             case when coalesce(cli.clientes,0) > 0 then round(cli.recurrentes * 100.0 / cli.clientes, 0) end as recurrentes_pct,
             (select coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'venta', round(d.venta,2), 'meta', round(d.meta_dia,2)) order by d.dia), '[]')
                from dias d where d.usuario_id = u.id) as por_dia
      from usuarios u
      left join tot on tot.usuario_id = u.id
      left join cmp on cmp.usuario_id = u.id
      left join cli on cli.usuario_id = u.id
      where u.rol <> 'admin' and (tot.usuario_id is not null or cmp.usuario_id is not null
            or exists (select 1 from dias d where d.usuario_id = u.id)))
    select coalesce(jsonb_agg(res order by res.venta desc, res.nombre), '[]') from res);
end $$;
grant execute on function metricas_asesores(date, date, date, date, int) to authenticated;
