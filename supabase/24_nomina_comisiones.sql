-- 17-dic-2026: pestaña Comisiones (nómina semanal). La ven administración, RRHH y facturación.
-- Asesores solo ven sus ventas y las de su sucursal del día.
set search_path = public;

-- ───────── Permiso para ver comisiones ─────────
alter table usuarios add column if not exists ve_comisiones boolean not null default false;
update usuarios set ve_comisiones = true where rol = 'admin';
create or replace function puede_comisiones() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from usuarios where auth_id = auth.uid() and activo and (rol = 'admin' or ve_comisiones)) $$;
grant execute on function puede_comisiones() to authenticated;

create or replace function comisiones(p_desde date, p_hasta date)
returns table (usuario_id uuid, nombre text, nivel text, esquema esquema_comision, sucursal text, periodo date,
               venta_con_iva numeric, porcentaje numeric, base_comision numeric, comision numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not puede_comisiones() then raise exception 'Solo administración, RRHH y facturación ven las comisiones'; end if;
  return query select * from calcular_comisiones(p_desde, p_hasta);
end $$;

-- ───────── Escala diaria de islas de diciembre para N1 y N2 ─────────
delete from comision_tramos where esquema = 'islas_diario' and nivel in ('N1','N2');
insert into comision_tramos values
 ('islas_diario','N1',0,20),('islas_diario','N1',2500,21),('islas_diario','N1',3500,22),
 ('islas_diario','N2',0,20),('islas_diario','N2',3000,21),('islas_diario','N2',4000,22);

-- ───────── Ajustes manuales y cierre de semana ─────────
create table if not exists nomina_ajustes (
  id bigserial primary key,
  semana date not null,                       -- lunes de la semana
  usuario_id uuid not null references usuarios,
  concepto text not null,
  monto numeric(12,2) not null,               -- positivo = bono, negativo = descuento
  creado timestamptz not null default now(),
  creado_por uuid references usuarios
);
create index if not exists nomina_ajustes_semana on nomina_ajustes (semana);

create table if not exists nomina_cierres (
  semana date primary key,
  cerrada timestamptz not null default now(),
  cerrada_por uuid references usuarios,
  datos jsonb not null
);
alter table nomina_ajustes enable row level security;
alter table nomina_cierres enable row level security;
drop policy if exists "nomina ajustes ver" on nomina_ajustes;
create policy "nomina ajustes ver" on nomina_ajustes for select to authenticated using (puede_comisiones());
drop policy if exists "nomina cierres ver" on nomina_cierres;
create policy "nomina cierres ver" on nomina_cierres for select to authenticated using (puede_comisiones());
grant select on nomina_ajustes, nomina_cierres to authenticated;
grant all on nomina_ajustes, nomina_cierres to service_role;
grant usage on all sequences in schema public to authenticated, service_role;

-- Cálculo de la semana (lunes a domingo): comisión + apoyo a nuevos + ajustes
create or replace function calcular_nomina(p_lunes date)
returns jsonb language sql stable security definer set search_path = public as $$
  with c as (select * from calcular_comisiones(p_lunes, p_lunes + 6)),
  com as (
    select usuario_id, sum(venta_con_iva) as venta, sum(comision) as comision,
           jsonb_agg(jsonb_build_object('dia', periodo, 'sucursal', sucursal, 'venta', venta_con_iva, 'base', base_comision,
                     'porcentaje', porcentaje, 'comision', comision) order by periodo, sucursal) as detalle
    from c group by usuario_id),
  apo as (
    -- Semanas 1 a 8 desde el ingreso: $500 (N1-semana). De la 9 hasta cumplir 4 meses: $1,000 (N2-semana).
    select u.id as usuario_id, s.n as semana_ingreso,
           case when s.n <= 8 then 500 when p_lunes < u.fecha_ingreso + interval '4 months' then 1000 else 0 end as apoyo,
           case when s.n <= 8 then 'N1-' || s.n else 'N2-' || s.n end as etiqueta
    from usuarios u cross join lateral (select ((p_lunes + 6) - u.fecha_ingreso) / 7 + 1 as n) s
    where u.activo and u.fecha_ingreso is not null and u.fecha_ingreso <= p_lunes + 6),
  aju as (
    select usuario_id, sum(monto) as ajustes,
           jsonb_agg(jsonb_build_object('id', id, 'concepto', concepto, 'monto', monto) order by id) as lista
    from nomina_ajustes where semana = p_lunes group by usuario_id),
  ids as (select usuario_id from com union select usuario_id from apo where apoyo > 0 union select usuario_id from aju)
  select coalesce(jsonb_agg(x order by x.total desc, x.nombre), '[]') from (
    select u.id as usuario_id, u.nombre, coalesce(nullif(u.nivel,''),'N1') as nivel, u.esquema, u.fecha_ingreso,
           round(coalesce(com.venta,0),2) as venta, round(coalesce(com.comision,0),2) as comision,
           coalesce(apo.apoyo,0) as apoyo, case when coalesce(apo.apoyo,0) > 0 then apo.etiqueta end as etiqueta_apoyo,
           round(coalesce(aju.ajustes,0),2) as ajustes, coalesce(aju.lista,'[]') as lista_ajustes,
           round(coalesce(com.comision,0) + coalesce(apo.apoyo,0) + coalesce(aju.ajustes,0), 2) as total,
           coalesce(com.detalle,'[]') as detalle
    from ids join usuarios u on u.id = ids.usuario_id
    left join com on com.usuario_id = ids.usuario_id
    left join apo on apo.usuario_id = ids.usuario_id
    left join aju on aju.usuario_id = ids.usuario_id) x
$$;
revoke all on function calcular_nomina(date) from public, anon, authenticated;

create or replace function nomina_semana(p_lunes date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c record;
begin
  if not puede_comisiones() then raise exception 'Solo administración, RRHH y facturación ven las comisiones'; end if;
  if extract(isodow from p_lunes) <> 1 then raise exception 'La semana debe empezar en lunes'; end if;
  select n.*, u.nombre as quien into c from nomina_cierres n left join usuarios u on u.id = n.cerrada_por where n.semana = p_lunes;
  if c.semana is not null then
    return jsonb_build_object('cerrada', true, 'cerrada_el', c.cerrada, 'cerrada_por', c.quien, 'filas', c.datos);
  end if;
  return jsonb_build_object('cerrada', false, 'filas', calcular_nomina(p_lunes));
end $$;

create or replace function agregar_ajuste_nomina(p_lunes date, p_usuario uuid, p_concepto text, p_monto numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not puede_comisiones() then raise exception 'Sin permiso'; end if;
  if exists (select 1 from nomina_cierres where semana = p_lunes) then raise exception 'Esa semana ya está cerrada'; end if;
  if coalesce(trim(p_concepto),'') = '' or coalesce(p_monto,0) = 0 then raise exception 'Escribe el concepto y el monto'; end if;
  insert into nomina_ajustes (semana, usuario_id, concepto, monto, creado_por) values (p_lunes, p_usuario, trim(p_concepto), p_monto, mi_usuario());
  perform anotar('nomina_ajuste', null, p_lunes::text, jsonb_build_object('usuario', p_usuario, 'concepto', p_concepto, 'monto', p_monto));
end $$;

create or replace function borrar_ajuste_nomina(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if not puede_comisiones() then raise exception 'Sin permiso'; end if;
  select * into a from nomina_ajustes where id = p_id;
  if exists (select 1 from nomina_cierres where semana = a.semana) then raise exception 'Esa semana ya está cerrada'; end if;
  delete from nomina_ajustes where id = p_id;
  perform anotar('nomina_ajuste_borrado', null, a.semana::text, jsonb_build_object('usuario', a.usuario_id, 'concepto', a.concepto, 'monto', a.monto));
end $$;

-- Cerrar la semana guarda la foto de la nómina: ya no cambia aunque después se muevan ventas o escalas
create or replace function cerrar_nomina(p_lunes date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not puede_comisiones() then raise exception 'Sin permiso'; end if;
  if p_lunes + 6 >= (now() at time zone 'America/Mexico_City')::date then raise exception 'La semana todavía no termina'; end if;
  insert into nomina_cierres (semana, cerrada_por, datos) values (p_lunes, mi_usuario(), calcular_nomina(p_lunes));
  perform anotar('nomina_cerrada', null, p_lunes::text, '{}'::jsonb);
end $$;

create or replace function reabrir_nomina(p_lunes date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración puede reabrir una semana'; end if;
  delete from nomina_cierres where semana = p_lunes;
  perform anotar('nomina_reabierta', null, p_lunes::text, '{}'::jsonb);
end $$;
grant execute on function nomina_semana(date), agregar_ajuste_nomina(date, uuid, text, numeric), borrar_ajuste_nomina(bigint),
  cerrar_nomina(date), reabrir_nomina(date) to authenticated;

-- ───────── Ventas: el asesor ve las suyas (cualquier fecha) y las de su sucursal solo del día ─────────
create or replace function mis_sucursales_hoy() returns int[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x), '{}') from (
    select ubicacion_id x from asistencia where usuario_id = mi_usuario() and (fecha at time zone 'America/Mexico_City')::date = (now() at time zone 'America/Mexico_City')::date
    union select ubicacion_id from turnos where (abierto_por = mi_usuario() or cerrado_por = mi_usuario()) and fecha = (now() at time zone 'America/Mexico_City')::date
    union select v.ubicacion_id from ventas v join venta_asesores va on va.venta_id = v.id
      where va.usuario_id = mi_usuario() and (v.fecha at time zone 'America/Mexico_City')::date = (now() at time zone 'America/Mexico_City')::date) s
  where x is not null
$$;

create or replace function buscar_ventas(
  p_desde date, p_hasta date, p_ubicacion int default null, p_asesor uuid default null,
  p_tipo text default null, p_estatus text default null, p_texto text default null,
  p_limite int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; t text := nullif(trim(coalesce(p_texto,'')), ''); v_admin boolean := es_admin(); v_yo uuid := mi_usuario();
        v_hoy date := (now() at time zone 'America/Mexico_City')::date; v_suc int[] := mis_sucursales_hoy();
begin
  if v_yo is null then raise exception 'Sesión no válida'; end if;
  with f as (
    select v.* from ventas v
    left join clientes c on c.id = v.cliente_id
    where (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
      and (p_ubicacion is null or v.ubicacion_id = p_ubicacion)
      and (p_tipo is null or v.tipo::text = p_tipo)
      and (p_estatus is null or v.estatus::text = p_estatus)
      and (p_asesor is null or exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = p_asesor))
      -- Fuera de administración: mis ventas, o las de mi sucursal de hoy
      and (v_admin or exists (select 1 from venta_asesores va where va.venta_id = v.id and va.usuario_id = v_yo)
           or ((v.fecha at time zone 'America/Mexico_City')::date = v_hoy and v.ubicacion_id = any (v_suc)))
      and (t is null or v.codigo ilike '%' || t || '%' or v.cliente_nombre ilike '%' || t || '%'
           or c.nombre ilike '%' || t || '%' or c.telefono ilike '%' || t || '%' or v.comentarios ilike '%' || t || '%'
           or exists (select 1 from venta_items vi join productos p on p.id = vi.producto_id
                      where vi.venta_id = v.id and p.nombre ilike '%' || t || '%'))
  )
  select jsonb_build_object(
    'resumen', (select jsonb_build_object(
        'tickets', count(*),
        'ventas', count(*) filter (where tipo = 'venta' and estatus <> 'cancelada'),
        'apartados', count(*) filter (where tipo = 'apartado' and estatus <> 'cancelada'),
        'canceladas', count(*) filter (where estatus = 'cancelada'),
        'total', coalesce(sum(total) filter (where estatus <> 'cancelada'), 0),
        'pagado', coalesce(sum(pagado), 0),
        'por_cobrar', coalesce(sum(total - pagado) filter (where tipo = 'apartado' and estatus = 'abierta'), 0)) from f),
    'filas', (select coalesce(jsonb_agg(x order by x.fecha desc, x.id desc), '[]') from (
        select f.id, f.codigo, f.fecha, f.tipo, f.estatus, f.total, f.pagado,
               coalesce(c.nombre, f.cliente_nombre) as cliente_nombre, c.telefono, f.comentarios,
               jsonb_build_object('nombre', u.nombre) as ubicaciones,
               (select string_agg(us.nombre, ', ' order by va.porcentaje desc) from venta_asesores va join usuarios us on us.id = va.usuario_id where va.venta_id = f.id) as asesores,
               (f.masterpos_id is not null) as de_masterpos,
               exists (select 1 from venta_asesores va where va.venta_id = f.id and va.usuario_id = v_yo) as mia
        from f join ubicaciones u on u.id = f.ubicacion_id left join clientes c on c.id = f.cliente_id
        order by f.fecha desc, f.id desc limit p_limite offset p_offset) x)
  ) into r;
  return r;
end $$;
grant execute on function buscar_ventas(date, date, int, uuid, text, text, text, int, int) to authenticated;

-- Clientes: sin búsqueda, el asesor solo ve los suyos; a los demás los encuentra con su teléfono o nombre
create or replace function clientes_resumen(p_q text default null, p_orden text default 'ultima', p_limite int default 50, p_offset int default 0)
returns table (cliente_id int, nombre text, telefono text, email text, primera_compra timestamptz, ultima_compra timestamptz,
               compras bigint, total_comprado numeric, saldo_apartados numeric, asesores text, total_filas bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_q text := nullif(trim(coalesce(p_q, '')), ''); v_dig text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
        v_ger boolean := es_gerente(); v_yo uuid := mi_usuario();
        v_busca boolean := length(v_dig) >= 7 or length(coalesce(v_q,'')) >= 4;
begin
  if v_yo is null then raise exception 'Sesión no válida'; end if;
  return query
  with base as (
    select c.id, c.nombre, c.telefono, c.email,
           min(v.fecha) as primera, max(v.fecha) as ultima,
           count(v.id) filter (where v.estatus not in ('cancelada','devuelta')) as n,
           coalesce(sum(v.total) filter (where v.estatus not in ('cancelada','devuelta')), 0) as tot,
           coalesce(sum(v.total - v.pagado) filter (where v.tipo = 'apartado' and v.estatus = 'abierta'), 0) as saldo
    from clientes c join ventas v on v.cliente_id = c.id
    where (v_q is null or c.nombre ilike '%' || v_q || '%' or (length(v_dig) >= 4 and c.telefono like '%' || v_dig || '%'))
      and (v_ger or v_busca or exists (select 1 from ventas v3 join venta_asesores va on va.venta_id = v3.id
                                       where v3.cliente_id = c.id and va.usuario_id = v_yo))
    group by c.id
  )
  select b.id, b.nombre, b.telefono, b.email, b.primera, b.ultima, b.n, b.tot, b.saldo,
         case when v_ger then (select string_agg(distinct u.nombre, ', ') from ventas v2 join venta_asesores va on va.venta_id = v2.id
            join usuarios u on u.id = va.usuario_id where v2.cliente_id = b.id) end,
         count(*) over ()
  from base b
  order by
    case when p_orden = 'antiguos' then b.primera end asc,
    case when p_orden = 'nuevos' then b.primera end desc,
    case when p_orden = 'mayor' then b.tot end desc,
    case when p_orden = 'nombre' then b.nombre end asc,
    b.ultima desc
  limit least(p_limite, 200) offset p_offset;
end $$;
