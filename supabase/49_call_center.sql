-- STG POS · Migración 49 (24-dic-2026): call center
-- 1) Cola de llamadas: "Siguiente cliente", guion por cartera, contador de meta.
-- 2) Resultados reales: llamadas → citas → asistió → compró y cuánto, por agente, cartera, sucursal y día.
-- 3) Reporte diario automático guardado en la plataforma (lo ve administración en su tablero).
set search_path = public;

-- ───────── 1. Cola de llamadas ─────────
alter table crm_oportunidades add column if not exists tomado_por uuid references usuarios;
alter table crm_oportunidades add column if not exists tomado_hasta timestamptz;
insert into config (clave, valor) values ('crm_meta_llamadas', '100'::jsonb) on conflict (clave) do nothing;

create table if not exists crm_guiones (
  clave text primary key,
  nombre text not null,
  texto text not null,
  orden int not null
);
alter table crm_guiones enable row level security;
revoke all on crm_guiones from anon, authenticated;
grant select, update on crm_guiones to authenticated;
drop policy if exists "guiones leer" on crm_guiones;
create policy "guiones leer" on crm_guiones for select to authenticated using (puede_crm());
drop policy if exists "guiones editar" on crm_guiones;
create policy "guiones editar" on crm_guiones for update to authenticated using (es_jefe_crm()) with check (es_jefe_crm());

insert into crm_guiones (clave, nombre, texto, orden) values
('reciente', 'Post venta (clientela reciente)', E'Hola {nombre}, te habla [tu nombre] de Spa To Go. Te llamo para saber cómo te fue con tu compra en {sucursal}.\n\nHaz las 4 preguntas: ¿recibiste todo?, ¿tienes tus indicaciones de uso?, ¿te explicaron bien cómo usarlos?, ¿has tenido alguna molestia?\n\nCierre: "Nos encantaría verte para tu facial y ver cómo va tu piel. ¿Qué día de esta semana te queda mejor?"', 1),
('activacion', 'Activación (1 a 6 meses)', E'Hola {nombre}, te habla [tu nombre] de Spa To Go {sucursal}. ¿Cómo te han funcionado tus productos?\n\nEscucha y pregunta qué le gustó y qué se le está acabando.\n\nCierre: "Te queremos invitar a un facial para revisar tu piel y recomendarte lo que sigue en tu rutina. ¿Qué día te acomoda?"', 2),
('reactivacion', 'Reactivación (más de 6 meses)', E'Hola {nombre}, te habla [tu nombre] de Spa To Go. Hace tiempo que no nos visitas en {sucursal} y te queremos consentir.\n\nBeneficio: [beneficio vigente].\n\nCierre: "¿Te agendo tu facial para que lo aproveches? ¿Qué día te queda mejor?"', 3),
('cita', 'Confirmación de cita', E'Hola {nombre}, te llamo de Spa To Go para confirmar tu facial del {fecha} a las {hora} en {sucursal_cita}. ¿Te esperamos?\n\nRecuérdale llegar 10 minutos antes y, si puede, sin maquillaje.', 4),
('reagendar', 'No asistió / por reagendar', E'Hola {nombre}, te habla [tu nombre] de Spa To Go. Vimos que no pudiste llegar a tu facial, no te preocupes.\n\nCierre: "¿Buscamos otra fecha? Tengo espacio [día y hora]."', 5),
('asistio', 'Después del facial', E'Hola {nombre}, te habla [tu nombre] de Spa To Go. ¿Cómo te sentiste en tu facial en {sucursal_cita}?\n\nPregunta qué le recomendó la facialista y si quiere que le apartemos sus productos.', 6)
on conflict (clave) do nothing;

-- crm_lista puede traer un seguimiento por su id (la cola lo usa para abrir la ficha)
do $$ declare d text; n text; begin
  d := pg_get_functiondef('crm_lista(jsonb)'::regprocedure);
  if position('p->>''id''' in d) = 0 then
    n := replace(d, 'where o.cerrada is null', 'where o.cerrada is null and (p->>''id'' is null or o.id = (p->>''id'')::bigint)');
    if n = d then raise exception 'No se pudo ajustar crm_lista'; end if;
    execute n;
  end if;
end $$;

-- Siguiente cliente de la cola: lo más urgente primero y nadie más lo toma por 15 minutos
create or replace function crm_siguiente(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_yo uuid := mi_usuario(); v_emb text := nullif(p->>'embudo',''); v_ubic int := nullif(p->>'ubic','')::int;
  v_excl bigint[] := array(select x::bigint from jsonb_array_elements_text(coalesce(p->'excluir', '[]'::jsonb)) x);
  v_ahora time := (now() at time zone 'America/Mexico_City')::time; v_id bigint;
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  update crm_oportunidades set tomado_por = null, tomado_hasta = null where tomado_por = v_yo;
  select o.id into v_id
    from crm_oportunidades o
    left join citas ct on ct.id = o.cita_id
    left join lateral (select v.ubicacion_id from ventas v where v.cliente_id = o.cliente_id and v.estatus not in ('cancelada','devuelta') and v.total > 0
                       order by v.fecha desc limit 1) ul on true
   where o.cerrada is null and o.siguiente <= hoy_mx()
     and (o.asignado_a is null or o.asignado_a = v_yo)
     and (o.tomado_hasta is null or o.tomado_hasta < now())
     and (v_emb is null or o.embudo = v_emb)
     and (v_ubic is null or coalesce(ct.ubicacion_id, ul.ubicacion_id) = v_ubic)
     and not (o.id = any(v_excl))
     and (o.siguiente_hora is null or o.siguiente < hoy_mx() or o.siguiente_hora <= v_ahora + interval '15 minutes')
   order by case when o.etapa = 'cita' and dia_mx(ct.inicio) <= hoy_mx() + 1 then 0 when o.etapa = 'cita' then 1
                 when o.etapa = 'reagendar' then 2 when o.etapa = 'asistio' then 3 else 4 end,
            case o.embudo when 'reciente' then 0 when 'activacion' then 1 else 2 end,
            (o.asignado_a is not null) desc, o.siguiente, o.siguiente_hora nulls last, o.id
   limit 1
   for update of o skip locked;
  if v_id is null then return null; end if;
  update crm_oportunidades set tomado_por = v_yo, tomado_hasta = now() + interval '15 minutes' where id = v_id;
  return jsonb_build_object('id', v_id);
end $$;

create or replace function crm_soltar() returns void language sql security definer set search_path = public as $$
  update crm_oportunidades set tomado_por = null, tomado_hasta = null where tomado_por = mi_usuario();
$$;

-- Mi día: contador de la meta y lo que me falta
create or replace function crm_mi_dia() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_yo uuid := mi_usuario();
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  return (
    with a as (select * from crm_actividades where usuario_id = v_yo and dia_mx(fecha) = hoy_mx() and canal <> 'nota')
    select jsonb_build_object(
      'meta', coalesce((select (valor::text)::int from config where clave = 'crm_meta_llamadas'), 100),
      'llamadas', (select count(*) from a where canal = 'llamada'),
      'contestaron', (select count(*) from a where canal = 'llamada' and resultado in ('contesto','confirmo','no_interesa','cancelo','no_contactar','agendada','reagendo')),
      'agendadas', (select count(*) from a where resultado = 'agendada'),
      'whatsapps', (select count(*) from a where canal = 'whatsapp'),
      'pendientes', (select count(*) from crm_oportunidades o where o.cerrada is null and o.siguiente <= hoy_mx() and (o.asignado_a is null or o.asignado_a = v_yo))));
end $$;
grant execute on function crm_siguiente(jsonb), crm_soltar(), crm_mi_dia() to authenticated;

-- ───────── 2. Resultados reales ─────────
create or replace function crm_resultados(p_desde date, p_hasta date) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_jefe_crm() then raise exception 'Los resultados del call center los ven la gerente de call center y administración'; end if;
  return (
    with act as (
      select a.*, o.embudo,
             extract(epoch from a.fecha - lag(a.fecha) over (partition by a.usuario_id, a.canal order by a.fecha)) as seg
        from crm_actividades a join crm_oportunidades o on o.id = a.oportunidad_id
       where dia_mx(a.fecha) between p_desde and p_hasta and a.canal <> 'nota'),
    -- Citas con fecha en el periodo que salieron del CRM
    ct as (
      select c.id, c.ubicacion_id, c.estatus::text as estatus, c.creado_por, dia_mx(c.inicio) as dia, o.embudo,
             case when o.cierre = 'ganado' and o.cita_id = c.id then v.total end as venta
        from citas c join crm_oportunidades o on o.id = c.oportunidad_id
        left join ventas v on v.id = o.venta_ganada_id and v.estatus not in ('cancelada','devuelta')
       where dia_mx(c.inicio) between p_desde and p_hasta),
    -- Compraron durante el seguimiento, sin facial
    sc as (
      select o.asignado_a, o.embudo, v.ubicacion_id, dia_mx(o.cerrada) as dia, v.total
        from crm_oportunidades o join ventas v on v.id = o.venta_ganada_id and v.estatus not in ('cancelada','devuelta')
       where o.cierre = 'compro_sin_cita' and dia_mx(o.cerrada) between p_desde and p_hasta),
    ll as (
      select usuario_id, embudo,
             count(*) filter (where canal = 'llamada') as llamadas,
             count(*) filter (where canal = 'llamada' and resultado in ('contesto','confirmo','no_interesa','cancelo','no_contactar','agendada','reagendo')) as contestaron,
             count(*) filter (where resultado = 'agendada') as agendadas,
             count(*) filter (where canal = 'whatsapp') as whatsapps,
             count(*) filter (where canal = 'llamada' and seg < 20) as seguidas
        from act group by 1, 2)
    select jsonb_build_object(
      'totales', (select jsonb_build_object(
          'llamadas', coalesce(sum(llamadas),0), 'contestaron', coalesce(sum(contestaron),0), 'agendadas', coalesce(sum(agendadas),0),
          'whatsapps', coalesce(sum(whatsapps),0), 'seguidas', coalesce(sum(seguidas),0),
          'citas', (select count(*) from ct where estatus <> 'cancelada'),
          'asistieron', (select count(*) from ct where estatus = 'asistio'),
          'no_asistieron', (select count(*) from ct where estatus = 'no_asistio'),
          'sin_marcar', (select count(*) from ct where estatus in ('agendada','confirmada') and dia < hoy_mx()),
          'compraron', (select count(venta) from ct), 'monto', (select coalesce(sum(venta),0) from ct),
          'sin_cita', (select count(*) from sc), 'monto_sin_cita', (select coalesce(sum(total),0) from sc)) from ll),
      'agentes', (select coalesce(jsonb_agg(x order by x.monto + x.monto_sin_cita desc, x.llamadas desc), '[]') from (
          select u.nombre,
                 coalesce(sum(ll.llamadas),0) as llamadas, coalesce(sum(ll.contestaron),0) as contestaron, coalesce(sum(ll.agendadas),0) as agendadas,
                 coalesce(sum(ll.whatsapps),0) as whatsapps, coalesce(sum(ll.seguidas),0) as seguidas,
                 (select count(*) from ct where ct.creado_por = u.id and estatus <> 'cancelada') as citas,
                 (select count(*) from ct where ct.creado_por = u.id and estatus = 'asistio') as asistieron,
                 (select count(venta) from ct where ct.creado_por = u.id) as compraron,
                 (select coalesce(sum(venta),0) from ct where ct.creado_por = u.id) as monto,
                 (select count(*) from sc where sc.asignado_a = u.id) as sin_cita,
                 (select coalesce(sum(total),0) from sc where sc.asignado_a = u.id) as monto_sin_cita
            from usuarios u left join ll on ll.usuario_id = u.id
           where ll.usuario_id is not null or exists (select 1 from ct where ct.creado_por = u.id) or exists (select 1 from sc where sc.asignado_a = u.id)
           group by u.id, u.nombre) x),
      'carteras', (select coalesce(jsonb_agg(x), '[]') from (
          select e.embudo,
                 (select coalesce(sum(llamadas),0) from ll where ll.embudo = e.embudo) as llamadas,
                 (select coalesce(sum(agendadas),0) from ll where ll.embudo = e.embudo) as agendadas,
                 (select count(*) from ct where ct.embudo = e.embudo and estatus <> 'cancelada') as citas,
                 (select count(*) from ct where ct.embudo = e.embudo and estatus = 'asistio') as asistieron,
                 (select count(venta) from ct where ct.embudo = e.embudo) as compraron,
                 (select coalesce(sum(venta),0) from ct where ct.embudo = e.embudo) as monto,
                 (select count(*) from sc where sc.embudo = e.embudo) as sin_cita,
                 (select coalesce(sum(total),0) from sc where sc.embudo = e.embudo) as monto_sin_cita
            from (values ('reciente'), ('activacion'), ('reactivacion')) e(embudo)) x),
      'sucursales', (select coalesce(jsonb_agg(x order by x.citas desc), '[]') from (
          select ub.nombre, count(*) filter (where ct.estatus <> 'cancelada') as citas, count(*) filter (where ct.estatus = 'asistio') as asistieron,
                 count(*) filter (where ct.estatus = 'no_asistio') as no_asistieron,
                 count(*) filter (where ct.estatus in ('agendada','confirmada') and ct.dia < hoy_mx()) as sin_marcar,
                 count(ct.venta) as compraron, coalesce(sum(ct.venta),0) as monto
            from ct join ubicaciones ub on ub.id = ct.ubicacion_id group by ub.nombre) x),
      'dias', (select coalesce(jsonb_agg(x order by x.dia), '[]') from (
          select d::date as dia,
                 (select count(*) from act where canal = 'llamada' and dia_mx(act.fecha) = d::date) as llamadas,
                 (select count(*) from act where resultado = 'agendada' and dia_mx(act.fecha) = d::date) as agendadas,
                 (select count(*) from ct where ct.dia = d::date and estatus = 'asistio') as asistieron,
                 (select count(venta) from ct where ct.dia = d::date) + (select count(*) from sc where sc.dia = d::date) as compraron,
                 (select coalesce(sum(venta),0) from ct where ct.dia = d::date) + (select coalesce(sum(total),0) from sc where sc.dia = d::date) as monto
            from generate_series(p_desde, least(p_hasta, hoy_mx()), interval '1 day') d) x)));
end $$;
grant execute on function crm_resultados(date, date) to authenticated;

-- ───────── 3. Reporte diario ─────────
create table if not exists crm_reportes (
  dia date primary key,
  datos jsonb not null,
  generado timestamptz not null default now()
);
alter table crm_reportes enable row level security;
revoke all on crm_reportes from anon, authenticated;

create or replace function crm_armar_reporte(p_dia date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_meta int := coalesce((select (valor::text)::int from config where clave = 'crm_meta_llamadas'), 100); r jsonb; ag jsonb; al jsonb := '[]'::jsonb; fila record;
begin
  with act as (
    select a.*, extract(epoch from a.fecha - lag(a.fecha) over (partition by a.usuario_id, a.canal order by a.fecha)) as seg
      from crm_actividades a where dia_mx(a.fecha) = p_dia and a.canal <> 'nota'),
  ct as (
    select c.*, case when o.cierre = 'ganado' and o.cita_id = c.id then v.total end as venta
      from citas c join crm_oportunidades o on o.id = c.oportunidad_id
      left join ventas v on v.id = o.venta_ganada_id and v.estatus not in ('cancelada','devuelta')
     where dia_mx(c.inicio) = p_dia)
  select jsonb_build_object(
      'llamadas', (select count(*) from act where canal = 'llamada'),
      'contestaron', (select count(*) from act where canal = 'llamada' and resultado in ('contesto','confirmo','no_interesa','cancelo','no_contactar','agendada','reagendo')),
      'agendadas', (select count(*) from act where resultado = 'agendada'),
      'whatsapps', (select count(*) from act where canal = 'whatsapp'),
      'seguidas', (select count(*) from act where canal = 'llamada' and seg < 20),
      'citas', (select count(*) from ct where estatus <> 'cancelada'),
      'asistieron', (select count(*) from ct where estatus = 'asistio'),
      'no_asistieron', (select count(*) from ct where estatus = 'no_asistio'),
      'sin_marcar', (select count(*) from ct where estatus in ('agendada','confirmada')),
      'compraron', (select count(venta) from ct), 'monto', (select coalesce(sum(venta),0) from ct),
      'sin_cita', (select count(*) from crm_oportunidades where cierre = 'compro_sin_cita' and dia_mx(cerrada) = p_dia),
      'monto_sin_cita', (select coalesce(sum(v.total),0) from crm_oportunidades o join ventas v on v.id = o.venta_ganada_id and v.estatus not in ('cancelada','devuelta')
                          where o.cierre = 'compro_sin_cita' and dia_mx(o.cerrada) = p_dia),
      'quejas_nuevas', (select count(*) from crm_quejas where dia_mx(creada) = p_dia),
      'quejas_abiertas', (select count(*) from crm_quejas where estatus <> 'resuelta' and dia_mx(creada) <= p_dia),
      'vencidos', (select count(*) from crm_oportunidades where cerrada is null and siguiente < p_dia),
      'citas_manana', (select count(*) from citas where dia_mx(inicio) = p_dia + 1 and estatus in ('agendada','confirmada') and oportunidad_id is not null),
      'confirmadas_manana', (select count(*) from citas where dia_mx(inicio) = p_dia + 1 and estatus = 'confirmada' and oportunidad_id is not null),
      'meta', v_meta)
    into r;

  select coalesce(jsonb_agg(x order by x.llamadas desc), '[]') into ag from (
    select u.nombre, u.crm_rol as rol,
           count(*) filter (where a.canal = 'llamada') as llamadas,
           count(*) filter (where a.canal = 'llamada' and a.resultado in ('contesto','confirmo','no_interesa','cancelo','no_contactar','agendada','reagendo')) as contestaron,
           count(*) filter (where a.resultado = 'agendada') as agendadas,
           count(*) filter (where a.canal = 'whatsapp') as whatsapps,
           count(*) filter (where a.canal = 'llamada' and a.seg < 20) as seguidas,
           to_char(min(a.fecha) at time zone 'America/Mexico_City', 'HH24:MI') as primera,
           to_char(max(a.fecha) at time zone 'America/Mexico_City', 'HH24:MI') as ultima
      from (select a.*, extract(epoch from a.fecha - lag(a.fecha) over (partition by a.usuario_id, a.canal order by a.fecha)) as seg
              from crm_actividades a where dia_mx(a.fecha) = p_dia and a.canal <> 'nota') a
      join usuarios u on u.id = a.usuario_id group by u.nombre, u.crm_rol) x;

  -- Alertas para administración
  for fila in select * from jsonb_to_recordset(ag) as t(nombre text, rol text, llamadas int, seguidas int) loop
    if fila.rol = 'agente' and fila.llamadas < v_meta * 0.7 then al := al || to_jsonb(fila.nombre || ': ' || fila.llamadas || ' llamadas de ' || v_meta); end if;
    if fila.seguidas >= 5 then al := al || to_jsonb(fila.nombre || ': ' || fila.seguidas || ' llamadas registradas a menos de 20 segundos de la anterior'); end if;
  end loop;
  if (r->>'sin_marcar')::int > 0 then al := al || to_jsonb((r->>'sin_marcar') || ' faciales del día sin marcar si asistieron'); end if;
  if (r->>'vencidos')::int > 0 then al := al || to_jsonb((r->>'vencidos') || ' seguimientos atrasados de días anteriores'); end if;
  if (r->>'quejas_abiertas')::int > 0 then al := al || to_jsonb((r->>'quejas_abiertas') || ' quejas sin resolver'); end if;
  if jsonb_array_length(ag) = 0 and extract(isodow from p_dia) < 7 then al := al || to_jsonb('Nadie registró actividad en el CRM este día'::text); end if;

  return jsonb_build_object('dia', p_dia, 'resumen', r, 'agentes', ag, 'alertas', al);
end $$;
revoke all on function crm_armar_reporte(date) from public, anon, authenticated;

create or replace function crm_generar_reporte(p_dia date) returns void language sql security definer set search_path = public as $$
  insert into crm_reportes (dia, datos, generado) values (p_dia, crm_armar_reporte(p_dia), now())
  on conflict (dia) do update set datos = excluded.datos, generado = now();
$$;
revoke all on function crm_generar_reporte(date) from public, anon, authenticated;

-- Para la pantalla: días pasados se guardan (y se generan si faltan); hoy se ve en vivo
create or replace function crm_reporte(p_dia date) returns jsonb language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not es_jefe_crm() then raise exception 'El reporte diario lo ven la gerente de call center y administración'; end if;
  if p_dia >= hoy_mx() then return crm_armar_reporte(hoy_mx()) || jsonb_build_object('en_vivo', true); end if;
  select * into r from crm_reportes where dia = p_dia;
  if not found then perform crm_generar_reporte(p_dia); select * into r from crm_reportes where dia = p_dia; end if;
  return r.datos || jsonb_build_object('generado', r.generado);
end $$;
grant execute on function crm_reporte(date) to authenticated;

-- Se genera solo cada noche a las 23:50 (hora de CDMX). Si pg_cron no está disponible, se genera al abrirlo.
do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'crm_reporte_diario';
  perform cron.schedule('crm_reporte_diario', '50 5 * * *', $c$select public.crm_generar_reporte(((now() at time zone 'America/Mexico_City') - interval '1 hour')::date)$c$);
exception when others then raise notice 'Reporte diario: sin programación automática (%). Se generará al abrirlo.', sqlerrm;
end $$;

select 'listo' as migracion_49,
       exists (select 1 from pg_extension where extname = 'pg_cron') as reporte_automatico;
