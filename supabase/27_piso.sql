-- 18-dic-2026: app de piso completa. La última línea revisa que se haya instalado completo.
set search_path = public;
alter table crm_demos add column if not exists productos text[] not null default '{}';
alter table crm_demos add column if not exists monto numeric(12,2);
alter table crm_demos add column if not exists cliente_nuevo boolean;
alter table crm_demos add column if not exists segundo_ticket boolean;
alter table crm_demos add column if not exists motivo_segundo text;
alter table crm_demos add column if not exists venta_id bigint references ventas on delete set null;
create index if not exists crm_demos_fecha on crm_demos (fecha);
create unique index if not exists crm_demos_venta on crm_demos (usuario_id, venta_id) where venta_id is not null;
create table if not exists crm_jornadas (
usuario_id uuid not null references usuarios,
dia date not null,
ubicacion_id int references ubicaciones,
descanso boolean not null default false,
turno text,
inicio timestamptz,
fin timestamptz,
comida_inicio timestamptz,
comida_min int not null default 0,
reporte text,
primary key (usuario_id, dia)
);
create index if not exists crm_jornadas_dia on crm_jornadas (dia);
alter table crm_jornadas enable row level security;
revoke all on crm_jornadas from anon, authenticated;
grant select on crm_jornadas to authenticated;
grant select on crm_jornadas to service_role;
drop policy if exists "crm leer" on crm_jornadas;
create policy "crm leer" on crm_jornadas for select to authenticated using (usuario_id = mi_usuario() or es_gerente());
insert into config (clave, valor) values
('piso_catalogo', '{"productos":["Sal & Manteca","Kit Limpieza Facial","Kit Antiedad","Otros","Facial"],
"motivos":["Precio","No tenía tiempo","No mostró interés","No generé la confianza","No insistí lo suficiente","Solo estaba viendo","Perfil de cliente"],
"motivos_segundo":["Se me olvidó","No vi oportunidad","Cliente ya no tenía tiempo","Cliente rechazó escuchar otra opción","Otro"]}'::jsonb),
('piso_metas_nivel', '{"islas":{"N1":{"demos":15,"mes":60000},"N2":{"demos":15,"mes":75000},"N3":{"demos":15,"mes":85000},"N4":{"demos":10,"mes":120000},"N5":{"demos":10,"mes":160000}},
"tiendas":{"N1":{"demos":15,"mes":75000},"N2":{"demos":15,"mes":100000},"N3":{"demos":15,"mes":150000},"N4":{"demos":10,"mes":170000},"N5":{"demos":10,"mes":200000}}}'::jsonb)
on conflict (clave) do nothing;
update config set valor = '{"demos":15,"ventas":3,"nuevos":5}'::jsonb || valor where clave = 'metas_piso';
create or replace function crm_meta_piso(p_usuario uuid) returns jsonb language sql stable security definer set search_path = public as $$
select jsonb_build_object('tipo', t.tipo, 'nivel', t.nivel) || coalesce((select valor->t.tipo->t.nivel from config where clave = 'piso_metas_nivel'), '{"demos":15,"mes":60000}'::jsonb)
from (select case when esquema::text = 'tienda_semanal' then 'tiendas' else 'islas' end as tipo,
case when nivel in ('N1','N2','N3','N4','N5') then nivel when nivel = 'ESP' then 'N5' else 'N1' end as nivel from usuarios where id = p_usuario) t $$;
create or replace function crm_jornada(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); v_acc text := p->>'accion'; v_ubic int := nullif(p->>'ubicacion_id','')::int; j crm_jornadas;
begin
if v_yo is null then raise exception 'Sesión no válida'; end if;
if v_acc in ('trabajar','plaza') and not exists (select 1 from ubicaciones where id = v_ubic and activa and tipo <> 'bodega') then raise exception 'Elige la sucursal'; end if;
select * into j from crm_jornadas where usuario_id = v_yo and dia = hoy_mx() for update;
if v_acc = 'trabajar' then
insert into crm_jornadas (usuario_id, dia, ubicacion_id, turno, inicio)
values (v_yo, hoy_mx(), v_ubic, case when extract(hour from now() at time zone 'America/Mexico_City') < 13 then 'Apertura' else 'Cierre' end, now())
on conflict (usuario_id, dia) do update set ubicacion_id = excluded.ubicacion_id, descanso = false, fin = null,
inicio = coalesce(crm_jornadas.inicio, excluded.inicio), turno = coalesce(crm_jornadas.turno, excluded.turno);
elsif v_acc = 'descanso' then
if exists (select 1 from crm_piso_base(hoy_mx(), hoy_mx(), v_yo)) then raise exception 'Ya tienes demos registradas hoy'; end if;
insert into crm_jornadas (usuario_id, dia, descanso) values (v_yo, hoy_mx(), true)
on conflict (usuario_id, dia) do update set descanso = true, ubicacion_id = null, inicio = null, fin = null, turno = null, comida_inicio = null, comida_min = 0, reporte = null;
else
if j.inicio is null then raise exception 'Primero marca que hoy trabajas'; end if;
if j.fin is not null then raise exception 'Ya terminaste tu jornada de hoy'; end if;
if v_acc = 'plaza' then update crm_jornadas set ubicacion_id = v_ubic where usuario_id = v_yo and dia = j.dia;
elsif v_acc = 'comer' then update crm_jornadas set comida_inicio = coalesce(comida_inicio, now()) where usuario_id = v_yo and dia = j.dia;
elsif v_acc in ('volver','terminar') then
update crm_jornadas set comida_min = comida_min + coalesce(round(extract(epoch from now() - comida_inicio) / 60)::int, 0), comida_inicio = null,
fin = case when v_acc = 'terminar' then now() end where usuario_id = v_yo and dia = j.dia;
elsif v_acc = 'reportar' then
if nullif(trim(p->>'nota'),'') is null then raise exception 'Escribe cuál es la sucursal correcta'; end if;
update crm_jornadas set reporte = left(trim(p->>'nota'), 200) where usuario_id = v_yo and dia = j.dia;
else raise exception 'Acción no válida'; end if;
end if;
end $$;
drop function if exists crm_piso_equipo(date, date, int);
drop function if exists crm_mi_piso();
drop function if exists crm_piso_base(date, date);
create or replace function crm_piso_base(p_desde date, p_hasta date, p_usuario uuid default null)
returns table (ref text, demo_id bigint, venta_id bigint, usuario_id uuid, ubicacion_id int, fecha timestamptz, compro boolean, productos text[], monto numeric, nuevo boolean,
motivo text, segundo boolean, motivo_segundo text, nota text, nombre text, telefono text, interes text, seguimiento date, hecho timestamptz, manual boolean)
language sql stable security definer set search_path = public as $$
select 'd' || d.id, d.id, null::bigint, d.usuario_id, d.ubicacion_id, d.fecha, d.compro, d.productos, case when d.compro then coalesce(d.monto, 0) else 0 end, d.cliente_nuevo,
d.motivo, d.segundo_ticket, d.motivo_segundo, d.nota, d.nombre, d.telefono, d.interes, d.seguimiento, d.seguimiento_hecho, true
from crm_demos d where d.venta_id is null and (p_usuario is null or d.usuario_id = p_usuario)
and d.fecha >= p_desde::timestamp at time zone 'America/Mexico_City' and d.fecha < (p_hasta + 1)::timestamp at time zone 'America/Mexico_City'
union all
select 'v' || v.id, d.id, v.id, va.usuario_id, v.ubicacion_id, v.fecha, true, coalesce(d.productos, '{}'), round(v.total * va.porcentaje / 100, 2),
case when v.cliente_id is not null then not exists (select 1 from ventas a where a.cliente_id = v.cliente_id and a.fecha < v.fecha and a.estatus not in ('cancelada','devuelta')) end,
null, d.segundo_ticket, d.motivo_segundo, d.nota, coalesce(d.nombre, v.cliente_nombre), d.telefono, d.interes, d.seguimiento, d.seguimiento_hecho, false
from ventas v join venta_asesores va on va.venta_id = v.id join ubicaciones u on u.id = v.ubicacion_id
left join crm_demos d on d.venta_id = v.id and d.usuario_id = va.usuario_id
where v.fecha >= p_desde::timestamp at time zone 'America/Mexico_City' and v.fecha < (p_hasta + 1)::timestamp at time zone 'America/Mexico_City'
and (p_usuario is null or va.usuario_id = p_usuario) and v.masterpos_id is null and v.total > 0
and v.estatus not in ('cancelada','devuelta') and dia_mx(v.fecha) >= u.caja_desde $$;
create or replace function crm_guardar_demo(p jsonb) returns bigint language plpgsql security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); v_id bigint; j crm_jornadas; v_cat jsonb; v_prod text[]; v_caja boolean;
v_compro boolean := (p->>'compro')::boolean; v_seg boolean := (p->>'segundo')::boolean; v_venta bigint := nullif(p->>'venta_id','')::bigint;
v_tel text := crm_tel10(p->>'telefono'); v_sig date := nullif(p->>'seguimiento','')::date; v_monto numeric := nullif(p->>'monto','')::numeric;
begin
if v_yo is null then raise exception 'Sesión no válida'; end if;
select * into j from crm_jornadas where usuario_id = v_yo and dia = hoy_mx();
if j.inicio is null then raise exception 'Primero marca que hoy trabajas'; end if;
if j.fin is not null then raise exception 'Ya terminaste tu jornada de hoy'; end if;
select valor into v_cat from config where clave = 'piso_catalogo';
select array_agg(x) into v_prod from jsonb_array_elements_text(coalesce(p->'productos', '[]'::jsonb)) x where v_cat->'productos' ? x;
if v_prod is null then raise exception 'Elige al menos un producto'; end if;
if v_compro is null then raise exception 'Indica si compró'; end if;
if nullif(trim(p->>'telefono'),'') is not null and v_tel is null then raise exception 'El teléfono debe tener 10 dígitos'; end if;
if v_sig is not null and v_tel is null then raise exception 'Para recordarte escribirle hace falta su teléfono'; end if;
if v_sig < hoy_mx() then raise exception 'La fecha para escribirle ya pasó'; end if;
if not v_compro then
if not coalesce(v_cat->'motivos' ? (p->>'motivo'), false) then raise exception 'Elige la razón'; end if;
else
select coalesce(caja_desde <= hoy_mx(), false) into v_caja from ubicaciones where id = j.ubicacion_id;
if v_caja then
if v_venta is null then raise exception 'Primero cobra la venta en la caja y luego elígela aquí'; end if;
if not exists (select 1 from crm_piso_base(hoy_mx() - 3, hoy_mx(), v_yo) b where b.venta_id = v_venta and b.demo_id is null) then raise exception 'Esa venta ya está completa o no es tuya'; end if;
else
v_venta := null;
if coalesce(v_monto, 0) <= 0 then raise exception 'Escribe el monto de la venta'; end if;
if v_monto > 500000 then raise exception 'Revisa el monto de la venta'; end if;
if (p->>'nuevo') is null then raise exception 'Indica si el cliente es nuevo o recurrente'; end if;
end if;
if v_seg is null then raise exception 'Indica si hubo segundo ticket'; end if;
if not v_seg and not coalesce(v_cat->'motivos_segundo' ? (p->>'motivo_segundo'), false) then raise exception 'Elige por qué no hubo segundo ticket'; end if;
end if;
perform pg_advisory_xact_lock(hashtext('demo' || v_yo));
if exists (select 1 from crm_demos where usuario_id = v_yo and fecha > now() - interval '3 seconds') then raise exception 'Ya quedó registrada hace un momento'; end if;
insert into crm_demos (usuario_id, ubicacion_id, compro, productos, motivo, monto, cliente_nuevo, segundo_ticket, motivo_segundo, venta_id, nota, nombre, telefono, seguimiento)
values (v_yo, j.ubicacion_id, v_compro, v_prod, case when not v_compro then p->>'motivo' end, case when v_compro and v_venta is null then v_monto end,
case when v_compro and v_venta is null then (p->>'nuevo')::boolean end, case when v_compro then v_seg end, case when v_compro and not v_seg then p->>'motivo_segundo' end,
case when v_compro then v_venta end, nullif(left(trim(p->>'nota'), 500), ''), nullif(left(trim(p->>'nombre'), 80), ''), v_tel, v_sig) returning id into v_id;
return v_id;
end $$;
create or replace function crm_racha(p_usuario uuid) returns int language plpgsql stable security definer set search_path = public as $$
declare v_dias date[]; v_desc date[]; d date := hoy_mx(); n int := 0;
begin
select array_agg(distinct dia_mx(fecha)) into v_dias from crm_piso_base(hoy_mx() - 180, hoy_mx(), p_usuario);
select array_agg(dia) into v_desc from crm_jornadas where usuario_id = p_usuario and descanso and dia > hoy_mx() - 181;
if v_dias is null then return 0; end if;
if not d = any(v_dias) then d := d - 1; end if;
while d > hoy_mx() - 181 loop
if d = any(v_dias) then n := n + 1; elsif not coalesce(d = any(v_desc), false) then exit; end if;
d := d - 1;
end loop;
return n;
end $$;
create or replace function crm_mi_piso() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); v_lun date := date_trunc('week', hoy_mx())::date;
begin
if v_yo is null then raise exception 'Sesión no válida'; end if;
return jsonb_build_object(
'jornada', (select to_jsonb(x) from (select j.*, u.nombre as sucursal from crm_jornadas j left join ubicaciones u on u.id = j.ubicacion_id where j.usuario_id = v_yo and j.dia = hoy_mx()) x),
'checador', (select a.ubicacion_id from asistencia a where a.usuario_id = v_yo and dia_mx(a.fecha) = hoy_mx() and a.evento = 'entrada' order by a.fecha desc limit 1),
'caja', (select coalesce(jsonb_agg(id), '[]') from ubicaciones where caja_desde <= hoy_mx()),
'catalogo', (select valor from config where clave = 'piso_catalogo'),
'misiones', (select valor from config where clave = 'metas_piso'),
'meta', crm_meta_piso(v_yo), 'racha', crm_racha(v_yo),
'hoy', (select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('sucursal', u.nombre) order by b.fecha desc), '[]') from crm_piso_base(hoy_mx(), hoy_mx(), v_yo) b join ubicaciones u on u.id = b.ubicacion_id),
'semana', (select jsonb_build_object('monto', coalesce(sum(monto), 0), 'nuevos', count(*) filter (where compro and nuevo)) from crm_piso_base(v_lun, hoy_mx(), v_yo)),
'por_completar', (select coalesce(jsonb_agg(x), '[]') from (select b.venta_id, v.codigo, b.fecha, b.monto, b.nombre from crm_piso_base(hoy_mx() - 3, hoy_mx(), v_yo) b join ventas v on v.id = b.venta_id where b.demo_id is null order by b.fecha desc) x),
'pendientes', (select coalesce(jsonb_agg(x), '[]') from (select d.id, d.fecha, d.nombre, d.telefono, coalesce(d.interes, array_to_string(d.productos, ', ')) as interes, d.motivo from crm_demos d
where d.usuario_id = v_yo and d.seguimiento <= hoy_mx() and d.seguimiento_hecho is null order by d.seguimiento limit 50) x));
end $$;
create or replace function crm_mi_progreso(p_desde date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); v_ini date := least(hoy_mx() - 62, (date_trunc('month', hoy_mx()) - interval '1 month')::date);
begin
if v_yo is null then raise exception 'Sesión no válida'; end if;
return (with b as (select * from crm_piso_base(v_ini, hoy_mx(), v_yo)) select jsonb_build_object(
'dias', (select coalesce(jsonb_agg(x order by x.dia), '[]') from (select dia_mx(fecha) as dia, count(*) as demos, count(*) filter (where compro) as ventas, sum(monto) as monto, count(*) filter (where compro and nuevo) as nuevos from b group by 1) x),
'objeciones', (select coalesce(jsonb_agg(x order by x.n desc, x.motivo), '[]') from (select motivo, count(*) as n from b where motivo is not null and dia_mx(fecha) >= p_desde group by 1) x),
'historial', (select coalesce(jsonb_agg(x), '[]') from (select b.*, u.nombre as sucursal from b join ubicaciones u on u.id = b.ubicacion_id where dia_mx(b.fecha) >= p_desde order by b.fecha desc limit 300) x),
'tramos', (select coalesce(jsonb_agg(jsonb_build_object('desde', t.desde, 'pct', t.porcentaje) order by t.desde), '[]') from comision_tramos t join usuarios u on u.id = v_yo
where t.esquema::text = case when u.esquema::text = 'hibrido_medio_iva' then 'islas_diario' else u.esquema::text end and t.nivel = case when u.esquema::text = 'especial_semanal' then 'ESP' else coalesce(u.nivel, 'N1') end),
'esquema', (select esquema::text from usuarios where id = v_yo)));
end $$;
create or replace function crm_piso_equipo(p_desde date, p_hasta date, p_ubic int default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
if not es_gerente() then raise exception 'Solo gerentes y administración ven al equipo'; end if;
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
if not es_gerente() then raise exception 'Solo gerentes y administración ven al equipo'; end if;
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
if not es_gerente() then raise exception 'Solo gerentes y administración ven al equipo'; end if;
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
do $$ declare f record; begin
for f in select p.oid::regprocedure as s, p.proname in ('crm_meta_piso','crm_piso_base','crm_racha') as interna from pg_proc p where p.pronamespace = 'public'::regnamespace
and p.proname in ('crm_meta_piso','crm_piso_base','crm_racha','crm_jornada','crm_guardar_demo','crm_mi_piso','crm_mi_progreso','crm_piso_equipo','crm_piso_hoy','crm_piso_demos') loop
execute format('revoke all on function %s from public, anon, authenticated', f.s);
if not f.interna then execute format('grant execute on function %s to authenticated', f.s); end if;
end loop;
end $$;
select case when (select md5(string_agg(proname||md5(regexp_replace(prosrc,'\s','','g')),'' order by proname collate "C")) from pg_proc where pronamespace='public'::regnamespace and proname in ('crm_meta_piso','crm_piso_base','crm_racha','crm_jornada','crm_guardar_demo','crm_mi_piso','crm_mi_progreso','crm_piso_equipo','crm_piso_hoy','crm_piso_demos')) = '793dc4ea39ca60a1b5630f5a87756df5'
and (select count(*) from config where clave in ('piso_catalogo','piso_metas_nivel')) = 2
and (select count(*) from information_schema.columns where table_schema='public' and table_name in ('crm_demos','crm_jornadas')) = 28
then '✅ PISO INSTALADO COMPLETO' else '⚠️ Algo no se copió completo: avísale a Claude' end as resultado;
