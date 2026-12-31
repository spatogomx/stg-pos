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

select 'MIGRACIÓN 73 LISTA: conciliación y por revisar' as resultado;
