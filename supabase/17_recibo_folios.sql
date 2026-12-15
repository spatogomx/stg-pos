-- 15-dic-2026: recibo nuevo (datos por sucursal) y número de ticket 1-150126-11
alter table ubicaciones add column if not exists codigo_ticket int;
alter table ubicaciones add column if not exists direccion text;
alter table ubicaciones add column if not exists redes text;
alter table ubicaciones add column if not exists correo text;
alter table ubicaciones add column if not exists telefono_sc text;

-- Datos tomados de los recibos de MasterPOS de cada sucursal
update ubicaciones u set codigo_ticket = d.cod, direccion = d.dir, redes = d.redes, correo = d.correo, telefono_sc = d.tel
from (values
  (2,  1, 'Avenida Sor Juana Inés de La Cruz 280, San Lorenzo Industrial, 54033 Tlalnepantla, Méx.', 'Insta: @gratiaemx', 'hola@spatogomx.com', '55-3245-1147'),
  (10, 2, 'Cto Centro Comercial 2251, Cd. Satélite, 53100 Naucalpan de Juárez, Méx.', 'FB: Deep Sea Cosmetics - Mexico · Insta: @deepseacosmeticsmx', 'info@deepseacosmetics.mx', '55-5430-8863'),
  (13, 3, 'Perif. Blvd. Manuel Ávila Camacho 5, Lomas de Sotelo, 53390 Naucalpan de Juárez, Méx.', 'FB: Celestolite - Mexico · Insta: @celestolite.mexico', 'hola@spatogomx.com', '55-3245-1147'),
  (9,  4, 'Colector 13 280, Magdalena de las Salinas, 07760, Ciudad de México.', 'FB: Deep Sea Cosmetics - Mexico · Insta: @deepseacosmeticsmx', 'info@deepseacosmetics.mx', '55-3245-1147'),
  (25, 5, 'Colector 13 280, Magdalena de las Salinas, 07760, Ciudad de México.', 'Insta: @celestolite.mex', 'hola@spatogomx.com', '55-3245-1147'),
  (21, 6, 'Av. Ingeniero Eduardo Molina #6730, Col. Granjas Modernas, Alc. Gustavo A. Madero, CDMX, CP 07460', 'Insta: @callyssee.mx', 'info@deepseacosmetics.mx', '55-3245-1147'),
  (7,  7, 'Avenida Cuauhtémoc 462, Piedad Narvarte, 03000 Benito Juárez, CDMX', 'FB: Celestolite - Mexico · Insta: @celestolite.mexico', 'hola@spatogomx.com', '55-3245-1147'),
  (24, 8, 'Vasco de Quiroga 3800, Santa Fe, Contadero, Cuajimalpa de Morelos, 05348 CDMX, Local #680', 'FB: Celestolite - Mexico · Insta: @celestolite.mexico', 'hola@spatogomx.com', '55-3245-1147'),
  (11, 9, 'Cto Centro Comercial 2251, Cd. Satélite, 53100 Naucalpan de Juárez, Méx. Planta Baja, Local R 390', 'FB: Spa To Go Cosmetics Mx · Insta: @spatogomex', 'hola@spatogomx.com', '55-3245-1147')
) as d(mp, cod, dir, redes, correo, tel)
where u.masterpos_id = d.mp;

insert into config (clave, valor) values ('url_terminos', to_jsonb('https://spatogomex.com/policies/privacy-policy'::text))
on conflict (clave) do nothing;

-- Consecutivo diario por sucursal
create table if not exists folios_diarios (ubicacion_id int references ubicaciones, dia date, n int not null default 0, primary key (ubicacion_id, dia));
alter table folios_diarios enable row level security;

-- Número de ticket: <código sucursal>-<DDMMAA>-1<consecutivo del día>. Ej. Tlalne, 15-ene-26, 1er ticket: 1-150126-11
create or replace function siguiente_folio(p_ubic int) returns text
language plpgsql security definer set search_path = public as $$
declare v_dia date := (now() at time zone 'America/Mexico_City')::date; v_n int; v_cod int; v_folio text;
begin
  select codigo_ticket into v_cod from ubicaciones where id = p_ubic;
  loop
    insert into folios_diarios (ubicacion_id, dia, n) values (p_ubic, v_dia, 1)
    on conflict (ubicacion_id, dia) do update set n = folios_diarios.n + 1
    returning n into v_n;
    v_folio := coalesce(v_cod::text, 'S' || p_ubic) || '-' || to_char(v_dia, 'DDMMYY') || '-1' || v_n;
    exit when not exists (select 1 from ventas where codigo = v_folio);
  end loop;
  return v_folio;
end $$;
revoke execute on function siguiente_folio(int) from public, anon, authenticated;

create or replace function registrar_venta(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ubic int := (p->>'ubicacion_id')::int;
  v_turno int; v_tipo tipo_venta := coalesce(p->>'tipo','venta')::tipo_venta;
  v_total numeric := 0; v_minimo numeric := 0; v_pagado numeric := 0; v_pct numeric := 0; v_nase int;
  v_id bigint; v_codigo text; it jsonb; pr record; v_min_ant numeric; comp record; v_costo numeric; v_aut_id bigint; v_aut_total numeric;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select id into v_turno from turnos where ubicacion_id = v_ubic and cerrado is null;
  if v_turno is null then raise exception 'Primero abre el día en esta sucursal'; end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'La venta no tiene productos'; end if;
  if length(trim(coalesce(p->>'comentarios',''))) < 3 then raise exception 'Los comentarios son obligatorios'; end if;

  -- Cada artículo puede ir a cualquier precio (incluso $0 de regalo); lo que importa es el mínimo GLOBAL
  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from productos where id = (it->>'producto_id')::int;
    if (it->>'precio_unitario')::numeric < 0 then raise exception 'Precio inválido en %', pr.nombre; end if;
    if (it->>'cantidad')::int < 1 then raise exception 'Cantidad inválida en %', pr.nombre; end if;
    v_total := v_total + (it->>'precio_unitario')::numeric * (it->>'cantidad')::int;
    v_minimo := v_minimo + pr.precio_minimo * (it->>'cantidad')::int;
  end loop;
  if v_total < v_minimo then
    -- Abajo del mínimo solo con autorización del gerente (pedida desde la caja)
    select id, (detalle->>'total')::numeric into v_aut_id, v_aut_total from autorizaciones where id = nullif(p->>'autorizacion_id','')::bigint and tipo = 'bajo_minimo'
       and estatus = 'aprobada' and usada_en is null and ubicacion_id = v_ubic;
    if v_aut_id is null then
      raise exception 'La venta está $% debajo del mínimo global', round(v_minimo - v_total, 2); end if;
    if v_total < v_aut_total - 0.01 then
      raise exception 'El total es menor al que autorizó el gerente ($%)', v_aut_total; end if;
  end if;

  -- Asesores: se pueden poner al cobrar o después (desde Recibos). Si vienen, deben sumar 100%.
  v_nase := jsonb_array_length(coalesce(p->'asesores','[]'));
  if v_nase > 0 then
    select coalesce(sum((a->>'porcentaje')::numeric),0) into v_pct from jsonb_array_elements(p->'asesores') a;
    if round(v_pct,2) <> 100 then raise exception 'El reparto entre asesores debe sumar 100%% (suma %)', v_pct; end if;
  end if;

  select coalesce(sum((x->>'monto')::numeric),0) into v_pagado from jsonb_array_elements(coalesce(p->'pagos','[]')) x;
  if v_tipo = 'venta' and v_pagado < v_total then
    raise exception 'Faltan $% por cobrar. Si el cliente deja anticipo, márcalo como apartado.', v_total - v_pagado; end if;
  if v_pagado > v_total then raise exception 'Se está cobrando más que el total'; end if;
  if v_tipo = 'apartado' then
    select (valor::text)::numeric into v_min_ant from config where clave = 'anticipo_minimo_pct';
    if v_pagado < round(v_total * v_min_ant / 100, 2) then
      raise exception 'El anticipo mínimo es % %% ($%)', v_min_ant, round(v_total * v_min_ant / 100, 2); end if;
  end if;

  v_codigo := siguiente_folio(v_ubic);
  insert into ventas (codigo, ubicacion_id, turno_id, cliente_id, cliente_nombre, tipo, estatus, total, comentarios)
  values (v_codigo, v_ubic, v_turno, nullif(p->>'cliente_id','')::int, p->>'cliente_nombre', v_tipo,
          (case when v_tipo = 'venta' then 'liquidada' else 'abierta' end)::estatus_venta, v_total, trim(p->>'comentarios'))
  returning id into v_id;

  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from productos where id = (it->>'producto_id')::int;
    if pr.es_paquete then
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

  if v_nase > 0 then
    insert into venta_asesores (venta_id, usuario_id, porcentaje)
    select v_id, (a->>'usuario_id')::uuid, (a->>'porcentaje')::numeric from jsonb_array_elements(p->'asesores') a;
  end if;

  insert into pagos (venta_id, ubicacion_id, turno_id, metodo, monto, ultimos4, usuario_id)
  select v_id, v_ubic, v_turno, (x->>'metodo')::metodo_pago, (x->>'monto')::numeric, nullif(x->>'ultimos4',''), mi_usuario()
  from jsonb_array_elements(coalesce(p->'pagos','[]')) x where (x->>'monto')::numeric > 0;

  if v_aut_id is not null then
    update autorizaciones set usada_en = v_id where id = v_aut_id;
    perform anotar('venta_bajo_minimo', v_ubic, v_codigo, jsonb_build_object('total', v_total, 'minimo', v_minimo, 'autorizacion', v_aut_id));
  end if;
  return jsonb_build_object('id', v_id, 'codigo', v_codigo, 'total', v_total, 'pagado', v_pagado, 'extra', v_total - v_minimo);
end $$;
grant execute on function registrar_venta(jsonb), asignar_asesores(bigint, jsonb),
  abrir_turno(int, numeric, text, jsonb), cerrar_turno(int, numeric, numeric, text, jsonb), resolver_conteo(bigint, boolean) to authenticated;
