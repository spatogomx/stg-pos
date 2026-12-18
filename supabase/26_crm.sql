-- 18-dic-2026: CRM propio (reemplazo de GoNovaFlow): seguimiento post venta, activación de cartera, citas, quejas y demos de piso.
-- Se puede correr más de una vez. No cambia ventas, pagos ni inventario.
set search_path = public;

-- ───────── Permisos ─────────
-- crm_rol: 'agente' (Ivonne, post venta) o 'jefe' (Sandra: ve quejas y números de todos). Administración siempre entra.
alter table usuarios add column if not exists crm_rol text check (crm_rol in ('agente','jefe'));
create or replace function puede_crm() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from usuarios where auth_id = auth.uid() and activo and (rol = 'admin' or crm_rol is not null)) $$;
create or replace function es_jefe_crm() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from usuarios where auth_id = auth.uid() and activo and (rol = 'admin' or crm_rol = 'jefe')) $$;
create or replace function hoy_mx() returns date language sql stable as $$ select (now() at time zone 'America/Mexico_City')::date $$;
create or replace function dia_mx(t timestamptz) returns date language sql stable as $$ select (t at time zone 'America/Mexico_City')::date $$;

-- ───────── Tablas ─────────
alter table clientes add column if not exists no_contactar boolean not null default false;
alter table clientes add column if not exists no_contactar_motivo text;

create table if not exists crm_oportunidades (
  id bigserial primary key,
  cliente_id int not null references clientes on delete cascade,
  embudo text not null check (embudo in ('reciente','activacion','reactivacion')),
  etapa text not null default 'contacto1' check (etapa in ('contacto1','contacto2','contacto3','cita','asistio','reagendar')),
  asignado_a uuid references usuarios,
  siguiente date,                              -- cuándo toca el siguiente paso
  siguiente_hora time,                         -- si el cliente pidió que le marquen a cierta hora
  venta_origen_id bigint references ventas on delete set null,
  cita_id bigint references citas on delete set null,
  abierta timestamptz not null default now(),
  etapa_desde timestamptz not null default now(),
  cerrada timestamptz,
  cierre text check (cierre in ('ganado','compro_sin_cita','nueva_compra','no_interesa','no_localizado','telefono_invalido','no_contactar','cancelo','venta_cancelada')),
  venta_ganada_id bigint references ventas on delete set null,
  reactivar_desde date,                        -- antes de esta fecha no se vuelve a cargar
  actualizada timestamptz not null default now()
);
create unique index if not exists crm_una_abierta on crm_oportunidades (cliente_id) where cerrada is null;
create index if not exists crm_op_siguiente on crm_oportunidades (siguiente) where cerrada is null;
create index if not exists crm_op_cliente on crm_oportunidades (cliente_id);
create index if not exists crm_op_cita on crm_oportunidades (cita_id);

alter table citas add column if not exists oportunidad_id bigint references crm_oportunidades on delete set null;

create table if not exists crm_actividades (
  id bigserial primary key,
  oportunidad_id bigint not null references crm_oportunidades on delete cascade,
  cliente_id int not null references clientes on delete cascade,
  usuario_id uuid not null references usuarios,
  fecha timestamptz not null default now(),
  canal text not null check (canal in ('llamada','whatsapp','nota')),
  resultado text not null,
  plantilla text,
  nota text,
  control jsonb                                -- las 4 preguntas del Guion 1
);
create index if not exists crm_act_op on crm_actividades (oportunidad_id, fecha desc);
create index if not exists crm_act_fecha on crm_actividades (fecha);

create table if not exists crm_quejas (
  id bigserial primary key,
  cliente_id int not null references clientes on delete cascade,
  oportunidad_id bigint references crm_oportunidades on delete set null,
  venta_id bigint references ventas on delete set null,
  tipo text not null check (tipo in ('faltante','piel','trato','instrucciones','explicacion','otro')),
  detalle text,
  estatus text not null default 'abierta' check (estatus in ('abierta','escalada','resuelta')),
  solucion text,
  creada timestamptz not null default now(),
  creada_por uuid references usuarios,
  resuelta timestamptz,
  resuelta_por uuid references usuarios
);

create table if not exists crm_plantillas (
  clave text primary key,
  nombre text not null,
  texto text not null,
  orden int not null,
  activa boolean not null default true
);
insert into crm_plantillas (clave, nombre, texto, orden, activa) values
 ('instrucciones','Instrucciones de uso', E'Hola {nombre}, gracias por tu compra en Spa To Go {sucursal} 🌿\nAquí tienes las indicaciones de uso de tus productos para que las guardes:\n\n{instrucciones}\n\nSi tienes cualquier duda, respóndenos por aquí.', 1, true),
 ('no_localizado','No te pudimos localizar', 'Hola {nombre}, te buscamos de Spa To Go para saber cómo te fue con tu compra en {sucursal}. ¿Todo llegó completo y tienes tus indicaciones de uso?', 2, true),
 ('confirmacion','Confirmación 1 día antes', 'Hola {nombre} 👋, te escribimos de Spa To Go para confirmar tu facial del {fecha} a las {hora} en {sucursal_cita}. ¿Nos confirmas tu asistencia?', 3, true),
 ('recordatorio','Recordatorio mismo día', '¡Hola {nombre}! Te recordamos tu facial de hoy a las {hora} en Spa To Go {sucursal_cita}. Llega 10 minutos antes y, si puedes, sin maquillaje. Te esperamos ✨', 4, true),
 ('no_asistio','No asistió', 'Hola {nombre}, notamos que no pudiste llegar a tu facial en {sucursal_cita}. No pasa nada, ¿te ayudamos a buscar otra fecha?', 5, true),
 ('reactivacion','Reactivación', 'Hola {nombre} 🌿, en Spa To Go te extrañamos. Este mes tenemos [beneficio vigente] para tu próxima visita a {sucursal}. ¿Te agendamos tu facial?', 6, false)
on conflict (clave) do nothing;

create table if not exists crm_demos (
  id bigserial primary key,
  usuario_id uuid not null references usuarios,
  ubicacion_id int not null references ubicaciones,
  fecha timestamptz not null default now(),
  compro boolean not null,
  nombre text,
  telefono text,
  interes text,
  motivo text,
  nota text,
  seguimiento date,
  seguimiento_hecho timestamptz
);
create index if not exists crm_demos_usuario on crm_demos (usuario_id, fecha);

-- ───────── Seguridad: se lee con permiso de CRM; se escribe solo con las funciones de abajo ─────────
do $$ declare t text; begin
  foreach t in array array['crm_oportunidades','crm_actividades','crm_quejas','crm_plantillas','crm_demos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('drop policy if exists "crm leer" on %I', t);
  end loop;
end $$;
grant select on crm_plantillas, crm_demos to authenticated;
grant insert, update on crm_plantillas to authenticated;
create policy "crm leer" on crm_plantillas for select to authenticated using (puede_crm());
drop policy if exists "crm jefe" on crm_plantillas;
create policy "crm jefe" on crm_plantillas for update to authenticated using (es_jefe_crm()) with check (es_jefe_crm());
create policy "crm leer" on crm_demos for select to authenticated using (usuario_id = mi_usuario() or es_gerente());

-- ───────── Utilidades ─────────
create or replace function crm_tel10(t text) returns text language sql immutable as
$$ select case when length(regexp_replace(coalesce(t,''), '\D', '', 'g')) >= 10
               and right(regexp_replace(t, '\D', '', 'g'), 10) !~ '^(\d)\1{9}$'
               then right(regexp_replace(t, '\D', '', 'g'), 10) end $$;

create or replace function crm_cartera(p_ultima timestamptz) returns text language sql stable as
$$ select case when p_ultima is null or hoy_mx() - dia_mx(p_ultima) <= 30 then 'reciente'
               when hoy_mx() - dia_mx(p_ultima) <= 180 then 'activacion' else 'reactivacion' end $$;

-- Siguiente paso de una cita: llamada 3 días antes → WhatsApp 1 día antes → recordatorio el día → revisar asistencia
create or replace function crm_paso_cita(p_dia date, p_hecho text) returns date language sql stable as $$
  select case
    when p_hecho = 'recordatorio' or p_dia < hoy_mx() then p_dia + 1
    when p_hecho = 'whatsapp' then case when p_dia > hoy_mx() then p_dia else p_dia + 1 end
    when p_hecho = 'llamada' or p_dia - hoy_mx() < 3 then greatest(p_dia - 1, hoy_mx())
    else p_dia - 3 end $$;

-- ───────── Se llena solo: ventas y citas de la caja alimentan el CRM ─────────
-- Importante: si algo falla aquí, la venta o la cita se guarda igual (nunca detiene la caja).
create or replace function crm_al_vender() returns trigger language plpgsql security definer set search_path = public as $$
declare o record; c record;
begin
  begin
    if tg_op = 'UPDATE' then
      if new.estatus in ('cancelada','devuelta') and old.estatus not in ('cancelada','devuelta') then
        update crm_oportunidades set cerrada = now(), cierre = 'venta_cancelada', actualizada = now()
         where venta_origen_id = new.id and cerrada is null and etapa in ('contacto1','contacto2','contacto3');
      end if;
      return new;
    end if;
    if new.cliente_id is null or new.masterpos_id is not null or new.total <= 0 then return new; end if;
    select * into o from crm_oportunidades where cliente_id = new.cliente_id and cerrada is null;
    if found then
      select * into c from citas where id = o.cita_id;
      if c.id is not null and c.estatus <> 'cancelada' and c.estatus <> 'no_asistio'
         and (c.estatus = 'asistio' or dia_mx(c.inicio) = dia_mx(new.fecha)) then
        update crm_oportunidades set cerrada = now(), cierre = 'ganado', venta_ganada_id = new.id, actualizada = now() where id = o.id;
      elsif o.etapa = 'cita' then
        return new;                             -- tiene facial pendiente: ya está en seguimiento
      else
        update crm_oportunidades set cerrada = now(), actualizada = now(), venta_ganada_id = new.id,
               cierre = case when o.embudo = 'reciente' then 'nueva_compra' else 'compro_sin_cita' end where id = o.id;
      end if;
    end if;
    if exists (select 1 from clientes where id = new.cliente_id and no_contactar) then return new; end if;
    insert into crm_oportunidades (cliente_id, embudo, siguiente, venta_origen_id)
    values (new.cliente_id, 'reciente', dia_mx(new.fecha) + 1, new.id) on conflict do nothing;
  exception when others then raise warning 'CRM (venta %): %', new.id, sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists trg_crm_venta on ventas;
create trigger trg_crm_venta after insert or update of estatus on ventas for each row execute function crm_al_vender();

create or replace function crm_al_citar() returns trigger language plpgsql security definer set search_path = public as $$
declare v_op bigint; v_dia date := dia_mx(new.inicio); v_ult timestamptz;
begin
  begin
    if new.cliente_id is null then return new; end if;
    if tg_op = 'INSERT' then
      if new.oportunidad_id is not null or new.estatus in ('cancelada','asistio','no_asistio') then return new; end if;
      select id into v_op from crm_oportunidades where cliente_id = new.cliente_id and cerrada is null;
      if v_op is null then
        if exists (select 1 from clientes where id = new.cliente_id and no_contactar) then return new; end if;
        select max(fecha) into v_ult from ventas where cliente_id = new.cliente_id and estatus not in ('cancelada','devuelta');
        insert into crm_oportunidades (cliente_id, embudo) values (new.cliente_id, crm_cartera(v_ult)) returning id into v_op;
      end if;
      update crm_oportunidades set etapa = 'cita', cita_id = new.id, siguiente = crm_paso_cita(v_dia, null), siguiente_hora = null, actualizada = now() where id = v_op;
      update citas set oportunidad_id = v_op where id = new.id;
      return new;
    end if;
    if new.estatus is not distinct from old.estatus and new.inicio = old.inicio then return new; end if;
    update crm_oportunidades set actualizada = now(), etapa_desde = now(), siguiente_hora = null,
           etapa = case new.estatus when 'asistio' then 'asistio' when 'no_asistio' then 'reagendar' when 'cancelada' then 'reagendar' else 'cita' end,
           siguiente = case when new.estatus = 'asistio' then greatest(v_dia, hoy_mx()) + 1
                            when new.estatus in ('no_asistio','cancelada') then hoy_mx() + 1
                            when new.estatus = 'confirmada' then crm_paso_cita(v_dia, 'llamada')
                            else crm_paso_cita(v_dia, null) end
     where cita_id = new.id and cerrada is null;
  exception when others then raise warning 'CRM (cita %): %', new.id, sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists trg_crm_cita on citas;
create trigger trg_crm_cita after insert or update of estatus, inicio on citas for each row execute function crm_al_citar();

-- ───────── Carteras: cuántos clientes hay por recencia y nivel de compra ─────────
create or replace function crm_base(p_ubic int default null)
returns table (cliente_id int, cartera text, nivel int, ubicacion_id int, total numeric, ultima timestamptz)
language sql stable security definer set search_path = public as $$
  with v as (
    select v.cliente_id, sum(v.total) as total, max(v.fecha) as ultima, (array_agg(v.ubicacion_id order by v.fecha desc))[1] as ubic
    from ventas v where v.cliente_id is not null and v.estatus not in ('cancelada','devuelta') and v.total > 0 group by 1)
  select v.cliente_id, crm_cartera(v.ultima),
         case when v.total <= 2500 then 1 when v.total <= 5000 then 2 when v.total <= 10000 then 3 when v.total <= 20000 then 4 else 5 end,
         v.ubic, v.total, v.ultima
  from v where p_ubic is null or v.ubic = p_ubic $$;
revoke all on function crm_base(int) from public, anon, authenticated;

-- Quién se puede cargar hoy: teléfono válido, sin "no contactar", sin seguimiento abierto y sin descanso pendiente
create or replace function crm_disponibles(p_ubic int default null)
returns table (cliente_id int, cartera text, nivel int, total numeric, ultima timestamptz)
language sql stable security definer set search_path = public as $$
  select b.cliente_id, b.cartera, b.nivel, b.total, b.ultima
  from crm_base(p_ubic) b join clientes c on c.id = b.cliente_id
  where not c.no_contactar and crm_tel10(c.telefono) is not null
    and not exists (select 1 from crm_oportunidades o where o.cliente_id = b.cliente_id
                    and (o.cerrada is null or o.reactivar_desde > hoy_mx())) $$;
revoke all on function crm_disponibles(int) from public, anon, authenticated;

create or replace function crm_carteras(p_ubic int default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  return (with b as (select cartera, nivel, count(*) n from crm_base(p_ubic) group by 1,2),
               d as (select cartera, nivel, count(*) n from crm_disponibles(p_ubic) group by 1,2)
    select coalesce(jsonb_agg(jsonb_build_object('cartera', b.cartera, 'nivel', b.nivel, 'clientes', b.n, 'disponibles', coalesce(d.n,0))), '[]')
    from b left join d using (cartera, nivel));
end $$;

create or replace function crm_cargar(p_cartera text, p_nivel int, p_ubic int, p_cuantos int, p_asignar uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not es_jefe_crm() then raise exception 'Solo la gerente de call center o administración cargan clientes'; end if;
  if p_cuantos is null or p_cuantos < 1 or p_cuantos > 500 then raise exception 'Carga entre 1 y 500 clientes a la vez'; end if;
  if p_asignar is not null and not exists (select 1 from usuarios where id = p_asignar and activo and (crm_rol is not null or rol = 'admin')) then
    raise exception 'Esa persona no tiene acceso al CRM'; end if;
  insert into crm_oportunidades (cliente_id, embudo, asignado_a, siguiente)
  select d.cliente_id, d.cartera, p_asignar, hoy_mx() from crm_disponibles(p_ubic) d
  where d.cartera = p_cartera and (p_nivel is null or d.nivel = p_nivel)
  order by d.ultima desc, d.total desc limit p_cuantos
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────── Lista de trabajo ─────────
create or replace function crm_lista(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(trim(p->>'q'), ''); v_dig text := regexp_replace(coalesce(p->>'q',''), '\D', '', 'g');
  v_emb text := nullif(p->>'embudo',''); v_etapa text := nullif(p->>'etapa',''); v_ubic int := nullif(p->>'ubic','')::int;
  v_asig text := nullif(p->>'asignado',''); v_vence boolean := coalesce((p->>'vence')::boolean, false);
  v_lim int := least(coalesce((p->>'limite')::int, 50), 200); v_off int := coalesce((p->>'offset')::int, 0);
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  return (
    with f as (
      select o.*, c.nombre, c.telefono, ul.ubicacion_id as ul_ubic, ul.fecha as ul_fecha, ul.total as ul_total, ul.pagado as ul_pagado,
             ul.tipo::text as ul_tipo, ul.estatus::text as ul_estatus, ul.id as ul_id, ul.comentarios as ul_com,
             ct.inicio as cita_inicio, ct.estatus::text as cita_estatus, ct.ubicacion_id as cita_ubic
      from crm_oportunidades o join clientes c on c.id = o.cliente_id
      left join citas ct on ct.id = o.cita_id
      left join lateral (select v.* from ventas v where v.cliente_id = o.cliente_id and v.estatus not in ('cancelada','devuelta') and v.total > 0
                         order by v.fecha desc limit 1) ul on true
      where o.cerrada is null
        and (v_emb is null or o.embudo = v_emb) and (v_etapa is null or o.etapa = v_etapa)
        and (v_asig is null or (v_asig = 'nadie' and o.asignado_a is null) or o.asignado_a::text = v_asig)
        and (not v_vence or o.siguiente <= hoy_mx())
        and (v_q is null or c.nombre ilike '%' || v_q || '%'
             or (length(v_dig) >= 4 and regexp_replace(coalesce(c.telefono,''), '\D', '', 'g') like '%' || right(v_dig, 10) || '%'))),
    g as (select * from f where v_ubic is null or coalesce(cita_ubic, ul_ubic) = v_ubic)
    select jsonb_build_object(
      'total', (select count(*) from g),
      'etapas', (select coalesce(jsonb_object_agg(etapa, n), '{}') from (select etapa, count(*) n from g group by 1) x),
      'filas', (select coalesce(jsonb_agg(to_jsonb(x) - 'ord'), '[]') from (
        select row_number() over (order by (g.siguiente <= hoy_mx()) desc nulls last,
                   case g.etapa when 'cita' then 0 when 'reagendar' then 1 when 'asistio' then 2 else 3 end,
                   case g.embudo when 'reciente' then 0 when 'activacion' then 1 else 2 end,
                   g.siguiente, g.siguiente_hora nulls last, g.actualizada, g.id) as ord,
               g.id, g.cliente_id, g.nombre, crm_tel10(g.telefono) as telefono, g.embudo, g.etapa, g.siguiente, g.siguiente_hora, g.asignado_a,
               g.cita_id, g.cita_inicio, g.cita_estatus, uc.nombre as cita_sucursal,
               g.ul_id, g.ul_fecha, g.ul_total, g.ul_pagado, g.ul_tipo, g.ul_estatus, g.ul_com, uu.nombre as sucursal, us.nombre as asignado,
               (select string_agg(a.nombre, ', ') from venta_asesores va join usuarios a on a.id = va.usuario_id where va.venta_id = g.ul_id) as asesores,
               (select jsonb_build_object('fecha', a.fecha, 'canal', a.canal, 'resultado', a.resultado, 'nota', a.nota) from crm_actividades a
                 where a.oportunidad_id = g.id order by a.fecha desc limit 1) as ultima_actividad
        from g left join ubicaciones uu on uu.id = g.ul_ubic left join ubicaciones uc on uc.id = g.cita_ubic left join usuarios us on us.id = g.asignado_a
        order by ord limit v_lim offset v_off) x)));
end $$;

-- Ficha: lo que hay que saber antes de marcar
create or replace function crm_ficha(p_op bigint) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o record;
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  select * into o from crm_oportunidades where id = p_op;
  if not found then raise exception 'Seguimiento no encontrado'; end if;
  return jsonb_build_object(
    'actividades', (select coalesce(jsonb_agg(x), '[]') from (select a.id, a.fecha, a.canal, a.resultado, a.plantilla, a.nota, u.nombre as usuario
        from crm_actividades a join usuarios u on u.id = a.usuario_id where a.cliente_id = o.cliente_id order by a.fecha desc limit 30) x),
    'compras', (select coalesce(jsonb_agg(x), '[]') from (
        select v.id, v.codigo, v.fecha, ub.nombre as sucursal, v.tipo, v.estatus, v.total, v.pagado, v.comentarios,
               (select string_agg(a.nombre, ', ') from venta_asesores va join usuarios a on a.id = va.usuario_id where va.venta_id = v.id) as asesores,
               (select coalesce(jsonb_agg(jsonb_build_object('id', pr.id, 'n', pr.nombre, 'q', vi.cantidad)), '[]') from venta_items vi join productos pr on pr.id = vi.producto_id where vi.venta_id = v.id) as items
        from ventas v join ubicaciones ub on ub.id = v.ubicacion_id
        where v.cliente_id = o.cliente_id and v.estatus not in ('cancelada','devuelta') order by v.fecha desc limit 10) x),
    'resumen', (select jsonb_build_object('compras', count(*), 'total', coalesce(sum(total),0), 'primera', min(fecha),
                 'debe', coalesce(sum(total - pagado) filter (where tipo = 'apartado' and estatus = 'abierta'), 0))
                 from ventas where cliente_id = o.cliente_id and estatus not in ('cancelada','devuelta')),
    'quejas', (select count(*) from crm_quejas where cliente_id = o.cliente_id and estatus <> 'resuelta'));
end $$;

-- ───────── Registrar llamada, WhatsApp o nota ─────────
-- p: { op, canal, resultado, nota, siguiente, hora, plantilla, control:{completo,instrucciones,explicacion,molestia}, queja_detalle }
create or replace function crm_registrar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_yo uuid := mi_usuario(); o record; c record; v_canal text := p->>'canal'; v_res text := p->>'resultado'; v_hoy date := hoy_mx();
  v_sig date := nullif(p->>'siguiente','')::date; v_hora time := nullif(p->>'hora','')::time; v_dia date; k jsonb := p->'control'; v_tipo text;
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  select * into o from crm_oportunidades where id = (p->>'op')::bigint for update;
  if not found then raise exception 'Seguimiento no encontrado'; end if;
  if o.cerrada is not null then raise exception 'Este seguimiento ya está cerrado'; end if;
  if v_canal not in ('llamada','whatsapp','nota') then raise exception 'Canal inválido'; end if;
  if v_res not in ('contesto','no_contesto','telefono_invalido','confirmo','no_interesa','cancelo','no_contactar','enviado','nota') then raise exception 'Resultado inválido'; end if;
  if v_sig < v_hoy then raise exception 'La siguiente fecha ya pasó'; end if;
  -- Un doble clic no cuenta como dos llamadas
  if exists (select 1 from crm_actividades where oportunidad_id = o.id and usuario_id = v_yo and canal = v_canal and resultado = v_res
             and coalesce(plantilla,'') = coalesce(p->>'plantilla','') and fecha > now() - interval '15 seconds') then
    raise exception 'Ya quedó registrado hace un momento'; end if;

  select * into c from citas where id = o.cita_id;
  v_dia := dia_mx(c.inicio);
  if v_res in ('confirmo','cancelo') and (o.etapa <> 'cita' or c.id is null) then raise exception 'Este cliente no tiene una cita por confirmar'; end if;

  insert into crm_actividades (oportunidad_id, cliente_id, usuario_id, canal, resultado, plantilla, nota, control)
  values (o.id, o.cliente_id, v_yo, v_canal, v_res, nullif(p->>'plantilla',''), nullif(trim(p->>'nota'),''), k);

  -- Cualquier "no" del Guion 1 abre una alerta para la gerente
  if k is not null and (k->>'completo' = 'no' or k->>'instrucciones' = 'no' or k->>'explicacion' = 'no' or k->>'molestia' = 'si') then
    foreach v_tipo in array array['faltante','instrucciones','explicacion','otro'] loop
      if (v_tipo = 'faltante' and k->>'completo' = 'no') or (v_tipo = 'instrucciones' and k->>'instrucciones' = 'no')
         or (v_tipo = 'explicacion' and k->>'explicacion' = 'no') or (v_tipo = 'otro' and k->>'molestia' = 'si') then
        insert into crm_quejas (cliente_id, oportunidad_id, venta_id, tipo, detalle, creada_por)
        values (o.cliente_id, o.id, o.venta_origen_id, case when v_tipo = 'otro' and k->>'piel' = 'si' then 'piel' else v_tipo end, nullif(trim(p->>'queja_detalle'),''), v_yo);
      end if;
    end loop;
  end if;

  if v_res = 'nota' then return jsonb_build_object('ok', true); end if;
  update crm_oportunidades set actualizada = now(), asignado_a = coalesce(asignado_a, v_yo) where id = o.id;

  if v_res = 'no_interesa' then
    if o.etapa = 'cita' then update citas set estatus = 'cancelada' where id = o.cita_id and estatus in ('agendada','confirmada'); end if;
    update crm_oportunidades set cerrada = now(), cierre = 'no_interesa', reactivar_desde = v_hoy + 60 where id = o.id;
  elsif v_res = 'no_contactar' then
    if o.etapa = 'cita' then update citas set estatus = 'cancelada' where id = o.cita_id and estatus in ('agendada','confirmada'); end if;
    update clientes set no_contactar = true, no_contactar_motivo = nullif(trim(p->>'nota'),'') where id = o.cliente_id;
    update crm_oportunidades set cerrada = now(), cierre = 'no_contactar' where id = o.id;
  elsif v_res = 'cancelo' then
    update citas set estatus = 'cancelada' where id = o.cita_id;
    update crm_oportunidades set cerrada = now(), cierre = 'cancelo', reactivar_desde = v_hoy + 15 where id = o.id;
  elsif v_res = 'telefono_invalido' then
    update crm_oportunidades set cerrada = now(), cierre = 'telefono_invalido', reactivar_desde = v_hoy + 30 where id = o.id;
  elsif v_res = 'confirmo' then
    update citas set estatus = 'confirmada' where id = o.cita_id and estatus = 'agendada';
    update crm_oportunidades set siguiente = crm_paso_cita(v_dia, case when v_canal = 'whatsapp' or v_dia - v_hoy <= 1 then 'whatsapp' else 'llamada' end), siguiente_hora = null where id = o.id;
  elsif v_res = 'enviado' then
    update crm_oportunidades set siguiente_hora = null, siguiente = case
        when o.etapa = 'cita' and p->>'plantilla' = 'recordatorio' then v_dia + 1
        when o.etapa = 'cita' and p->>'plantilla' = 'confirmacion' then crm_paso_cita(v_dia, 'whatsapp')
        when p->>'plantilla' = 'instrucciones' then siguiente
        when v_sig is not null then v_sig else v_hoy + 2 end where id = o.id;
  elsif v_res = 'contesto' then
    update crm_oportunidades set siguiente = coalesce(v_sig, v_hoy + 2), siguiente_hora = v_hora where id = o.id;
  elsif v_res = 'no_contesto' then
    if o.etapa = 'cita' then                    -- confirmación sin respuesta: sigue el WhatsApp de 1 día antes
      update crm_oportunidades set siguiente = coalesce(v_sig, greatest(v_dia - 1, v_hoy)) where id = o.id;
    elsif o.etapa = 'contacto1' then            -- segundo intento el mismo día
      update crm_oportunidades set etapa = 'contacto2', siguiente = coalesce(v_sig, v_hoy), siguiente_hora = coalesce(v_hora, '17:00') where id = o.id;
    elsif o.etapa = 'contacto2' then            -- tercer intento, por WhatsApp, al día siguiente
      update crm_oportunidades set etapa = 'contacto3', siguiente = coalesce(v_sig, v_hoy + 1), siguiente_hora = v_hora where id = o.id;
    elsif o.etapa = 'contacto3' then
      update crm_oportunidades set cerrada = now(), cierre = 'no_localizado', reactivar_desde = v_hoy + 30 where id = o.id;
    elsif (select count(*) from crm_actividades a where a.oportunidad_id = o.id and a.resultado = 'no_contesto'
             and a.fecha >= o.etapa_desde) >= 3 then
      update crm_oportunidades set cerrada = now(), cierre = 'no_localizado', reactivar_desde = v_hoy + 15 where id = o.id;
    else
      update crm_oportunidades set siguiente = coalesce(v_sig, v_hoy + 1), siguiente_hora = v_hora where id = o.id;
    end if;
  end if;
  select * into o from crm_oportunidades where id = o.id;
  return jsonb_build_object('ok', true, 'etapa', o.etapa, 'siguiente', o.siguiente, 'cierre', o.cierre);
end $$;

-- ───────── Agendar o reagendar facial (usa la misma Agenda de la app) ─────────
create or replace function crm_agendar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); o record; c record; u record; v_ini timestamptz; v_dur int := coalesce((p->>'duracion')::int, 60); v_cab int; v_cita bigint; i int;
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  select * into o from crm_oportunidades where id = (p->>'op')::bigint for update;
  if not found or o.cerrada is not null then raise exception 'Este seguimiento ya está cerrado'; end if;
  if p->>'canal' not in ('llamada','whatsapp') then raise exception 'Indica si se agendó por llamada o WhatsApp'; end if;
  select * into u from ubicaciones where id = (p->>'ubicacion_id')::int and activa and cabinas > 0;
  if not found then raise exception 'Esa sucursal no tiene espacio de faciales'; end if;
  v_ini := ((p->>'fecha') || ' ' || (p->>'hora'))::timestamp at time zone 'America/Mexico_City';
  if v_ini is null then raise exception 'Falta la fecha o la hora'; end if;
  if v_ini < now() then raise exception 'Esa fecha y hora ya pasaron'; end if;
  perform pg_advisory_xact_lock(826, u.id);
  for i in 1..u.cabinas loop
    if not exists (select 1 from citas x where x.ubicacion_id = u.id and x.cabina = i and x.estatus <> 'cancelada'
                   and x.id is distinct from (case when o.etapa = 'cita' then o.cita_id end)
                   and tstzrange(x.inicio, x.inicio + make_interval(mins => x.duracion_min)) && tstzrange(v_ini, v_ini + make_interval(mins => v_dur))) then
      v_cab := i; exit; end if;
  end loop;
  if v_cab is null then raise exception 'No hay espacio en % a esa hora. Elige otra.', u.nombre; end if;
  select * into c from clientes where id = o.cliente_id;
  if o.etapa = 'cita' and exists (select 1 from citas where id = o.cita_id and estatus in ('agendada','confirmada')) then
    v_cita := o.cita_id;                         -- reagendar: se mueve la misma cita
    update citas set ubicacion_id = u.id, cabina = v_cab, inicio = v_ini, duracion_min = v_dur, estatus = 'agendada',
           facialista_id = coalesce(nullif(p->>'facialista','')::uuid, facialista_id), notas = coalesce(nullif(trim(p->>'nota'),''), notas) where id = v_cita;
    insert into crm_actividades (oportunidad_id, cliente_id, usuario_id, canal, resultado, nota)
    values (o.id, o.cliente_id, v_yo, p->>'canal', 'reagendo', nullif(trim(p->>'nota'),''));
  else
    insert into citas (ubicacion_id, cabina, inicio, duracion_min, cliente_id, cliente_nombre, telefono, servicio, facialista_id, notas, creado_por, oportunidad_id)
    values (u.id, v_cab, v_ini, v_dur, c.id, c.nombre, c.telefono, nullif(p->>'servicio',''), nullif(p->>'facialista','')::uuid, nullif(trim(p->>'nota'),''), v_yo, o.id)
    returning id into v_cita;
    insert into crm_actividades (oportunidad_id, cliente_id, usuario_id, canal, resultado, nota)
    values (o.id, o.cliente_id, v_yo, p->>'canal', 'agendada', nullif(trim(p->>'nota'),''));
  end if;
  update crm_oportunidades set etapa = 'cita', cita_id = v_cita, siguiente = crm_paso_cita(dia_mx(v_ini), null), siguiente_hora = null,
         asignado_a = coalesce(asignado_a, v_yo), actualizada = now() where id = o.id;
  return jsonb_build_object('ok', true, 'cita_id', v_cita);
end $$;

-- ───────── Tablero: mover una tarjeta de etapa ─────────
-- "Cita" exige agendar (crm_agendar) y "Compró" solo lo pone la caja; por eso no se pueden mover a mano.
create or replace function crm_mover(p_op bigint, p_etapa text) returns void language plpgsql security definer set search_path = public as $$
declare o record; c record; v_hoy date := hoy_mx();
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  select * into o from crm_oportunidades where id = p_op for update;
  if not found or o.cerrada is not null then raise exception 'Este seguimiento ya está cerrado'; end if;
  if o.etapa = p_etapa then return; end if;
  select * into c from citas where id = o.cita_id;
  if p_etapa = 'cita' then raise exception 'Para pasarla a Cita hay que agendar fecha y sucursal';
  elsif p_etapa in ('contacto1','contacto2','contacto3') then
    if o.etapa = 'cita' then raise exception 'Tiene un facial agendado. Primero cancélalo o cámbialo de fecha.'; end if;
    update crm_oportunidades set etapa = p_etapa, etapa_desde = now(), siguiente = greatest(coalesce(siguiente, v_hoy), v_hoy), actualizada = now() where id = o.id;
  elsif p_etapa = 'asistio' then
    if o.etapa <> 'cita' or c.id is null then raise exception 'Solo quien tiene un facial agendado puede pasar a Asistió'; end if;
    if c.inicio > now() then raise exception 'Su facial todavía no llega (%)', to_char(c.inicio at time zone 'America/Mexico_City', 'DD/MM HH24:MI'); end if;
    update citas set estatus = 'asistio' where id = c.id;
  elsif p_etapa = 'reagendar' then
    if o.etapa = 'cita' then
      update citas set estatus = (case when c.inicio <= now() then 'no_asistio' else 'cancelada' end)::estatus_cita where id = c.id;
    elsif o.etapa = 'asistio' then
      update crm_oportunidades set etapa = 'reagendar', etapa_desde = now(), siguiente = v_hoy, actualizada = now() where id = o.id;
    else raise exception 'Por reagendar es para quien ya tenía un facial'; end if;
  else raise exception 'Etapa inválida'; end if;
  insert into crm_actividades (oportunidad_id, cliente_id, usuario_id, canal, resultado, nota)
  values (o.id, o.cliente_id, mi_usuario(), 'nota', 'movio', o.etapa || '>' || p_etapa);
end $$;

-- Columna "Compró": lo que la caja cerró en los últimos 7 días
create or replace function crm_ganados(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_emb text := nullif(p->>'embudo',''); v_ubic int := nullif(p->>'ubic','')::int; v_asig text := nullif(p->>'asignado','');
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  return (with g as (
    select o.id, o.cierre, o.cerrada, c.nombre, v.total, u.nombre as sucursal, us.nombre as asignado
    from crm_oportunidades o join clientes c on c.id = o.cliente_id join ventas v on v.id = o.venta_ganada_id and v.estatus not in ('cancelada','devuelta')
    join ubicaciones u on u.id = v.ubicacion_id left join usuarios us on us.id = o.asignado_a
    where o.cierre in ('ganado','compro_sin_cita') and dia_mx(o.cerrada) > hoy_mx() - 7
      and (v_emb is null or o.embudo = v_emb) and (v_ubic is null or v.ubicacion_id = v_ubic)
      and (v_asig is null or (v_asig = 'nadie' and o.asignado_a is null) or o.asignado_a::text = v_asig))
    select jsonb_build_object('total', count(*), 'monto', coalesce(sum(total), 0),
      'filas', coalesce((select jsonb_agg(x) from (select * from g order by cerrada desc limit 30) x), '[]')) from g);
end $$;

-- Abrir seguimiento a cualquier cliente (por ejemplo, el que responde por WhatsApp)
create or replace function crm_abrir(p_cliente int) returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_ult timestamptz;
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  if exists (select 1 from clientes where id = p_cliente and no_contactar) then raise exception 'Este cliente pidió que no lo contactemos'; end if;
  select id into v_id from crm_oportunidades where cliente_id = p_cliente and cerrada is null;
  if v_id is not null then return v_id; end if;
  select max(fecha) into v_ult from ventas where cliente_id = p_cliente and estatus not in ('cancelada','devuelta');
  insert into crm_oportunidades (cliente_id, embudo, asignado_a, siguiente)
  values (p_cliente, crm_cartera(v_ult), mi_usuario(), hoy_mx()) returning id into v_id;
  return v_id;
end $$;

create or replace function crm_asignar(p_op bigint, p_usuario uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_jefe_crm() then raise exception 'Solo la gerente de call center o administración reasignan'; end if;
  update crm_oportunidades set asignado_a = p_usuario, actualizada = now() where id = p_op;
end $$;

-- ───────── Quejas: solo gerente de call center y administración ─────────
create or replace function crm_ver_quejas(p_todas boolean default false) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_jefe_crm() then raise exception 'Las quejas solo las ven la gerente de call center y administración'; end if;
  return (select coalesce(jsonb_agg(x), '[]') from (
    select q.id, q.tipo, q.detalle, q.estatus, q.solucion, q.creada, q.resuelta, c.nombre, crm_tel10(c.telefono) as telefono, u.nombre as reporto,
           v.codigo, ub.nombre as sucursal, (select string_agg(a.nombre, ', ') from venta_asesores va join usuarios a on a.id = va.usuario_id where va.venta_id = v.id) as asesores
    from crm_quejas q join clientes c on c.id = q.cliente_id left join usuarios u on u.id = q.creada_por
    left join ventas v on v.id = q.venta_id left join ubicaciones ub on ub.id = v.ubicacion_id
    where p_todas or q.estatus <> 'resuelta' order by (q.estatus = 'resuelta'), (q.tipo = 'faltante') desc, q.creada limit 200) x);
end $$;
create or replace function crm_mover_queja(p_id bigint, p_estatus text, p_solucion text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_jefe_crm() then raise exception 'Sin permiso'; end if;
  if p_estatus = 'resuelta' and coalesce(trim(p_solucion),'') = '' then raise exception 'Escribe qué se hizo para resolverla'; end if;
  update crm_quejas set estatus = p_estatus, solucion = coalesce(nullif(trim(p_solucion),''), solucion),
         resuelta = case when p_estatus = 'resuelta' then now() end, resuelta_por = case when p_estatus = 'resuelta' then mi_usuario() end where id = p_id;
end $$;

-- ───────── Números ─────────
-- Total de llamadas = agendadas + contactos + intentos (misma definición del 17-dic). Los WhatsApp van aparte.
create or replace function crm_numeros(p_desde date, p_hasta date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_jefe boolean := es_jefe_crm(); v_yo uuid := mi_usuario();
begin
  if not puede_crm() then raise exception 'Sin permiso para el CRM'; end if;
  return (
    with act as (select * from crm_actividades a where dia_mx(a.fecha) between p_desde and p_hasta and (v_jefe or a.usuario_id = v_yo)),
    ll as (select usuario_id,
             count(*) filter (where canal = 'llamada') as total,
             count(*) filter (where canal = 'llamada' and resultado in ('agendada','reagendo')) as agendadas,
             count(*) filter (where canal = 'llamada' and resultado in ('contesto','confirmo','no_interesa','cancelo','no_contactar')) as contactos,
             count(*) filter (where canal = 'llamada' and resultado in ('no_contesto','telefono_invalido')) as intentos,
             count(*) filter (where canal = 'whatsapp' and resultado = 'enviado') as whatsapps,
             count(*) filter (where resultado = 'agendada') as citas
           from act where canal <> 'nota' group by 1),
    ct as (select c.*, o.venta_ganada_id, v.total as venta
           from citas c left join crm_oportunidades o on o.id = c.oportunidad_id and o.cita_id = c.id and o.cierre = 'ganado'
           left join ventas v on v.id = o.venta_ganada_id and v.estatus not in ('cancelada','devuelta')
           where dia_mx(c.inicio) between p_desde and p_hasta and c.cliente_id is not null),
    ca as (select creado_por as usuario_id, count(*) filter (where estatus = 'asistio') as asistieron, count(venta) as recompras, coalesce(sum(venta),0) as monto from ct group by 1)
    select jsonb_build_object(
      'agentes', (select coalesce(jsonb_agg(x order by x.total desc), '[]') from (
          select u.nombre, coalesce(ll.total,0) as total, coalesce(ll.agendadas,0) as agendadas, coalesce(ll.contactos,0) as contactos, coalesce(ll.intentos,0) as intentos,
                 coalesce(ll.whatsapps,0) as whatsapps, coalesce(ll.citas,0) as citas, coalesce(ca.asistieron,0) as asistieron, coalesce(ca.recompras,0) as recompras, coalesce(ca.monto,0) as monto
          from usuarios u left join ll on ll.usuario_id = u.id left join ca on ca.usuario_id = u.id
          where (ll.usuario_id is not null or (u.crm_rol is not null and u.activo)) and (v_jefe or u.id = v_yo)) x),
      'sucursales', case when v_jefe then (select coalesce(jsonb_agg(x order by x.citas desc), '[]') from (
          select ub.nombre, count(*) filter (where ct.estatus <> 'cancelada') as citas, count(*) filter (where ct.estatus = 'asistio') as asistieron,
                 count(*) filter (where ct.estatus = 'no_asistio') as no_asistieron,
                 count(*) filter (where ct.estatus in ('agendada','confirmada') and dia_mx(ct.inicio) < hoy_mx()) as sin_resultado,
                 count(ct.venta) as recompras, coalesce(sum(ct.venta),0) as monto
          from ct join ubicaciones ub on ub.id = ct.ubicacion_id group by 1) x) else '[]'::jsonb end,
      'cierres', (select coalesce(jsonb_object_agg(cierre, n), '{}') from (select cierre, count(*) n from crm_oportunidades o
                   where dia_mx(cerrada) between p_desde and p_hasta and (v_jefe or asignado_a = v_yo) group by 1) x),
      'invalidos', case when v_jefe then (select coalesce(jsonb_agg(x), '[]') from (
          select c.nombre, c.telefono, ub.nombre as sucursal,
                 (select string_agg(a.nombre, ', ') from venta_asesores va join usuarios a on a.id = va.usuario_id where va.venta_id = v.id) as asesores
          from crm_oportunidades o join clientes c on c.id = o.cliente_id
          left join lateral (select * from ventas v where v.cliente_id = o.cliente_id and v.estatus not in ('cancelada','devuelta') order by v.fecha desc limit 1) v on true
          left join ubicaciones ub on ub.id = v.ubicacion_id
          where o.cierre = 'telefono_invalido' and dia_mx(o.cerrada) between p_desde and p_hasta order by o.cerrada desc limit 100) x) else '[]'::jsonb end));
end $$;

-- ───────── App de piso (asesores) ─────────
-- En las sucursales que ya venden en esta caja (caja_desde) la venta llega sola: el asesor solo registra "No compró" y el motivo.
alter table ubicaciones add column if not exists caja_desde date;
insert into config (clave, valor) values ('metas_piso', '{"demos":15,"ventas":3}'::jsonb) on conflict (clave) do nothing;

create or replace function crm_guardar_demo(p jsonb) returns bigint language plpgsql security definer set search_path = public as $$
declare v_yo uuid := mi_usuario(); v_id bigint; v_ubic int := (p->>'ubicacion_id')::int; v_compro boolean := coalesce((p->>'compro')::boolean, false);
begin
  if v_yo is null then raise exception 'Sesión no válida'; end if;
  if not exists (select 1 from ubicaciones where id = v_ubic and activa and tipo <> 'bodega') then raise exception 'Elige la sucursal'; end if;
  if v_compro and exists (select 1 from ubicaciones where id = v_ubic and caja_desde <= hoy_mx()) then
    raise exception 'En esta sucursal la venta se cuenta sola desde la caja'; end if;
  if not v_compro and nullif(p->>'motivo','') is null then raise exception 'Elige el motivo'; end if;
  if exists (select 1 from crm_demos where usuario_id = v_yo and fecha > now() - interval '3 seconds') then raise exception 'Ya quedó registrada hace un momento'; end if;
  insert into crm_demos (usuario_id, ubicacion_id, compro, motivo) values (v_yo, v_ubic, v_compro, case when not v_compro then p->>'motivo' end) returning id into v_id;
  return v_id;
end $$;

-- Datos opcionales del cliente, después de registrar
create or replace function crm_demo_contacto(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_tel text := crm_tel10(p->>'telefono'); v_sig date := nullif(p->>'seguimiento','')::date;
begin
  if v_tel is null then raise exception 'El teléfono debe tener 10 dígitos'; end if;
  if v_sig < hoy_mx() then raise exception 'La fecha para escribirle ya pasó'; end if;
  update crm_demos set nombre = nullif(trim(p->>'nombre'),''), telefono = v_tel, interes = nullif(trim(p->>'interes'),''), seguimiento = v_sig
   where id = (p->>'id')::bigint and usuario_id = mi_usuario();
  if not found then raise exception 'Demo no encontrada'; end if;
end $$;
create or replace function crm_demo_borrar(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from crm_demos where id = p_id and usuario_id = mi_usuario() and fecha > now() - interval '10 minutes';
  if not found then raise exception 'Solo se puede deshacer durante los primeros 10 minutos'; end if;
end $$;
create or replace function crm_demo_seguida(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
begin update crm_demos set seguimiento_hecho = now() where id = p_id and usuario_id = mi_usuario(); end $$;

-- Demos = lo registrado en piso + las ventas de caja (solo donde ya se vende aquí)
create or replace function crm_piso_base(p_desde date, p_hasta date)
returns table (usuario_id uuid, ubicacion_id int, fecha timestamptz, compro boolean, motivo text, telefono text, seguimiento date, hecho timestamptz, manual boolean, ref text)
language sql stable security definer set search_path = public as $$
  select d.usuario_id, d.ubicacion_id, d.fecha, d.compro, d.motivo, d.telefono, d.seguimiento, d.seguimiento_hecho, true, 'd' || d.id
  from crm_demos d where dia_mx(d.fecha) between p_desde and p_hasta
  union all
  select va.usuario_id, v.ubicacion_id, v.fecha, true, null, null, null, null, false, 'v' || v.id
  from ventas v join venta_asesores va on va.venta_id = v.id join ubicaciones u on u.id = v.ubicacion_id
  where dia_mx(v.fecha) between p_desde and p_hasta and v.masterpos_id is null and v.total > 0
    and v.estatus not in ('cancelada','devuelta') and dia_mx(v.fecha) >= u.caja_desde $$;

-- Lo que ve cada asesor al abrir
create or replace function crm_mi_piso() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_yo uuid := mi_usuario();
begin
  if v_yo is null then raise exception 'Sesión no válida'; end if;
  return (select jsonb_build_object(
    'demos', count(*), 'ventas', count(*) filter (where compro),
    'metas', (select valor from config where clave = 'metas_piso'),
    'checador', (select a.ubicacion_id from asistencia a where a.usuario_id = v_yo and dia_mx(a.fecha) = hoy_mx() and a.evento = 'entrada' order by a.fecha desc limit 1),
    'caja', (select coalesce(jsonb_agg(id), '[]') from ubicaciones where caja_desde <= hoy_mx()),
    'pendientes', (select coalesce(jsonb_agg(x), '[]') from (select d.id, d.fecha, d.nombre, d.telefono, d.interes, d.motivo from crm_demos d
        where d.usuario_id = v_yo and d.seguimiento <= hoy_mx() and d.seguimiento_hecho is null order by d.seguimiento limit 50) x))
    from crm_piso_base(hoy_mx(), hoy_mx()) where usuario_id = v_yo);
end $$;

-- Lo que ve la gerencia. "seguidas" = registradas a menos de un minuto de la anterior (señal de captura al final, no en el momento)
create or replace function crm_piso_equipo(p_desde date, p_hasta date, p_ubic int default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_gerente() then raise exception 'Solo gerentes y administración ven al equipo'; end if;
  return (with b as (
      select x.*, x.manual and x.fecha - lag(x.fecha) over (partition by x.usuario_id, x.manual order by x.fecha) < interval '1 minute' as seguida
      from crm_piso_base(p_desde, p_hasta) x where p_ubic is null or x.ubicacion_id = p_ubic)
    select jsonb_build_object(
      'asesores', (select coalesce(jsonb_agg(x order by x.demos desc, x.nombre), '[]') from (
          select u.nombre, count(*) as demos, count(*) filter (where b.compro) as ventas, count(*) filter (where b.telefono is not null) as telefonos,
                 count(*) filter (where b.seguida) as seguidas, count(*) filter (where b.seguimiento <= hoy_mx() and b.hecho is null) as vencidos,
                 mode() within group (order by b.motivo) as motivo
          from b join usuarios u on u.id = b.usuario_id group by u.id, u.nombre) x),
      'sucursales', (select coalesce(jsonb_agg(x order by x.demos desc), '[]') from (
          select ub.nombre, count(distinct b.ref) as demos, count(distinct b.ref) filter (where b.compro) as ventas from b join ubicaciones ub on ub.id = b.ubicacion_id group by 1) x),
      'motivos', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (select motivo, count(*) as n from b where motivo is not null group by 1) x)));
end $$;

create or replace function crm_caja_sucursal(p_ubic int, p_activa boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  update ubicaciones set caja_desde = case when p_activa then hoy_mx() end where id = p_ubic;
end $$;

-- Personas con acceso (para asignar)
create or replace function crm_equipo() returns table (id uuid, nombre text) language sql stable security definer set search_path = public as
$$ select u.id, u.nombre from usuarios u where puede_crm() and u.activo and (u.crm_rol is not null or u.rol = 'admin') order by u.crm_rol nulls last, u.nombre $$;

-- Solo con sesión
do $$ declare f record; begin
  for f in select p.oid::regprocedure as s from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'crm\_%' or p.proname in ('puede_crm','es_jefe_crm')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
  end loop;
  for f in select p.oid::regprocedure as s from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('puede_crm','es_jefe_crm','crm_carteras','crm_cargar','crm_lista','crm_ficha','crm_registrar','crm_agendar',
             'crm_abrir','crm_asignar','crm_ver_quejas','crm_mover_queja','crm_numeros','crm_mover','crm_ganados','crm_guardar_demo','crm_demo_contacto','crm_demo_borrar','crm_demo_seguida','crm_mi_piso','crm_piso_equipo','crm_caja_sucursal','crm_equipo') loop
    execute format('grant execute on function %s to authenticated', f.s);
  end loop;
end $$;
revoke all on function hoy_mx(), dia_mx(timestamptz) from anon;

-- Faciales que ya están agendados a futuro entran al seguimiento
do $$ declare r record; v_op bigint; begin
  for r in select * from citas where cliente_id is not null and oportunidad_id is null and estatus in ('agendada','confirmada') and inicio > now() order by inicio loop
    select id into v_op from crm_oportunidades where cliente_id = r.cliente_id and cerrada is null;
    if v_op is null then
      insert into crm_oportunidades (cliente_id, embudo, etapa, cita_id, siguiente)
      values (r.cliente_id, (select crm_cartera(max(fecha)) from ventas where cliente_id = r.cliente_id and estatus not in ('cancelada','devuelta')),
              'cita', r.id, crm_paso_cita(dia_mx(r.inicio), case when r.estatus = 'confirmada' then 'llamada' end)) returning id into v_op;
      update citas set oportunidad_id = v_op where id = r.id;
    end if;
  end loop;
end $$;

select 'CRM instalado ✔' as resultado, (select count(*) from crm_oportunidades) as seguimientos_abiertos;
