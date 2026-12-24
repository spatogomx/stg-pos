-- STG POS · Migración 52 (24-dic-2026): reposiciones, garantías y cortesías
-- 1) Al autorizar una venta debajo del mínimo se elige el motivo. "Reposición, garantía o cortesía" (solo Tom y Yuval)
--    no descuenta de la comisión.  2) Tom y Yuval pueden marcarlo después en Recibos.
-- 3) En el estado de resultados su costo sale aparte: "Reposiciones y garantías".
set search_path = public;

alter table ventas add column if not exists comision_exenta boolean not null default false;
alter table ventas add column if not exists comision_exenta_motivo text;

-- La venta exenta no lleva descuento en la base de comisión
do $$ declare d text; n text; begin
  d := pg_get_functiondef('comision_descuento(bigint)'::regprocedure);
  if position('comision_exenta' in d) = 0 then
    n := replace(d, 'select id, total, masterpos_id, estatus into v from ventas where id = p_venta;
  if v.id is null or v.masterpos_id is not null',
      'select id, total, masterpos_id, estatus, comision_exenta into v from ventas where id = p_venta;
  if v.id is null or v.comision_exenta or v.masterpos_id is not null');
    if n = d then raise exception 'No se pudo ajustar comision_descuento'; end if;
    execute n;
  end if;
end $$;

-- Autorizar con motivo
drop function if exists resolver_autorizacion(bigint, boolean, text);
create or replace function resolver_autorizacion(p_id bigint, p_aprobar boolean, p_nota text default null, p_motivo text default 'descuento')
returns void language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if not es_gerente() then raise exception 'Solo gerentes y administración autorizan'; end if;
  if p_aprobar and p_motivo = 'reposicion' then
    if not es_admin() then raise exception 'Las reposiciones, garantías y cortesías solo las autorizan Tom y Yuval'; end if;
    if coalesce(trim(p_nota), '') = '' then raise exception 'Escribe el motivo de la reposición'; end if;
  end if;
  update autorizaciones set estatus = case when p_aprobar then 'aprobada' else 'rechazada' end, resuelto_por = mi_usuario(), resuelta = now(), nota = p_nota,
         detalle = detalle || jsonb_build_object('motivo_tipo', case when p_aprobar and p_motivo = 'reposicion' then 'reposicion' else 'descuento' end)
   where id = p_id and estatus = 'pendiente' returning * into a;
  if a.id is null then raise exception 'Esta solicitud ya se resolvió'; end if;
  perform anotar('autorizacion_' || a.estatus, a.ubicacion_id, a.tipo, a.detalle || jsonb_build_object('id', a.id, 'nota', p_nota));
end $$;
grant execute on function resolver_autorizacion(bigint, boolean, text, text) to authenticated;

-- Cuando la caja usa una autorización de reposición, la venta queda exenta
create or replace function autorizacion_usada() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.usada_en is not null and old.usada_en is null and new.detalle->>'motivo_tipo' = 'reposicion' then
    update ventas set comision_exenta = true, comision_exenta_motivo = coalesce(new.nota, 'Reposición autorizada') where id = new.usada_en;
  end if;
  return new;
end $$;
drop trigger if exists autorizacion_usada on autorizaciones;
create trigger autorizacion_usada after update of usada_en on autorizaciones for each row execute function autorizacion_usada();

-- Ver y cambiar desde Recibos (solo Tom y Yuval)
create or replace function comision_info(p_venta bigint) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v record;
begin
  if not es_admin() then return null; end if;
  select comision_exenta, comision_exenta_motivo, masterpos_id into v from ventas where id = p_venta;
  return jsonb_build_object('exenta', v.comision_exenta, 'motivo', v.comision_exenta_motivo, 'masterpos', v.masterpos_id is not null,
    'descuento', comision_descuento(p_venta));
end $$;
create or replace function marcar_comision_exenta(p_venta bigint, p_exenta boolean, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not es_admin() then raise exception 'Solo Tom y Yuval'; end if;
  if p_exenta and coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo'; end if;
  update ventas set comision_exenta = p_exenta, comision_exenta_motivo = case when p_exenta then trim(p_motivo) end where id = p_venta returning * into v;
  if v.id is null then raise exception 'Venta no encontrada'; end if;
  perform anotar(case when p_exenta then 'comision_sin_descuento' else 'comision_con_descuento' end, v.ubicacion_id, v.codigo, jsonb_build_object('motivo', p_motivo));
end $$;
grant execute on function comision_info(bigint), marcar_comision_exenta(bigint, boolean, text) to authenticated;


-- Estado de resultados: el costo de las reposiciones aparte
do $$ declare d text; n text; begin
  d := pg_get_functiondef('pl(date,date)'::regprocedure);
  if position('reposicion' in d) = 0 then
    n := replace(d, '  cc as (select * from calcular_comisiones(p_desde, p_hasta)),',
      '  repo as (select vd.ubicacion_id, sum(coalesce((select sum(vi.cantidad * vi.costo) from venta_items vi where vi.venta_id = vd.id), 0)) r
            from vend vd join ventas v on v.id = vd.id where v.comision_exenta group by vd.ubicacion_id),
  cc as (select * from calcular_comisiones(p_desde, p_hasta)),');
    n := replace(n, 'coalesce(co.costo,0) mercancia,',
      'coalesce(co.costo,0) - coalesce((select r from repo where repo.ubicacion_id = s.id), 0) mercancia, coalesce((select r from repo where repo.ubicacion_id = s.id), 0) reposicion,');
    n := replace(n, 'f.venta - f.iva - f.mercancia - f.banco', 'f.venta - f.iva - f.mercancia - f.reposicion - f.banco');
    if position('f.reposicion' in n) = 0 or position('repo as' in n) = 0 or position(') reposicion,' in n) = 0 then raise exception 'No se pudo ajustar pl'; end if;
    execute n;
  end if;
end $$;

select 'listo' as migracion_52;
