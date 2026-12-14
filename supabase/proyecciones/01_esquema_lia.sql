-- =====================================================================
--  MODELO DE INVENTARIO Y PEDIDOS  —  Supabase / PostgreSQL
--  Traslado del archivo "Consolidacion_Inventario_MasterPOS" a base de datos.
--
--  Cómo usarlo: Supabase → SQL Editor → pegar TODO este archivo → Run.
--  Después correr 02_datos_iniciales.sql (carga lo que hoy está en el Excel).
--
--  Todo vive en el esquema "inventario" para no chocar con las tablas que
--  ya tenga la plataforma de punto de venta.
-- =====================================================================

create schema if not exists inventario;
set search_path = inventario, public;

-- ---------------------------------------------------------------------
-- 1. CATÁLOGOS
-- ---------------------------------------------------------------------

-- Sucursales y ubicaciones. El nombre es la llave: la plataforma debe
-- mandar EXACTAMENTE este texto (o el código) en cada venta.
create table if not exists sucursales (
  nombre            text primary key,
  codigo            text unique,                 -- opcional: código corto que use la plataforma
  tipo              text not null default 'tienda'
                    check (tipo in ('tienda','storage','franquicias')),
  cuenta_en_modelo  boolean not null default true,  -- Bodega para franquicias = false
  comparable        boolean not null default false, -- tiendas con 2024 y 2025 completos (índice de temporada)
  activa            boolean not null default true
);

-- Marcas y su nivel de riesgo (antes: fórmula de Datos_Marcas columna E).
create table if not exists marcas (
  nombre         text primary key,
  nivel_riesgo   text not null default 'Normal — alerta completa'
);

create table if not exists productos (
  sku              text primary key check (sku ~ '^[0-9]{8,14}$'),  -- 8 dígitos (o código de barras), SIEMPRE como texto
  nombre           text not null,
  marca            text references marcas(nombre) on update cascade,
  tipo_surtido     text check (tipo_surtido in ('Bodega','Bodega (importación directa)',
                                                'Lo surte el proveedor','Directo a sucursal')),
  costo_unitario   numeric(12,2),
  en_lista_tom     boolean not null default false,
  activo           boolean not null default true,
  creado_en        timestamptz not null default now()
);

-- Parámetros del modelo (una sola fila, igual que la hoja Parámetros).
create table if not exists parametros (
  id                       int primary key default 1 check (id = 1),
  ventana_modo             text not null default 'fija' check (ventana_modo in ('fija','movil')),
  ventana_inicio           date,          -- modo fija
  ventana_fin              date,          -- modo fija
  ventana_movil_semanas    int  not null default 26,   -- modo movil: últimas N semanas hasta hoy
  umbral_riesgo_sem        numeric not null default 4,
  umbral_sobrestock_sem    numeric not null default 26,
  demanda_minima_sem       numeric not null default 0.25,
  surtido_min_sem          numeric not null default 2.1,
  surtido_max_sem          numeric not null default 2.9,  -- el que usa el modelo
  cobertura_objetivo_sem   numeric not null default 8,
  mes_planeacion           int check (mes_planeacion between 1 and 12), -- null = mes actual
  indice_alta              numeric not null default 1.1,
  indice_baja              numeric not null default 0.9,
  semanas_traspaso_origen  numeric not null default 8,    -- Plan ahogados: lo que se queda en origen
  actualizado_en           timestamptz not null default now()
);
insert into parametros (id) values (1) on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. MOVIMIENTOS (cada venta / tester / entrada / traspaso)
--    Aquí escribe la plataforma de Vercel a partir de 2027.
-- ---------------------------------------------------------------------
create table if not exists movimientos (
  id               bigint generated always as identity primary key,
  fecha            date not null,
  periodo_inicio   date,            -- solo para datos históricos que vienen sumados (rango)
  sucursal         text not null references sucursales(nombre) on update cascade,
  sku              text not null references productos(sku)   on update cascade,
  tipo             text not null check (tipo in (
                     'venta','tester','regalo','devolucion',
                     'entrada_pedido','traspaso_salida','traspaso_entrada','ajuste')),
  cantidad         numeric(12,2) not null,   -- siempre positiva, salvo 'ajuste' (+/-)
  importe_sin_iva  numeric(14,2),
  ticket           text,            -- folio de la venta en la plataforma
  linea            int not null default 1,
  origen           text not null default 'plataforma'
                   check (origen in ('plataforma','masterpos','masterpos_agregado','manual')),
  pedido_linea_id  bigint,
  creado_en        timestamptz not null default now(),
  constraint cantidad_positiva check (tipo = 'ajuste' or cantidad > 0),
  constraint periodo_valido   check (periodo_inicio is null or periodo_inicio <= fecha)
);
-- Evita contar dos veces la misma venta si se importa de nuevo.
create unique index if not exists movimientos_sin_duplicar
  on movimientos (origen, ticket, sku, tipo, linea) where ticket is not null;
create index if not exists movimientos_fecha   on movimientos (fecha);
create index if not exists movimientos_sku_suc on movimientos (sku, sucursal);

-- Signo de cada tipo de movimiento sobre el stock.
create or replace function signo_stock(p_tipo text) returns int
language sql immutable set search_path = inventario, public as $$
  select case p_tipo
    when 'venta' then -1 when 'tester' then -1 when 'regalo' then -1
    when 'traspaso_salida' then -1
    when 'devolucion' then 1 when 'entrada_pedido' then 1 when 'traspaso_entrada' then 1
    when 'ajuste' then 1 else 0 end
$$;

-- ---------------------------------------------------------------------
-- 3. INVENTARIO: conteos (fotos) + movimientos posteriores = stock actual
-- ---------------------------------------------------------------------
create table if not exists inventario_conteos (
  fecha_corte   date not null,
  sucursal      text not null references sucursales(nombre) on update cascade,
  sku           text not null references productos(sku) on update cascade,
  stock         numeric(12,2) not null,
  origen        text not null default 'masterpos',
  primary key (fecha_corte, sucursal, sku)
);

-- Inventario que reporta el proveedor Celestolite.
create table if not exists inventario_proveedor (
  fecha_corte        date not null,
  codigo_proveedor   text not null,
  descripcion        text,
  nombre_masterpos   text,
  sku                text references productos(sku) on update cascade,
  disponible         numeric(12,2) not null default 0,
  primary key (fecha_corte, codigo_proveedor)
);

-- ---------------------------------------------------------------------
-- 4. PEDIDOS DE MERCANCÍA
-- ---------------------------------------------------------------------
create table if not exists pedidos (
  id                 bigint generated always as identity primary key,
  folio              text unique,
  proveedor          text,
  destino            text not null default 'Storage' references sucursales(nombre) on update cascade,
  fecha_pedido       date not null default current_date,
  fecha_estimada     date,
  estatus            text not null default 'borrador'
                     check (estatus in ('borrador','enviado','recibido_parcial','recibido','cancelado')),
  notas              text,
  creado_en          timestamptz not null default now()
);

create table if not exists pedido_lineas (
  id                 bigint generated always as identity primary key,
  pedido_id          bigint not null references pedidos(id) on delete cascade,
  sku                text not null references productos(sku) on update cascade,
  cantidad_pedida    numeric(12,2) not null check (cantidad_pedida > 0),
  cantidad_recibida  numeric(12,2) not null default 0 check (cantidad_recibida >= 0),
  costo_unitario     numeric(12,2),
  unique (pedido_id, sku)
);

alter table movimientos
  drop constraint if exists movimientos_pedido_linea_fk,
  add constraint movimientos_pedido_linea_fk
  foreign key (pedido_linea_id) references pedido_lineas(id) on delete set null;

-- ---------------------------------------------------------------------
-- 5. TEMPORADAS Y METAS
-- ---------------------------------------------------------------------
create table if not exists temporadas_historico (
  mes                    int primary key check (mes between 1 and 12),
  venta_2024_comparables numeric(14,2),
  venta_2025_comparables numeric(14,2),
  venta_empresa_2024     numeric(14,2),
  venta_empresa_2025     numeric(14,2)
);

create table if not exists metas (
  anio       int  not null,
  mes        int  not null check (mes between 1 and 12),
  sucursal   text not null references sucursales(nombre) on update cascade,
  meta       numeric(14,2) not null,
  metodo     text,
  primary key (anio, mes, sucursal)
);

-- Venta mensual neta (sin IVA) que NO viene de movimientos: histórico de MasterPOS.
create table if not exists ventas_mensuales_historicas (
  anio       int  not null,
  mes        int  not null check (mes between 1 and 12),
  sucursal   text not null references sucursales(nombre) on update cascade,
  venta      numeric(14,2) not null,
  fuente     text default 'MasterPOS Sales Summary',
  primary key (anio, mes, sucursal)
);

-- ---------------------------------------------------------------------
-- 6. IMPORTACIÓN SEGURA DESDE LA PLATAFORMA
--    La plataforma (o un CSV) escribe en "importacion_movimientos".
--    procesar_importacion() valida fila por fila; lo bueno pasa a
--    movimientos y lo malo queda marcado con el motivo. Nada se pierde
--    y nada entra con error.
-- ---------------------------------------------------------------------
create table if not exists importacion_movimientos (
  id               bigint generated always as identity primary key,
  lote             text not null default to_char(now(),'YYYYMMDD-HH24MISS'),
  fecha            text,
  sucursal         text,
  sku              text,
  tipo             text default 'venta',
  cantidad         text,
  importe_sin_iva  text,
  ticket           text,
  linea            text,
  estado           text not null default 'pendiente' check (estado in ('pendiente','ok','error','duplicado')),
  error            text,
  recibido_en      timestamptz not null default now()
);

create or replace function procesar_importacion(p_lote text default null)
returns table (lote text, ok int, con_error int, duplicados int)
language plpgsql set search_path = inventario, public as $$
declare
  r record; v_fecha date; v_suc text; v_sku text; v_cant numeric; v_imp numeric; v_err text;
begin
  for r in select * from importacion_movimientos i
           where i.estado = 'pendiente' and (p_lote is null or i.lote = p_lote)
           order by i.id loop
    v_err := null; v_fecha := null; v_cant := null; v_imp := null;

    -- SKU: quita espacios y repone ceros a la izquierda ("74" -> "00000074")
    v_sku := nullif(regexp_replace(coalesce(r.sku,''), '\s', '', 'g'), '');
    if v_sku ~ '^[0-9]{1,8}$' then v_sku := lpad(v_sku, 8, '0'); end if;
    -- Sucursal: acepta el nombre exacto o el código, sin importar mayúsculas/acentos
    select s.nombre into v_suc from sucursales s
     where lower(unaccent_simple(s.nombre)) = lower(unaccent_simple(trim(r.sucursal)))
        or lower(s.codigo) = lower(trim(r.sucursal))
     limit 1;

    begin v_fecha := r.fecha::date; exception when others then v_err := 'Fecha inválida: '||coalesce(r.fecha,'(vacía)'); end;
    if v_err is null then
      begin v_cant := replace(r.cantidad, ',', '')::numeric; exception when others then v_err := 'Cantidad inválida: '||coalesce(r.cantidad,'(vacía)'); end;
    end if;
    if v_err is null and nullif(trim(r.importe_sin_iva),'') is not null then
      begin v_imp := replace(replace(r.importe_sin_iva, ',', ''), '$', '')::numeric;
      exception when others then v_err := 'Importe inválido: '||r.importe_sin_iva; end;
    end if;
    if v_err is null and v_suc is null then v_err := 'Sucursal no existe: '||coalesce(r.sucursal,'(vacía)'); end if;
    if v_err is null and (v_sku is null or not exists (select 1 from productos p where p.sku = v_sku)) then
      v_err := 'SKU no existe en el catálogo: '||coalesce(r.sku,'(vacío)'); end if;
    if v_err is null and coalesce(r.tipo,'venta') not in
       ('venta','tester','regalo','devolucion','entrada_pedido','traspaso_salida','traspaso_entrada','ajuste') then
      v_err := 'Tipo de movimiento inválido: '||r.tipo; end if;
    if v_err is null and coalesce(r.tipo,'venta') <> 'ajuste' and v_cant <= 0 then
      v_err := 'La cantidad debe ser mayor a 0'; end if;
    if v_err is null and v_fecha > current_date then v_err := 'Fecha en el futuro: '||v_fecha; end if;

    if v_err is not null then
      update importacion_movimientos set estado = 'error', error = v_err where id = r.id;
      continue;
    end if;

    begin
      insert into movimientos (fecha, sucursal, sku, tipo, cantidad, importe_sin_iva, ticket, linea, origen)
      values (v_fecha, v_suc, v_sku, coalesce(r.tipo,'venta'), v_cant, v_imp,
              nullif(trim(r.ticket),''), coalesce(nullif(r.linea,'')::int, 1), 'plataforma');
      update importacion_movimientos set estado = 'ok', error = null where id = r.id;
    exception when unique_violation then
      update importacion_movimientos set estado = 'duplicado', error = 'Ese ticket/SKU ya estaba registrado' where id = r.id;
    when others then
      update importacion_movimientos set estado = 'error', error = 'No se pudo registrar: '||sqlerrm where id = r.id;
    end;
  end loop;

  return query
    select i.lote,
           count(*) filter (where i.estado='ok')::int,
           count(*) filter (where i.estado='error')::int,
           count(*) filter (where i.estado='duplicado')::int
      from importacion_movimientos i
     where (p_lote is null or i.lote = p_lote)
     group by i.lote order by i.lote;
end $$;

-- Quita acentos sin depender de la extensión unaccent.
create or replace function unaccent_simple(t text) returns text
language sql immutable set search_path = inventario, public as $$
  select translate(coalesce(t,''), 'áéíóúÁÉÍÓÚüÜñÑ', 'aeiouAEIOUuUnN')
$$;

-- ---------------------------------------------------------------------
-- 7. PEDIDOS: recibir mercancía (genera la entrada a inventario)
-- ---------------------------------------------------------------------
create or replace function recibir_pedido_linea(p_linea_id bigint, p_cantidad numeric, p_fecha date default current_date)
returns void language plpgsql set search_path = inventario, public as $$
declare l record; v_destino text;
begin
  select pl.*, p.destino, p.estatus into l
    from pedido_lineas pl join pedidos p on p.id = pl.pedido_id where pl.id = p_linea_id for update;
  if not found then raise exception 'La línea de pedido % no existe', p_linea_id; end if;
  if l.estatus in ('cancelado','borrador') then raise exception 'El pedido está en %; primero márcalo como enviado', l.estatus; end if;
  if p_cantidad <= 0 then raise exception 'La cantidad recibida debe ser mayor a 0'; end if;

  update pedido_lineas set cantidad_recibida = cantidad_recibida + p_cantidad where id = p_linea_id;
  insert into movimientos (fecha, sucursal, sku, tipo, cantidad, importe_sin_iva, origen, pedido_linea_id)
  values (p_fecha, l.destino, l.sku, 'entrada_pedido', p_cantidad, null, 'manual', p_linea_id);

  update pedidos p set estatus = case
      when not exists (select 1 from pedido_lineas x where x.pedido_id = p.id and x.cantidad_recibida < x.cantidad_pedida)
      then 'recibido' else 'recibido_parcial' end
   where p.id = l.pedido_id;
end $$;

-- Crea un pedido en borrador con todo lo que hoy el modelo sugiere pedir.
create or replace function crear_pedido_sugerido(p_proveedor text default null, p_marca text default null)
returns bigint language plpgsql set search_path = inventario, public as $$
declare v_id bigint;
begin
  insert into pedidos (folio, proveedor, estatus, fecha_estimada, notas)
  values ('PED-'||to_char(now(),'YYYYMMDD-HH24MISS'), coalesce(p_proveedor, p_marca), 'borrador',
          current_date + ceil((select surtido_max_sem from parametros) * 7)::int,
          'Generado desde el pedido sugerido del modelo')
  returning id into v_id;

  insert into pedido_lineas (pedido_id, sku, cantidad_pedida, costo_unitario)
  select v_id, b.sku, b.pedido_sugerido, b.costo_unitario
    from v_bodega_colchon b
   where b.pedido_sugerido > 0
     and (p_marca is null or b.marca = p_marca);

  if not exists (select 1 from pedido_lineas where pedido_id = v_id) then
    delete from pedidos where id = v_id;
    raise exception 'No hay nada que pedir con esos filtros';
  end if;
  return v_id;
end $$;

-- =====================================================================
-- 8. VISTAS (las "hojas" del Excel, se recalculan solas)
-- =====================================================================

-- Ventana de análisis vigente
create or replace view v_ventana as
select
  case when p.ventana_modo = 'movil' then current_date - (p.ventana_movil_semanas*7 - 1) else p.ventana_inicio end as inicio,
  case when p.ventana_modo = 'movil' then current_date else p.ventana_fin end as fin,
  p.*
from parametros p;

create or replace view v_parametros_calc as
select v.*,
       ((v.fin - v.inicio + 1)::numeric / 7) as semanas_ventana,
       coalesce(v.mes_planeacion, extract(month from current_date)::int) as mes_plan
from v_ventana v;

-- Índice de temporada por mes (hoja Temporadas)
create or replace view v_temporadas as
with base as (
  select t.*,
         t.venta_2024_comparables / nullif(avg(t.venta_2024_comparables) over (),0) as indice_2024,
         t.venta_2025_comparables / nullif(avg(t.venta_2025_comparables) over (),0) as indice_2025
  from temporadas_historico t
)
select b.mes,
       (array['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto',
              'Septiembre','Octubre','Noviembre','Diciembre'])[b.mes] as nombre,
       b.venta_2024_comparables, b.venta_2025_comparables,
       round(b.indice_2024,4) as indice_2024, round(b.indice_2025,4) as indice_2025,
       round((b.indice_2024 + b.indice_2025)/2, 4) as indice_promedio,
       case when (b.indice_2024 + b.indice_2025)/2 >= p.indice_alta then 'ALTA'
            when (b.indice_2024 + b.indice_2025)/2 <= p.indice_baja then 'BAJA'
            else 'Normal' end as temporada,
       b.venta_empresa_2024, b.venta_empresa_2025,
       coalesce(b.venta_empresa_2025 / nullif(b.venta_empresa_2024,0) - 1, 0) as variacion_25_vs_24
from base b cross join parametros p;

-- Factor que se aplica al pedido: el más alto entre el mes de planeación y el siguiente
create or replace view v_factor_temporada as
select p.mes_plan,
       greatest(coalesce((select indice_promedio from v_temporadas where mes = p.mes_plan),1),
                coalesce((select indice_promedio from v_temporadas where mes = p.mes_plan % 12 + 1),1)) as factor
from v_parametros_calc p;

-- Movimientos que caen dentro de la ventana.
-- Los históricos que vienen sumados en un rango (ej. 1-jun a 23-nov) se
-- prorratean por días: si solo la mitad del rango cae en la ventana,
-- cuenta la mitad. Con la ventana fija del Excel cuentan completos.
create or replace view v_movimientos_ventana as
select m.*,
       m.cantidad * f.factor                    as cantidad_ventana,
       m.importe_sin_iva * f.factor             as importe_ventana
from movimientos m
cross join v_parametros_calc p
cross join lateral (
  select case when m.periodo_inicio is null then 1::numeric
              else (least(m.fecha, p.fin) - greatest(m.periodo_inicio, p.inicio) + 1)::numeric
                   / (m.fecha - m.periodo_inicio + 1) end as factor
) f
where m.fecha >= p.inicio and coalesce(m.periodo_inicio, m.fecha) <= p.fin
  and f.factor > 0;

-- Stock actual = último conteo de cada SKU-ubicación + movimientos posteriores
create or replace view v_stock_actual as
with ultimo as (
  select distinct on (sucursal, sku) sucursal, sku, fecha_corte, stock
  from inventario_conteos order by sucursal, sku, fecha_corte desc
),
llaves as (
  select sucursal, sku from ultimo
  union select sucursal, sku from movimientos where origen <> 'masterpos_agregado'
)
select k.sucursal, k.sku,
       coalesce(u.stock,0) + coalesce((
         select sum(signo_stock(m.tipo) * m.cantidad) from movimientos m
          where m.sucursal = k.sucursal and m.sku = k.sku
            and m.origen <> 'masterpos_agregado'          -- ya estaban dentro del conteo
            and m.fecha > coalesce(u.fecha_corte, date '1900-01-01')), 0) as stock,
       u.fecha_corte as ultimo_conteo
from llaves k left join ultimo u using (sucursal, sku);

-- Último inventario reportado por el proveedor
create or replace view v_proveedor_disponible as
select sku, sum(disponible) as disponible, max(fecha_corte) as fecha_corte
from inventario_proveedor
where fecha_corte = (select max(fecha_corte) from inventario_proveedor) and sku is not null
group by sku;

-- Nivel de riesgo por producto (antes Datos_Marcas col. E)
create or replace view v_riesgo_producto as
select p.sku, p.nombre, p.marca, p.tipo_surtido,
       case when p.tipo_surtido = 'Directo a sucursal' then 'Sin colchón — surtido directo a sucursal'
            when p.marca = 'Celestolite' then 'Bajo — el proveedor resuelve con sustituto'
            when p.marca = 'Gratiae'     then 'Alto — importación directa, sin sustituto'
            else coalesce(m.nivel_riesgo, 'Normal — alerta completa') end as nivel_riesgo
from productos p left join marcas m on m.nombre = p.marca;

-- ---------------------------------------------------------------------
-- Hoja "Detalle SKU-Sucursal"
-- ---------------------------------------------------------------------
create or replace view v_detalle_sku_sucursal as
with mov as (
  select sku, sucursal,
         sum(cantidad_ventana) filter (where tipo = 'venta')      as vendidas,
         sum(cantidad_ventana) filter (where tipo = 'devolucion') as devueltas,
         sum(cantidad_ventana) filter (where tipo in ('tester','regalo')) as testers
  from v_movimientos_ventana group by sku, sucursal
),
llaves as (
  select sku, sucursal from mov
  union
  select s.sku, s.sucursal from v_stock_actual s join sucursales u on u.nombre = s.sucursal
   where u.tipo = 'tienda' and s.stock <> 0
),
calc as (
  select k.sku, p.nombre as producto, k.sucursal,
         coalesce(m.vendidas,0) - coalesce(m.devueltas,0) as unidades_vendidas,
         coalesce(m.testers,0) as testers,
         (coalesce(m.vendidas,0) - coalesce(m.devueltas,0) + coalesce(m.testers,0)) / pc.semanas_ventana as demanda_semanal,
         coalesce(s.stock,0) as stock_piso,
         r.nivel_riesgo, pc.umbral_riesgo_sem, pc.umbral_sobrestock_sem, pc.demanda_minima_sem
  from llaves k
  join sucursales u on u.nombre = k.sucursal and u.tipo = 'tienda'
  join productos p on p.sku = k.sku
  left join mov m on m.sku = k.sku and m.sucursal = k.sucursal
  left join v_stock_actual s on s.sku = k.sku and s.sucursal = k.sucursal
  left join v_riesgo_producto r on r.sku = k.sku
  cross join v_parametros_calc pc
),
est as (
  select c.*,
         case when c.demanda_semanal = 0 then null else c.stock_piso / c.demanda_semanal end as semanas_cobertura,
         case when c.demanda_semanal = 0 and c.stock_piso = 0 then '-'
              when c.demanda_semanal = 0 then 'Sin rotación'
              when c.demanda_semanal < c.demanda_minima_sem then
                   case when c.stock_piso = 0 then 'Esporádico sin stock' else 'Esporádico' end
              when c.stock_piso = 0 then 'SIN STOCK'
              when c.stock_piso / c.demanda_semanal < c.umbral_riesgo_sem then 'Riesgo'
              when c.stock_piso / c.demanda_semanal > c.umbral_sobrestock_sem then 'Sobrestock'
              else 'OK' end as estatus
  from calc c
)
select sku, producto, sucursal, unidades_vendidas, testers,
       round(demanda_semanal, 3) as demanda_semanal, stock_piso,
       round(semanas_cobertura, 1) as semanas_cobertura, estatus, nivel_riesgo,
       case when estatus in ('SIN STOCK','Riesgo') then
              case when left(nivel_riesgo,4) = 'Alto' then 'ALTA — atender ya'
                   when left(nivel_riesgo,4) = 'Bajo' then 'Baja — el proveedor la resuelve'
                   when left(nivel_riesgo,11) = 'Sin colchón' then 'N/A — surtido directo a sucursal'
                   else 'Normal' end
            else '-' end as prioridad
from est;

-- ---------------------------------------------------------------------
-- Hoja "Bodega y colchón" (pedido sugerido)
-- ---------------------------------------------------------------------
create or replace view v_bodega_colchon as
with stock as (
  select s.sku,
         sum(s.stock) filter (where u.tipo = 'tienda')      as stock_tiendas,
         sum(s.stock) filter (where u.tipo = 'storage')     as storage,
         sum(s.stock) filter (where u.tipo = 'franquicias') as bodega_franquicias
  from v_stock_actual s join sucursales u on u.nombre = s.sucursal group by s.sku
),
dem as (
  select sku,
         sum(case when tipo = 'devolucion' then -cantidad_ventana else cantidad_ventana end)
           filter (where tipo in ('venta','devolucion','tester','regalo')) as unidades,
         sum(case when tipo = 'devolucion' then -coalesce(importe_ventana,0) else coalesce(importe_ventana,0) end)
           filter (where tipo in ('venta','devolucion')) as venta_importe
  from v_movimientos_ventana group by sku
),
transito as (
  select pl.sku, sum(pl.cantidad_pedida - pl.cantidad_recibida) as en_transito
  from pedido_lineas pl join pedidos p on p.id = pl.pedido_id
  where p.estatus in ('enviado','recibido_parcial') group by pl.sku
),
base as (
  select p.sku, p.nombre as producto, p.marca, r.nivel_riesgo, p.en_lista_tom,
         coalesce(s.stock_tiendas,0) as stock_tiendas,
         coalesce(s.storage,0) as storage,
         coalesce(s.bodega_franquicias,0) as bodega_franquicias,
         coalesce(s.stock_tiendas,0) + coalesce(s.storage,0) as stock_disponible,
         coalesce(d.unidades,0) / pc.semanas_ventana as demanda_semanal,
         pc.surtido_max_sem as tiempo_importacion_sem,
         coalesce(d.unidades,0) / pc.semanas_ventana * ft.factor as demanda_ajustada,
         case when p.marca = 'Celestolite' then coalesce(pv.disponible,0) end as proveedor_disponible,
         coalesce(t.en_transito,0) as en_transito,
         coalesce(p.costo_unitario,0) as costo_unitario,
         coalesce(d.venta_importe,0) as venta_ventana,
         pc.umbral_riesgo_sem, pc.cobertura_objetivo_sem, pc.demanda_minima_sem
  from productos p
  left join stock s on s.sku = p.sku
  left join dem d on d.sku = p.sku
  left join transito t on t.sku = p.sku
  left join v_proveedor_disponible pv on pv.sku = p.sku
  left join v_riesgo_producto r on r.sku = p.sku
  cross join v_parametros_calc pc cross join v_factor_temporada ft
  where p.activo
),
c1 as (
  select b.*,
         case when left(b.nivel_riesgo,11) = 'Sin colchón' then 0
              else ceil(b.demanda_ajustada * b.tiempo_importacion_sem) end as colchon_min
  from base b
),
c2 as (
  select c.*,
         c.colchon_min + ceil(c.demanda_ajustada * c.umbral_riesgo_sem) as punto_reorden
  from c1 c
),
c3 as (
  select c.*, c.punto_reorden + ceil(c.demanda_ajustada * c.cobertura_objetivo_sem) as stock_maximo
  from c2 c
),
c4 as (
  select c.*,
         case when c.demanda_semanal = 0 then null
              else (c.stock_disponible + coalesce(c.proveedor_disponible,0)) / c.demanda_semanal end as semanas_cobertura,
         c.storage + coalesce(c.proveedor_disponible,0) - c.colchon_min as storage_vs_colchon,
         case when c.stock_disponible + c.en_transito + coalesce(c.proveedor_disponible,0) <= c.punto_reorden
              then greatest(0, c.stock_maximo - c.stock_disponible - c.en_transito) else 0 end as pedido_sugerido,
         greatest(0, c.stock_disponible - c.stock_maximo) as excedente
  from c3 c
)
select sku, producto, marca, nivel_riesgo, en_lista_tom,
       stock_tiendas, storage, bodega_franquicias, stock_disponible,
       round(demanda_semanal,3) as demanda_semanal,
       round(semanas_cobertura,1) as semanas_cobertura,
       tiempo_importacion_sem,
       round(demanda_ajustada,3) as demanda_ajustada,
       colchon_min, storage_vs_colchon, en_transito, punto_reorden, stock_maximo,
       pedido_sugerido, excedente, costo_unitario,
       stock_disponible * costo_unitario as valor_inventario,
       excedente * costo_unitario as valor_excedente,
       pedido_sugerido * costo_unitario as valor_pedido,
       proveedor_disponible, round(venta_ventana,2) as venta_ventana,
       case when left(nivel_riesgo,11) = 'Sin colchón' then 'Sin colchón — surtido directo a sucursal'
            when excedente > 0 then 'Excedente: no pedir / mover o promocionar'
            when demanda_semanal < demanda_minima_sem then 'Venta esporádica: no pedir, revisar'
            when stock_disponible + en_transito + coalesce(proveedor_disponible,0) <= punto_reorden then
                 case when marca = 'Celestolite' then
                        case when coalesce(proveedor_disponible,0) = 0
                             then 'Pedir al proveedor: no tiene stock, pedir sustituto (riesgo bajo)'
                             else 'Pedir al proveedor (riesgo bajo: tiene sustituto)' end
                      else 'PEDIR YA' end
            when storage_vs_colchon < 0 then
                 case when marca = 'Celestolite' then 'Proveedor con poco stock: vigilar'
                      else 'Bajo colchón en Storage: vigilar' end
            else 'OK' end as accion
from c4;

-- ---------------------------------------------------------------------
-- Hoja "Top SKUs" (Pareto de venta)
-- ---------------------------------------------------------------------
create or replace view v_top_skus as
with t as (
  select sku, producto, marca, nivel_riesgo, en_lista_tom, venta_ventana,
         demanda_semanal
  from v_bodega_colchon where venta_ventana > 0
)
select row_number() over (order by venta_ventana desc) as posicion,
       t.*,
       venta_ventana / sum(venta_ventana) over () as pct_venta,
       sum(venta_ventana) over (order by venta_ventana desc rows unbounded preceding)
         / sum(venta_ventana) over () as pct_acumulado
from t;

-- ---------------------------------------------------------------------
-- Hoja "Plan ahogados": traspasos sugeridos entre sucursales
-- Se deja en origen lo que vende en N semanas (8) y se manda a la que
-- más vende, solo si Storage no alcanza para resurtirla.
-- ---------------------------------------------------------------------
create or replace view v_traspasos_sugeridos as
with d as (
  select * from v_detalle_sku_sucursal
),
origen as (
  select d.sku, d.producto, d.sucursal as de_sucursal, d.stock_piso as stock_origen,
         d.demanda_semanal as demanda_origen,
         d.stock_piso - ceil(d.demanda_semanal * p.semanas_traspaso_origen) as sobrante
  from d cross join parametros p
  where d.stock_piso > 0 and (d.estatus in ('Sin rotación','Sobrestock','Esporádico'))
),
destino as (
  select distinct on (d.sku) d.sku, d.sucursal as a_sucursal, d.stock_piso as stock_destino,
         d.demanda_semanal as demanda_destino,
         greatest(0, ceil(d.demanda_semanal * p.semanas_traspaso_origen) - d.stock_piso) as faltante
  from d cross join parametros p
  where d.demanda_semanal >= p.demanda_minima_sem
  order by d.sku, d.demanda_semanal desc
),
candidatos as (
  select o.*, t.a_sucursal, t.stock_destino, t.demanda_destino, t.faltante,
         coalesce(sum(o.sobrante) over (partition by o.sku order by o.sobrante desc, o.de_sucursal
                                        rows between unbounded preceding and 1 preceding), 0) as ya_cubierto
  from origen o
  join destino t on t.sku = o.sku and t.a_sucursal <> o.de_sucursal
  left join v_bodega_colchon b on b.sku = o.sku
  where o.sobrante > 0 and t.faltante > 0
    and coalesce(b.storage,0) < t.faltante      -- si Storage alcanza, se resurte de Storage
)
select c.sku, c.producto, c.de_sucursal, c.stock_origen, c.demanda_origen,
       c.a_sucursal, c.stock_destino, c.demanda_destino,
       least(c.sobrante, c.faltante - c.ya_cubierto) as piezas_a_mover,
       pr.costo_unitario,
       least(c.sobrante, c.faltante - c.ya_cubierto) * coalesce(pr.costo_unitario,0) as valor_movido
from candidatos c join productos pr on pr.sku = c.sku
where c.faltante - c.ya_cubierto > 0;

-- ---------------------------------------------------------------------
-- Proyección de demanda e inventario (12 meses)
-- Demanda base x índice de temporada de cada mes x semanas del mes.
-- ---------------------------------------------------------------------
create or replace view v_proyeccion_mensual as
with meses as (
  select generate_series(date_trunc('month', current_date)::date,
                         (date_trunc('month', current_date) + interval '11 months')::date,
                         interval '1 month')::date as mes_inicio
),
m as (
  select mes_inicio, extract(month from mes_inicio)::int as mes,
         ((mes_inicio + interval '1 month')::date - mes_inicio)::numeric / 7 as semanas_mes
  from meses
)
select b.sku, b.producto, b.marca, m.mes_inicio, m.mes,
       coalesce(t.indice_promedio,1) as indice_temporada,
       round(b.demanda_semanal * coalesce(t.indice_promedio,1) * m.semanas_mes, 1) as demanda_proyectada,
       round((b.demanda_semanal * coalesce(t.indice_promedio,1) * m.semanas_mes) * b.costo_unitario, 2) as costo_proyectado,
       round(b.stock_disponible + b.en_transito
             - sum(b.demanda_semanal * coalesce(t.indice_promedio,1) * m.semanas_mes)
               over (partition by b.sku order by m.mes_inicio rows unbounded preceding), 1) as stock_proyectado_fin_mes
from v_bodega_colchon b
cross join m
left join v_temporadas t on t.mes = m.mes
where b.demanda_semanal > 0;

-- Totales de la empresa por mes (piezas y costo de reponerlas)
create or replace view v_proyeccion_empresa as
select mes_inicio, mes, max(indice_temporada) as indice_temporada,
       round(sum(demanda_proyectada),0) as piezas, round(sum(costo_proyectado),2) as costo
from v_proyeccion_mensual group by mes_inicio, mes;

-- Mes en que cada SKU se quedaría en cero si no se pide nada
create or replace view v_proyeccion_quiebre as
select sku, producto, marca,
       min(mes_inicio) filter (where stock_proyectado_fin_mes <= 0) as mes_quiebre
from v_proyeccion_mensual group by sku, producto, marca;

-- ---------------------------------------------------------------------
-- Hoja "Metas": venta real (histórico + plataforma) vs meta
-- ---------------------------------------------------------------------
create or replace view v_venta_mensual as
select anio, mes, sucursal, sum(venta) as venta from (
  select anio, mes, sucursal, venta from ventas_mensuales_historicas
  union all
  select extract(year from fecha)::int, extract(month from fecha)::int, sucursal,
         sum(case when tipo = 'devolucion' then -importe_sin_iva else importe_sin_iva end)
  from movimientos
  where tipo in ('venta','devolucion') and origen = 'plataforma' and importe_sin_iva is not null
  group by 1,2,3
) x group by anio, mes, sucursal;

create or replace view v_cumplimiento_metas as
select m.anio, m.mes, m.sucursal, m.meta, v.venta,
       case when v.venta is null or m.meta = 0 then null else v.venta / m.meta end as cumplimiento,
       case when v.venta is null then null
            when v.venta / nullif(m.meta,0) >= 1 then 'verde'
            when v.venta / nullif(m.meta,0) >= 0.8 then 'amarillo' else 'rojo' end as semaforo
from metas m
left join v_venta_mensual v using (anio, mes, sucursal);

-- Genera metas de un año = promedio del mismo mes de los 2 años anteriores
-- (si solo hay un año, usa ese). Mismo método que Metas 2026.
create or replace function generar_metas(p_anio int) returns int
language plpgsql set search_path = inventario, public as $$
declare n int;
begin
  insert into metas (anio, mes, sucursal, meta, metodo)
  select p_anio, mes, sucursal, avg(venta),
         'Promedio '||string_agg(anio::text, ' y ' order by anio)
  from v_venta_mensual
  where anio in (p_anio - 1, p_anio - 2)
  group by mes, sucursal
  on conflict (anio, mes, sucursal) do update set meta = excluded.meta, metodo = excluded.metodo;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- "¿Todo cuadra?" — revisiones automáticas
-- ---------------------------------------------------------------------
create or replace view v_cuadre as
select 'Stock negativo' as revision, sucursal || ' · ' || sku as detalle, stock::text as valor
  from v_stock_actual where stock < 0
union all
select 'Producto sin costo', sku || ' · ' || nombre, null from productos where activo and costo_unitario is null
union all
select 'Producto sin marca', sku || ' · ' || nombre, null from productos where activo and marca is null
union all
select 'Venta sin importe', sucursal || ' · ' || sku || ' · ticket ' || coalesce(ticket,'-'), fecha::text
  from movimientos where tipo = 'venta' and origen = 'plataforma' and importe_sin_iva is null
union all
select 'Importación con error', 'lote ' || lote || ' · fila ' || id, error
  from importacion_movimientos where estado = 'error'
union all
select 'Pedido atrasado', folio || ' · ' || coalesce(proveedor,''), fecha_estimada::text
  from pedidos where estatus in ('enviado','recibido_parcial') and fecha_estimada < current_date
union all
select 'SKU del proveedor sin ligar', codigo_proveedor || ' · ' || coalesce(descripcion,''), null
  from inventario_proveedor
 where sku is null and coalesce(nombre_masterpos,'') <> 'DESCONTINUADO'
   and fecha_corte = (select max(fecha_corte) from inventario_proveedor);

-- Resumen para el tablero principal
create or replace view v_resumen as
select
  (select count(*) from v_detalle_sku_sucursal where estatus = 'SIN STOCK')            as sku_sucursal_sin_stock,
  (select count(*) from v_detalle_sku_sucursal where estatus = 'Riesgo')               as sku_sucursal_en_riesgo,
  (select count(*) from v_detalle_sku_sucursal where prioridad = 'ALTA — atender ya')  as prioridad_alta,
  (select count(*) from v_bodega_colchon where pedido_sugerido > 0)                    as skus_por_pedir,
  (select coalesce(sum(valor_pedido),0) from v_bodega_colchon)                         as valor_pedido_sugerido,
  (select coalesce(sum(valor_inventario),0) from v_bodega_colchon)                     as valor_inventario,
  (select coalesce(sum(valor_excedente),0) from v_bodega_colchon)                      as valor_excedente,
  (select count(*) from v_cuadre)                                                      as alertas_cuadre,
  (select inicio from v_parametros_calc) as ventana_inicio,
  (select fin from v_parametros_calc)    as ventana_fin,
  (select factor from v_factor_temporada) as factor_temporada;

-- ---------------------------------------------------------------------
-- 9. SEGURIDAD: nadie de fuera lee ni escribe. La app de Vercel entra
--    desde el servidor con la llave "service_role" (nunca en el navegador).
-- ---------------------------------------------------------------------
do $$ declare t text;
begin
  foreach t in array array['sucursales','marcas','productos','parametros','movimientos',
    'inventario_conteos','inventario_proveedor','pedidos','pedido_lineas','temporadas_historico',
    'metas','ventas_mensuales_historicas','importacion_movimientos'] loop
    execute format('alter table inventario.%I enable row level security', t);
  end loop;
end $$;

-- Las vistas respetan los permisos de quien consulta (Postgres 15+).
do $$ declare v text;
begin
  for v in select table_name from information_schema.views where table_schema = 'inventario' loop
    begin
      execute format('alter view inventario.%I set (security_invoker = true)', v);
    exception when others then null;
    end;
  end loop;
end $$;

revoke all on schema inventario from anon, authenticated;
grant usage on schema inventario to service_role;
grant all on all tables in schema inventario to service_role;
grant all on all sequences in schema inventario to service_role;
grant execute on all functions in schema inventario to service_role;
