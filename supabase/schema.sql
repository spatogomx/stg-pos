-- STG POS · Esquema de base de datos v1 (Supabase / Postgres)
-- 11-dic-2026. Sin facturación CFDI.

create extension if not exists pgcrypto;

-- ───────── Catálogos base ─────────
create type tipo_ubicacion as enum ('isla','tienda','bodega');
create type rol_usuario    as enum ('asesor','gerente','admin');
create type esquema_comision as enum ('islas_diario','tienda_semanal','especial_semanal','hibrido_medio_iva');
create type metodo_pago    as enum ('efectivo','tarjeta_credito','tarjeta_debito','transferencia','migracion');
create type tipo_venta     as enum ('venta','apartado');
create type estatus_venta  as enum ('abierta','liquidada','cancelada','devuelta');
create type tipo_mov       as enum ('venta','devolucion','cancelacion','traspaso_salida','traspaso_entrada',
                                    'pedido_entrada','merma','tester','conteo_ajuste','ajuste_manual');

create table config (
  clave text primary key,
  valor jsonb not null,
  actualizado timestamptz default now()
);
insert into config values
  ('anticipo_minimo_pct', '1'),      -- 1% del total, configurable
  ('iva', '0.16'),
  ('denominaciones_mxn', '[1000,500,200,100,50,20,10,5,2,1,0.5]');

create table ubicaciones (
  id serial primary key,
  nombre text not null,
  marca text,
  tipo tipo_ubicacion not null default 'isla',
  masterpos_id int unique,
  activa boolean not null default true
);

create table usuarios (
  id uuid primary key default gen_random_uuid(),
  auth_id uuid unique,                    -- usuario de Supabase Auth
  usuario text unique not null,
  nombre text not null,
  telefono text,
  rol rol_usuario not null default 'asesor',
  nivel text default 'N1',                -- N1..N5, ESP (viene de GoNovaFlow)
  esquema esquema_comision not null default 'islas_diario',
  fecha_ingreso date,
  activo boolean not null default true
);

create table productos (
  id serial primary key,
  sku text unique not null,
  nombre text not null,
  proveedor text,
  costo numeric(12,2) not null default 0,
  precio_minimo numeric(12,2) not null default 0,
  precio_lista numeric(12,2) not null default 0,
  activo boolean not null default true
);

create table clientes (
  id serial primary key,
  nombre text not null,
  telefono text,
  telefono2 text,
  email text,
  cumpleanos date,
  notas text,
  masterpos_id int,
  creado timestamptz default now()
);
create index on clientes (telefono);
create index on clientes using gin (to_tsvector('simple', nombre));

-- ───────── Inventario ─────────
create table inventario (
  ubicacion_id int references ubicaciones,
  producto_id int references productos,
  cantidad int not null default 0,
  minimo int default 0,
  maximo int default 0,
  primary key (ubicacion_id, producto_id)
);

create table movimientos_inventario (
  id bigserial primary key,
  fecha timestamptz not null default now(),
  ubicacion_id int not null references ubicaciones,
  producto_id int not null references productos,
  tipo tipo_mov not null,
  cambio int not null,
  antes int not null,
  despues int not null,
  usuario_id uuid references usuarios,
  referencia text,                       -- código de venta, traspaso, etc.
  comentario text
);

create table traspasos (
  id serial primary key,
  origen_id int not null references ubicaciones,
  destino_id int not null references ubicaciones,
  enviado timestamptz default now(),
  enviado_por uuid references usuarios,
  recibido timestamptz,
  recibido_por uuid references usuarios,
  estatus text not null default 'en_transito'   -- en_transito | recibido | con_diferencias
);
create table traspaso_items (
  traspaso_id int references traspasos on delete cascade,
  producto_id int references productos,
  enviado int not null,
  recibido int,
  primary key (traspaso_id, producto_id)
);

-- ───────── Caja ─────────
create table turnos (                     -- apertura / cierre de día
  id serial primary key,
  ubicacion_id int not null references ubicaciones,
  fecha date not null default current_date,
  abierto timestamptz default now(),
  abierto_por uuid references usuarios,
  efectivo_inicial numeric(12,2) not null,
  cerrado timestamptz,
  cerrado_por uuid references usuarios,
  efectivo_contado numeric(12,2),        -- obligatorio al cerrar
  efectivo_sistema numeric(12,2),
  retiro numeric(12,2) default 0,
  notas text,
  unique (ubicacion_id, fecha)
);

create table ventas (
  id bigserial primary key,
  codigo text unique not null,
  ubicacion_id int not null references ubicaciones,
  turno_id int references turnos,
  fecha timestamptz not null default now(),
  cliente_id int references clientes,
  cliente_nombre text,
  tipo tipo_venta not null default 'venta',
  estatus estatus_venta not null default 'liquidada',
  total numeric(12,2) not null,          -- IVA incluido
  pagado numeric(12,2) not null default 0,
  comentarios text,
  masterpos_id int
);
create index on ventas (fecha);
create index on ventas (cliente_id);

create table venta_items (
  id bigserial primary key,
  venta_id bigint not null references ventas on delete cascade,
  producto_id int not null references productos,
  cantidad int not null,
  precio_lista numeric(12,2) not null,
  precio_unitario numeric(12,2) not null,
  precio_minimo numeric(12,2) not null,
  costo numeric(12,2) not null,
  check (precio_unitario >= precio_minimo)   -- nunca debajo del mínimo
);

create table venta_asesores (               -- ventas compartidas
  venta_id bigint references ventas on delete cascade,
  usuario_id uuid references usuarios,
  porcentaje numeric(5,2) not null,         -- suma 100 por venta
  primary key (venta_id, usuario_id)
);

create table pagos (                        -- incluye anticipos y abonos de apartados
  id bigserial primary key,
  venta_id bigint not null references ventas,
  fecha timestamptz not null default now(),
  ubicacion_id int not null references ubicaciones,
  turno_id int references turnos,
  metodo metodo_pago not null,
  monto numeric(12,2) not null,
  ultimos4 text,
  usuario_id uuid references usuarios
);

-- ───────── Asistencia (registro de jornada) ─────────
create table asistencia (
  id bigserial primary key,
  usuario_id uuid not null references usuarios,
  ubicacion_id int references ubicaciones,
  evento text not null,                     -- entrada | salida | inicio_descanso | fin_descanso
  fecha timestamptz not null default now()
);

-- ───────── Comisiones ─────────
create table comision_tramos (
  esquema esquema_comision not null,
  nivel text not null,
  desde numeric(12,2) not null,             -- venta del periodo (con IVA)
  porcentaje numeric(5,2) not null,
  primary key (esquema, nivel, desde)
);
insert into comision_tramos values
 ('islas_diario','N1',0,20),('islas_diario','N1',4000,21),('islas_diario','N1',8000,22),
 ('islas_diario','N2',0,20),('islas_diario','N2',5000,22),('islas_diario','N2',9000,24),
 ('islas_diario','N3',0,20),('islas_diario','N3',6000,22.5),('islas_diario','N3',10000,25),
 ('islas_diario','N4',0,22.5),('islas_diario','N4',7000,25),('islas_diario','N4',11000,27.5),
 ('islas_diario','N5',0,25),('islas_diario','N5',8000,27.5),('islas_diario','N5',12000,30),
 ('tienda_semanal','N1',0,20),('tienda_semanal','N1',15000,21),('tienda_semanal','N1',30000,22),
 ('tienda_semanal','N2',0,20),('tienda_semanal','N2',20000,22),('tienda_semanal','N2',40000,24),
 ('tienda_semanal','N3',0,20),('tienda_semanal','N3',30000,22.5),('tienda_semanal','N3',50000,25),
 ('tienda_semanal','N4',0,22.5),('tienda_semanal','N4',40000,25),('tienda_semanal','N4',60000,27.5),
 ('tienda_semanal','N5',0,25),('tienda_semanal','N5',50000,27.5),('tienda_semanal','N5',70000,30),
 ('especial_semanal','ESP',0,27),('especial_semanal','ESP',30000,30);

-- Estatus de apartado se recalcula con cada pago
create or replace function actualizar_pagado() returns trigger language plpgsql as $$
begin
  update ventas v set pagado = coalesce((select sum(monto) from pagos where venta_id = v.id),0),
         estatus = case when v.estatus in ('cancelada','devuelta') then v.estatus
                        when coalesce((select sum(monto) from pagos where venta_id = v.id),0) >= v.total then 'liquidada'
                        else 'abierta' end
  where v.id = new.venta_id;
  return new;
end $$;
create trigger trg_pagos after insert on pagos for each row execute function actualizar_pagado();

-- ───────── Sucursales iniciales (ids de MasterPOS) ─────────
insert into ubicaciones (nombre, marca, tipo, masterpos_id) values
 ('Tlalne','GRATiAE','isla',2), ('Delta','Celestolite','isla',7), ('Lindavista 1','GRATiAE','isla',9),
 ('Satélite 1','Celestolite','isla',10), ('STG Satélite','Adore','tienda',11), ('Toreo 1','Celestolite','isla',13),
 ('Tepeyac','Callyssee','isla',21), ('Santa Fe','Celestolite','tienda',24), ('Lindavista 2','Celestolite','isla',25),
 ('Bodega','','bodega',5), ('Bodega franquicias','','bodega',17);

-- ───────── Utilidades de sesión ─────────
create or replace function mi_usuario() returns uuid language sql stable security definer set search_path = public as
$$ select id from usuarios where auth_id = auth.uid() and activo $$;

create or replace function es_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from usuarios where auth_id = auth.uid() and rol = 'admin' and activo) $$;

create or replace function es_gerente() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from usuarios where auth_id = auth.uid() and rol in ('admin','gerente') and activo) $$;

-- ───────── Abrir / cerrar día ─────────
create or replace function abrir_turno(p_ubicacion int, p_efectivo numeric, p_notas text default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_id int;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select id into v_id from turnos where ubicacion_id = p_ubicacion and cerrado is null;
  if v_id is not null then return v_id; end if;
  insert into turnos (ubicacion_id, fecha, abierto_por, efectivo_inicial, notas)
  values (p_ubicacion, (now() at time zone 'America/Mexico_City')::date, mi_usuario(), p_efectivo, p_notas)
  returning id into v_id;
  return v_id;
end $$;

create or replace function efectivo_en_caja(p_turno int) returns numeric language sql stable security definer set search_path = public as $$
  select t.efectivo_inicial + coalesce((select sum(monto) from pagos where turno_id = t.id and metodo = 'efectivo'),0)
  from turnos t where t.id = p_turno $$;

create or replace function cerrar_turno(p_turno int, p_contado numeric, p_retiro numeric, p_notas text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sistema numeric;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_contado is null then raise exception 'Hay que contar el efectivo para cerrar'; end if;
  v_sistema := efectivo_en_caja(p_turno);
  update turnos set cerrado = now(), cerrado_por = mi_usuario(), efectivo_contado = p_contado,
         efectivo_sistema = v_sistema, retiro = coalesce(p_retiro,0),
         notas = concat_ws(' | ', notas, p_notas)
   where id = p_turno and cerrado is null;
  if not found then raise exception 'El turno ya estaba cerrado'; end if;
  return jsonb_build_object('sistema', v_sistema, 'contado', p_contado, 'diferencia', p_contado - v_sistema);
end $$;

-- ───────── Inventario ─────────
create or replace function mover_inventario(p_ubic int, p_prod int, p_cambio int, p_tipo tipo_mov, p_ref text, p_com text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_antes int;
begin
  insert into inventario (ubicacion_id, producto_id, cantidad) values (p_ubic, p_prod, 0)
  on conflict do nothing;
  select cantidad into v_antes from inventario where ubicacion_id = p_ubic and producto_id = p_prod for update;
  update inventario set cantidad = v_antes + p_cambio where ubicacion_id = p_ubic and producto_id = p_prod;
  insert into movimientos_inventario (ubicacion_id, producto_id, tipo, cambio, antes, despues, usuario_id, referencia, comentario)
  values (p_ubic, p_prod, p_tipo, p_cambio, v_antes, v_antes + p_cambio, mi_usuario(), p_ref, p_com);
end $$;

create or replace function registrar_merma(p_ubic int, p_prod int, p_cant int, p_tipo tipo_mov, p_com text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_tipo not in ('merma','tester') then raise exception 'Tipo inválido'; end if;
  perform mover_inventario(p_ubic, p_prod, -abs(p_cant), p_tipo, null, p_com);
end $$;

create or replace function enviar_traspaso(p_origen int, p_destino int, p_items jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare v_id int; it jsonb;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  insert into traspasos (origen_id, destino_id, enviado_por) values (p_origen, p_destino, mi_usuario()) returning id into v_id;
  for it in select * from jsonb_array_elements(p_items) loop
    insert into traspaso_items (traspaso_id, producto_id, enviado) values (v_id, (it->>'producto_id')::int, (it->>'cantidad')::int);
    perform mover_inventario(p_origen, (it->>'producto_id')::int, -(it->>'cantidad')::int, 'traspaso_salida', 'TR-'||v_id);
  end loop;
  return v_id;
end $$;

create or replace function recibir_traspaso(p_id int, p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare it jsonb; v_dest int; v_dif boolean := false;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select destino_id into v_dest from traspasos where id = p_id and estatus = 'en_transito';
  if v_dest is null then raise exception 'Traspaso no encontrado o ya recibido'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    update traspaso_items set recibido = (it->>'cantidad')::int
     where traspaso_id = p_id and producto_id = (it->>'producto_id')::int;
    perform mover_inventario(v_dest, (it->>'producto_id')::int, (it->>'cantidad')::int, 'traspaso_entrada', 'TR-'||p_id);
  end loop;
  select exists(select 1 from traspaso_items where traspaso_id = p_id and coalesce(recibido,0) <> enviado) into v_dif;
  update traspasos set recibido = now(), recibido_por = mi_usuario(),
         estatus = case when v_dif then 'con_diferencias' else 'recibido' end where id = p_id;
end $$;

-- ───────── Venta / apartado ─────────
create sequence if not exists folio_venta start 1000;

create or replace function registrar_venta(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ubic int := (p->>'ubicacion_id')::int;
  v_turno int; v_tipo tipo_venta := coalesce(p->>'tipo','venta')::tipo_venta;
  v_total numeric := 0; v_pagado numeric := 0; v_pct numeric := 0;
  v_id bigint; v_codigo text; it jsonb; pr record; v_min_ant numeric; comp record; v_costo numeric;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select id into v_turno from turnos where ubicacion_id = v_ubic and cerrado is null;
  if v_turno is null then raise exception 'Primero abre el día en esta sucursal'; end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'La venta no tiene productos'; end if;

  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from productos where id = (it->>'producto_id')::int;
    if (it->>'precio_unitario')::numeric < pr.precio_minimo then
      raise exception 'El precio de % está debajo del mínimo (%)', pr.nombre, pr.precio_minimo;
    end if;
    v_total := v_total + (it->>'precio_unitario')::numeric * (it->>'cantidad')::int;
  end loop;

  select coalesce(sum((a->>'porcentaje')::numeric),0) into v_pct from jsonb_array_elements(p->'asesores') a;
  if round(v_pct,2) <> 100 then raise exception 'El reparto entre asesores debe sumar 100%% (suma %)', v_pct; end if;

  select coalesce(sum((x->>'monto')::numeric),0) into v_pagado from jsonb_array_elements(coalesce(p->'pagos','[]')) x;
  if v_tipo = 'venta' and v_pagado < v_total then
    raise exception 'Faltan $% por cobrar. Si el cliente deja anticipo, márcalo como apartado.', v_total - v_pagado; end if;
  if v_pagado > v_total then raise exception 'Se está cobrando más que el total'; end if;
  if v_tipo = 'apartado' then
    select (valor::text)::numeric into v_min_ant from config where clave = 'anticipo_minimo_pct';
    if v_pagado < round(v_total * v_min_ant / 100, 2) then
      raise exception 'El anticipo mínimo es % %% ($%)', v_min_ant, round(v_total * v_min_ant / 100, 2); end if;
  end if;

  v_codigo := to_char(now() at time zone 'America/Mexico_City','YYMMDD') || '-' || v_ubic || '-' || nextval('folio_venta');
  insert into ventas (codigo, ubicacion_id, turno_id, cliente_id, cliente_nombre, tipo, estatus, total, comentarios)
  values (v_codigo, v_ubic, v_turno, nullif(p->>'cliente_id','')::int, p->>'cliente_nombre', v_tipo,
          (case when v_tipo = 'venta' then 'liquidada' else 'abierta' end)::estatus_venta, v_total, p->>'comentarios')
  returning id into v_id;

  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from productos where id = (it->>'producto_id')::int;
    if pr.es_paquete then
      -- Un paquete descuenta cada producto que lo forma; su costo es la suma de sus productos
      select coalesce(sum(pc.cantidad * p2.costo), 0) into v_costo
      from paquete_componentes pc join productos p2 on p2.id = pc.producto_id where pc.paquete_id = pr.id;
      if not exists (select 1 from paquete_componentes where paquete_id = pr.id) then
        raise exception 'El paquete % no tiene productos asignados', pr.nombre; end if;
      for comp in select * from paquete_componentes where paquete_id = pr.id loop
        perform mover_inventario(v_ubic, comp.producto_id, -(comp.cantidad * (it->>'cantidad')::int), 'venta', v_codigo, 'Paquete: ' || pr.nombre);
      end loop;
    else
      v_costo := pr.costo;
      perform mover_inventario(v_ubic, pr.id, -(it->>'cantidad')::int, 'venta', v_codigo);
    end if;
    insert into venta_items (venta_id, producto_id, cantidad, precio_lista, precio_unitario, precio_minimo, costo)
    values (v_id, pr.id, (it->>'cantidad')::int, pr.precio_lista, (it->>'precio_unitario')::numeric, pr.precio_minimo, v_costo);
  end loop;

  insert into venta_asesores (venta_id, usuario_id, porcentaje)
  select v_id, (a->>'usuario_id')::uuid, (a->>'porcentaje')::numeric from jsonb_array_elements(p->'asesores') a;

  insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id)
  select v_id, v_ubic, v_turno, (x->>'metodo')::metodo_pago, (x->>'monto')::numeric, nullif(x->>'ultimos4',''), mi_usuario()
  from jsonb_array_elements(coalesce(p->'pagos','[]')) x where (x->>'monto')::numeric > 0;

  return jsonb_build_object('id', v_id, 'codigo', v_codigo, 'total', v_total, 'pagado', v_pagado);
end $$;

create or replace function registrar_abono(p_venta bigint, p_ubic int, p_metodo metodo_pago, p_monto numeric, p_ultimos4 text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_turno int; v record;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_metodo = 'migracion' then raise exception 'Método inválido'; end if;
  select id into v_turno from turnos where ubicacion_id = p_ubic and cerrado is null;
  if v_turno is null then raise exception 'Primero abre el día en esta sucursal'; end if;
  select * into v from ventas where id = p_venta for update;
  if v.estatus <> 'abierta' then raise exception 'Este apartado no está abierto'; end if;
  if p_monto <= 0 or p_monto > v.total - v.pagado then
    raise exception 'El abono debe ser entre $0 y $% (saldo pendiente)', v.total - v.pagado; end if;
  insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id)
  values (p_venta, p_ubic, v_turno, p_metodo, p_monto, p_ultimos4, mi_usuario());
  select * into v from ventas where id = p_venta;
  return jsonb_build_object('pagado', v.pagado, 'pendiente', v.total - v.pagado, 'estatus', v.estatus);
end $$;

-- ───────── Comisiones ─────────
-- Isla: total con IVA · Tienda: ÷1.16 (híbrido ÷1.08)
-- Cálculo interno: nadie lo llama directo desde la app
create or replace function calcular_comisiones(p_desde date, p_hasta date)
returns table (usuario_id uuid, nombre text, nivel text, esquema esquema_comision, sucursal text, periodo date,
               venta_con_iva numeric, porcentaje numeric, base_comision numeric, comision numeric)
language sql stable security definer set search_path = public as $$
with cobrado as (
  select va.usuario_id, pg.ubicacion_id, ub.nombre as sucursal, ub.tipo,
         (pg.fecha at time zone 'America/Mexico_City')::date as dia,
         pg.monto * va.porcentaje / 100 as monto
  from pagos pg
  join venta_asesores va on va.venta_id = pg.venta_id
  join ubicaciones ub on ub.id = pg.ubicacion_id
  where pg.metodo <> 'migracion'
    and (pg.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
),
base as (
  select c.*, u.nombre, coalesce(nullif(u.nivel,''),'N1') as nivel, u.esquema,
         -- divisor de IVA según sucursal y esquema
         case when c.tipo <> 'tienda' then 1.0
              when u.esquema = 'hibrido_medio_iva' then 1.08
              else 1.16 end as divisor,
         -- qué escala aplica
         case when u.esquema = 'especial_semanal' then 'especial_semanal'
              when u.esquema = 'tienda_semanal' and c.tipo = 'tienda' then 'tienda_semanal'
              else 'islas_diario' end as escala
  from cobrado c join usuarios u on u.id = c.usuario_id
),
grupos as (
  -- Especial: semana completa, todas las sucursales juntas
  select usuario_id, nombre, nivel, esquema, escala, 'Todas'::text as sucursal,
         date_trunc('week', dia)::date as periodo, sum(monto) as venta, sum(monto / divisor) as base_c
  from base where escala = 'especial_semanal'
  group by 1,2,3,4,5,6,7
  union all
  -- Fijos de tienda: semana por tienda
  select usuario_id, nombre, nivel, esquema, escala, sucursal,
         date_trunc('week', dia)::date, sum(monto), sum(monto / divisor)
  from base where escala = 'tienda_semanal'
  group by 1,2,3,4,5,6,7
  union all
  -- Escala diaria de islas: día por sucursal
  select usuario_id, nombre, nivel, esquema, escala, sucursal,
         dia, sum(monto), sum(monto / divisor)
  from base where escala = 'islas_diario'
  group by 1,2,3,4,5,6,7
)
select g.usuario_id, g.nombre, g.nivel, g.esquema, g.sucursal, g.periodo,
       round(g.venta, 2), t.porcentaje, round(g.base_c, 2), round(g.base_c * t.porcentaje / 100, 2)
from grupos g
left join lateral (
  select ct.porcentaje from comision_tramos ct
  where ct.esquema = g.escala::esquema_comision
    and ct.nivel = case when g.escala = 'especial_semanal' then 'ESP' else g.nivel end
    and ct.desde <= g.venta
  order by ct.desde desc limit 1
) t on true
order by g.nombre, g.periodo, g.sucursal
$$;


revoke all on function calcular_comisiones(date, date) from public, anon, authenticated;

-- Todas las comisiones: solo administradores (para pagar nómina)
create or replace function comisiones(p_desde date, p_hasta date)
returns table (usuario_id uuid, nombre text, nivel text, esquema esquema_comision, sucursal text, periodo date,
               venta_con_iva numeric, porcentaje numeric, base_comision numeric, comision numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administradores pueden ver las comisiones de todos'; end if;
  return query select * from calcular_comisiones(p_desde, p_hasta);
end $$;

-- Mis comisiones: solo las del usuario con sesión
create or replace function mis_comisiones(p_desde date, p_hasta date)
returns table (usuario_id uuid, nombre text, nivel text, esquema esquema_comision, sucursal text, periodo date,
               venta_con_iva numeric, porcentaje numeric, base_comision numeric, comision numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  return query select * from calcular_comisiones(p_desde, p_hasta) c where c.usuario_id = mi_usuario();
end $$;

-- Mis ventas del periodo (mi parte de cada venta y lo cobrado)
create or replace function mis_ventas(p_desde date, p_hasta date)
returns table (venta_id bigint, codigo text, fecha timestamptz, sucursal text, tipo tipo_venta, estatus estatus_venta,
               cliente text, total numeric, pagado numeric, mi_porcentaje numeric, mi_parte numeric)
language sql stable security definer set search_path = public as $$
  select v.id, v.codigo, v.fecha, u.nombre, v.tipo, v.estatus, coalesce(c.nombre, v.cliente_nombre),
         v.total, v.pagado, va.porcentaje, round(v.total * va.porcentaje / 100, 2)
  from ventas v
  join venta_asesores va on va.venta_id = v.id and va.usuario_id = mi_usuario()
  join ubicaciones u on u.id = v.ubicacion_id
  left join clientes c on c.id = v.cliente_id
  where (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
  order by v.fecha desc
$$;

-- Mis clientes: a quienes les he vendido, con su última compra y saldo de apartados
create or replace function mis_clientes()
returns table (cliente_id int, nombre text, telefono text, compras bigint, total_comprado numeric,
               ultima_compra timestamptz, saldo_apartados numeric)
language sql stable security definer set search_path = public as $$
  select c.id, c.nombre, c.telefono, count(distinct v.id), round(sum(v.total * va.porcentaje / 100), 2),
         max(v.fecha), coalesce(sum(v.total - v.pagado) filter (where v.tipo = 'apartado' and v.estatus = 'abierta'), 0)
  from venta_asesores va
  join ventas v on v.id = va.venta_id
  join clientes c on c.id = v.cliente_id
  where va.usuario_id = mi_usuario()
  group by c.id, c.nombre, c.telefono
  order by max(v.fecha) desc
$$;


-- ───────── Permisos para la API (los proyectos nuevos no los dan automáticamente) ─────────
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- ───────── Seguridad (RLS) ─────────
do $$ declare t text; begin
  foreach t in array array['config','ubicaciones','usuarios','productos','clientes','inventario','movimientos_inventario',
                           'traspasos','traspaso_items','turnos','ventas','venta_items','venta_asesores','pagos',
                           'asistencia','comision_tramos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "leer autenticados" on %I for select to authenticated using (true)', t);
  end loop;
end $$;

-- Escritura directa solo para lo que la app hace fuera de las funciones
create policy "clientes alta" on clientes for insert to authenticated with check (mi_usuario() is not null);
create policy "clientes editar" on clientes for update to authenticated using (mi_usuario() is not null);
create policy "asistencia propia" on asistencia for insert to authenticated with check (usuario_id = mi_usuario());
-- Administración
do $$ declare t text; begin
  foreach t in array array['config','ubicaciones','usuarios','productos','clientes','inventario','ventas','pagos',
                           'venta_asesores','comision_tramos'] loop
    execute format('create policy "admin todo" on %I for all to authenticated using (es_admin()) with check (es_admin())', t);
  end loop;
end $$;

-- Importación de apartados de MasterPOS (solo admin)
create or replace function importar_apartado(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_ubic int;
begin
  if not es_admin() then raise exception 'Solo administradores'; end if;
  select id into v_ubic from ubicaciones where nombre = p->>'sucursal' or masterpos_id = nullif(p->>'masterpos_ubicacion','')::int limit 1;
  if v_ubic is null then select id into v_ubic from ubicaciones where tipo = 'bodega' limit 1; end if;
  insert into ventas (codigo, ubicacion_id, fecha, cliente_id, cliente_nombre, tipo, estatus, total, comentarios, masterpos_id)
  values (p->>'codigo', v_ubic, (p->>'fecha')::timestamp at time zone 'America/Mexico_City',
          (select id from clientes where lower(nombre) = lower(p->>'cliente') limit 1), p->>'cliente',
          'apartado', 'abierta', (p->>'total')::numeric, 'Migrado de MasterPOS · asesores: ' || coalesce(p->>'asesores',''),
          (p->>'id')::int)
  on conflict (codigo) do nothing returning id into v_id;
  if v_id is not null and (p->>'pagado')::numeric > 0 then
    insert into pagos (venta_id, ubicacion_id, fecha, metodo, monto)
    values (v_id, v_ubic, (p->>'fecha')::timestamp at time zone 'America/Mexico_City', 'migracion', (p->>'pagado')::numeric);
  end if;
end $$;

-- ───────── Primer administrador y vínculo automático con Supabase Auth ─────────
-- Al crear un usuario en Auth con correo <usuario>@stg-pos.local se liga solo a usuarios.usuario
create or replace function public.vincular_auth() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update usuarios set auth_id = new.id where usuario = split_part(lower(new.email), '@', 1) and auth_id is null;
  return new;
end $$;
drop trigger if exists al_crear_auth on auth.users;
create trigger al_crear_auth after insert on auth.users for each row execute function public.vincular_auth();

insert into usuarios (usuario, nombre, rol, nivel) values ('tom', 'Tom', 'admin', 'N1'), ('yuval', 'Yuval', 'admin', 'N1');

-- Liga usuarios de Auth que se hayan creado antes de correr este archivo
update usuarios u set auth_id = au.id
from auth.users au
where u.usuario = split_part(lower(au.email), '@', 1) and u.auth_id is null;

-- Funciones creadas después de los grants de arriba
grant execute on all functions in schema public to authenticated;

revoke all on function calcular_comisiones(date, date) from public, anon, authenticated;
