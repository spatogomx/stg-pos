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

select 'MIGRACIÓN 74 LISTA: vender más y resumen diario' as resultado;
