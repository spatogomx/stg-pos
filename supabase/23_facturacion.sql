-- 17-dic-2026: facturación. Solicitudes de factura (en caja o el cliente desde su recibo), registro de la factura emitida
-- y corte diario de lo no facturado para la factura global. Lista para conectar después un PAC (Facturapi/Facturama).
set search_path = public;

create table if not exists datos_fiscales (
  id bigserial primary key,
  rfc text not null unique,
  razon_social text not null,
  regimen text not null,
  cp text not null,
  uso_cfdi text not null default 'G03',
  email text,
  actualizado timestamptz default now()
);

create table if not exists facturas (
  id bigserial primary key,
  venta_id bigint not null references ventas,
  datos_fiscales_id bigint not null references datos_fiscales,
  uso_cfdi text not null,
  email text,
  estatus text not null default 'solicitada' check (estatus in ('solicitada','emitida','rechazada','cancelada')),
  origen text not null default 'caja' check (origen in ('caja','cliente','administracion')),
  solicitada timestamptz not null default now(),
  solicitada_por uuid references usuarios,
  emitida timestamptz,
  emitida_por uuid references usuarios,
  uuid_sat text,
  serie_folio text,
  pdf_path text,
  xml_path text,
  nota text
);
create unique index if not exists facturas_venta_activa on facturas (venta_id) where estatus in ('solicitada','emitida');
create index if not exists facturas_estatus on facturas (estatus, solicitada desc);

create table if not exists facturas_globales (
  id bigserial primary key,
  creada timestamptz not null default now(),
  creada_por uuid references usuarios,
  desde date not null,
  hasta date not null,
  ubicacion_id int references ubicaciones,
  total numeric(12,2) not null,
  uuid_sat text,
  serie_folio text,
  pdf_path text,
  xml_path text,
  nota text
);
alter table pagos add column if not exists factura_global_id bigint references facturas_globales;
create index if not exists pagos_sin_global on pagos (fecha) where factura_global_id is null;

alter table datos_fiscales enable row level security;
alter table facturas enable row level security;
alter table facturas_globales enable row level security;
drop policy if exists "fiscales ver" on datos_fiscales;
create policy "fiscales ver" on datos_fiscales for select to authenticated using (es_admin());
drop policy if exists "facturas ver" on facturas;
create policy "facturas ver" on facturas for select to authenticated using (true);
drop policy if exists "globales ver" on facturas_globales;
create policy "globales ver" on facturas_globales for select to authenticated using (es_admin());
grant select on datos_fiscales, facturas, facturas_globales to authenticated;
grant all on datos_fiscales, facturas, facturas_globales to service_role;
grant usage on all sequences in schema public to authenticated, service_role;

-- Valida y guarda la solicitud (lo usan la caja y la liga pública del cliente)
create or replace function guardar_solicitud_factura(p_venta bigint, p_datos jsonb, p_origen text, p_usuario uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare v record; v_df bigint; v_id bigint; v_rfc text := upper(trim(coalesce(p_datos->>'rfc','')));
begin
  select * into v from ventas where id = p_venta;
  if v.id is null or v.estatus = 'cancelada' then raise exception 'La venta no existe o está cancelada'; end if;
  if v_rfc !~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$' then raise exception 'El RFC no es válido'; end if;
  if v_rfc in ('XAXX010101000','XEXX010101000') then raise exception 'Para público en general no se pide factura: va en la factura global'; end if;
  if coalesce(trim(p_datos->>'razon_social'),'') = '' then raise exception 'Falta el nombre o razón social tal como aparece en la constancia fiscal'; end if;
  if coalesce(p_datos->>'cp','') !~ '^[0-9]{5}$' then raise exception 'El código postal fiscal debe tener 5 dígitos'; end if;
  if coalesce(p_datos->>'regimen','') !~ '^[0-9]{3}$' then raise exception 'Elige el régimen fiscal'; end if;
  if exists (select 1 from pagos where venta_id = p_venta and factura_global_id is not null) then
    raise exception 'Esta venta ya se incluyó en la factura global. Pide a administración que lo revise.'; end if;
  if date_trunc('month', v.fecha at time zone 'America/Mexico_City') < date_trunc('month', now() at time zone 'America/Mexico_City') and p_origen <> 'administracion' then
    raise exception 'Solo se puede facturar dentro del mismo mes de la compra. Para meses anteriores, contacta a administración.'; end if;
  insert into datos_fiscales (rfc, razon_social, regimen, cp, uso_cfdi, email)
  values (v_rfc, upper(trim(p_datos->>'razon_social')), p_datos->>'regimen', p_datos->>'cp', coalesce(nullif(p_datos->>'uso_cfdi',''),'G03'), nullif(trim(p_datos->>'email'),''))
  on conflict (rfc) do update set razon_social = excluded.razon_social, regimen = excluded.regimen, cp = excluded.cp,
    uso_cfdi = excluded.uso_cfdi, email = coalesce(excluded.email, datos_fiscales.email), actualizado = now()
  returning id into v_df;
  if exists (select 1 from facturas where venta_id = p_venta and estatus in ('solicitada','emitida')) then
    raise exception 'Esta venta ya tiene una factura solicitada o emitida'; end if;
  insert into facturas (venta_id, datos_fiscales_id, uso_cfdi, email, origen, solicitada_por)
  values (p_venta, v_df, coalesce(nullif(p_datos->>'uso_cfdi',''),'G03'), nullif(trim(p_datos->>'email'),''), p_origen, p_usuario)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function guardar_solicitud_factura(bigint, jsonb, text, uuid) from public, anon, authenticated;
grant execute on function guardar_solicitud_factura(bigint, jsonb, text, uuid) to service_role;

create or replace function solicitar_factura(p_venta bigint, p_datos jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  return guardar_solicitud_factura(p_venta, p_datos, case when es_admin() then 'administracion' else 'caja' end, mi_usuario());
end $$;
grant execute on function solicitar_factura(bigint, jsonb) to authenticated;

-- Administración registra la factura ya emitida (UUID y archivos) o la rechaza
create or replace function registrar_factura(p_id bigint, p_uuid text, p_folio text, p_pdf text, p_xml text, p_nota text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  if coalesce(p_uuid,'') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'El folio fiscal (UUID) no es válido'; end if;
  update facturas set estatus = 'emitida', emitida = now(), emitida_por = mi_usuario(), uuid_sat = upper(p_uuid), serie_folio = nullif(p_folio,''),
         pdf_path = coalesce(nullif(p_pdf,''), pdf_path), xml_path = coalesce(nullif(p_xml,''), xml_path), nota = nullif(p_nota,'')
   where id = p_id and estatus = 'solicitada';
  if not found then raise exception 'La solicitud no existe o ya se atendió'; end if;
end $$;

create or replace function rechazar_factura(p_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  update facturas set estatus = 'rechazada', nota = p_motivo, emitida_por = mi_usuario(), emitida = now() where id = p_id and estatus = 'solicitada';
end $$;
grant execute on function registrar_factura(bigint, text, text, text, text, text), rechazar_factura(bigint, text) to authenticated;

-- Corte de facturación: lo cobrado por día y sucursal que no tiene factura individual ni está en una global
create or replace function corte_facturacion(p_desde date, p_hasta date, p_ubic int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return (select coalesce(jsonb_agg(x order by x.dia desc, x.sucursal), '[]') from (
    select (p.fecha at time zone 'America/Mexico_City')::date as dia, u.id as ubicacion_id, u.nombre as sucursal,
           count(distinct p.venta_id) as tickets, round(sum(p.monto), 2) as total,
           round(sum(p.monto) / 1.16, 2) as subtotal, round(sum(p.monto) - sum(p.monto) / 1.16, 2) as iva,
           (select jsonb_object_agg(m, t) from (select p2.metodo as m, round(sum(p2.monto),2) as t from pagos p2
              where p2.ubicacion_id = u.id and (p2.fecha at time zone 'America/Mexico_City')::date = (p.fecha at time zone 'America/Mexico_City')::date
                and p2.factura_global_id is null and p2.metodo <> 'migracion'
                and not exists (select 1 from facturas f where f.venta_id = p2.venta_id and f.estatus in ('solicitada','emitida'))
              group by p2.metodo) mm) as por_metodo
    from pagos p join ubicaciones u on u.id = p.ubicacion_id
    where (p.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
      and (p_ubic is null or p.ubicacion_id = p_ubic)
      and p.factura_global_id is null and p.metodo <> 'migracion'
      and not exists (select 1 from facturas f where f.venta_id = p.venta_id and f.estatus in ('solicitada','emitida'))
    group by 1, 2, 3) x);
end $$;
grant execute on function corte_facturacion(date, date, int) to authenticated;

-- Registrar la factura global que hizo administración: marca esos cobros como ya facturados
create or replace function registrar_factura_global(p_desde date, p_hasta date, p_ubic int, p_uuid text, p_folio text, p_pdf text, p_xml text, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_total numeric;
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  select coalesce(sum(p.monto),0) into v_total from pagos p
   where (p.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta and (p_ubic is null or p.ubicacion_id = p_ubic)
     and p.factura_global_id is null and p.metodo <> 'migracion'
     and not exists (select 1 from facturas f where f.venta_id = p.venta_id and f.estatus in ('solicitada','emitida'));
  if v_total = 0 then raise exception 'No hay cobros pendientes de facturar en ese periodo'; end if;
  insert into facturas_globales (creada_por, desde, hasta, ubicacion_id, total, uuid_sat, serie_folio, pdf_path, xml_path, nota)
  values (mi_usuario(), p_desde, p_hasta, p_ubic, v_total, upper(nullif(p_uuid,'')), nullif(p_folio,''), nullif(p_pdf,''), nullif(p_xml,''), nullif(p_nota,''))
  returning id into v_id;
  update pagos p set factura_global_id = v_id
   where (p.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta and (p_ubic is null or p.ubicacion_id = p_ubic)
     and p.factura_global_id is null and p.metodo <> 'migracion'
     and not exists (select 1 from facturas f where f.venta_id = p.venta_id and f.estatus in ('solicitada','emitida'));
  perform anotar('factura_global', p_ubic, coalesce(p_uuid, v_id::text), jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'total', v_total));
  return jsonb_build_object('id', v_id, 'total', v_total);
end $$;
grant execute on function registrar_factura_global(date, date, int, text, text, text, text, text) to authenticated;

-- Archivos de facturas (PDF/XML): privados; administración sube, el cliente los baja por su liga
insert into storage.buckets (id, name, public) values ('facturas', 'facturas', false) on conflict (id) do nothing;
drop policy if exists "facturas subir" on storage.objects;
create policy "facturas subir" on storage.objects for insert to authenticated with check (bucket_id = 'facturas' and es_admin());
drop policy if exists "facturas ver" on storage.objects;
create policy "facturas ver" on storage.objects for select to authenticated using (bucket_id = 'facturas' and es_admin());
