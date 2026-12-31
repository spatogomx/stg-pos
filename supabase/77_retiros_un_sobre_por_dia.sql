-- STG POS · Migración 77: un solo sobre por sucursal y día en la bitácora de retiros,
-- aunque la sucursal haya cerrado y vuelto a abrir el mismo día (se suma lo de cada cierre).
set search_path = public;

create or replace function retiros_sobres(p_desde date, p_hasta date)
returns table (dia date, ubicacion_id int, cerrado boolean, automatico boolean, monto_pos numeric, monto_manual numeric, monto numeric, divisas jsonb,
               estado text, por text, recibido numeric, nota text, hay_sobre boolean) language sql stable security definer set search_path = public as $$
  with dias as (
    select x.fecha, x.ubicacion_id, bool_and(x.cerrado is not null) as cerrado, bool_or(coalesce(x.cierre_automatico, false)) as automatico,
           coalesce(sum(x.retiro) filter (where x.cerrado is not null and not coalesce(x.cierre_automatico, false)), 0) as retiro
      from turnos x where x.fecha between greatest(p_desde, date '2026-12-01') and p_hasta group by 1, 2),
  billetes as (
    select b.fecha, b.ubicacion_id, jsonb_object_agg(b.key, b.total) as divisas from (
      select x.fecha, x.ubicacion_id, d.key, sum(d.value::numeric) as total
        from turnos x cross join lateral jsonb_each_text(case when jsonb_typeof(x.divisas_contadas) = 'object' then x.divisas_contadas else '{}' end) d
       where x.fecha between greatest(p_desde, date '2026-12-01') and p_hasta and x.cerrado is not null and d.value ~ '^[0-9]+([.][0-9]+)?$'
       group by 1, 2, 3 having sum(d.value::numeric) > 0) b group by 1, 2),
  cobrado as (
    select dia_mx(p.fecha) as fecha, p.ubicacion_id, greatest(sum(p.monto), 0) as total from pagos p
     where p.metodo = 'efectivo' and p.moneda = 'MXN' and dia_mx(p.fecha) between greatest(p_desde, date '2026-12-01') and least(p_hasta, date '2026-12-31') group by 1, 2),
  base as (
    -- Desde enero: lo que se guardó en el sobre al cerrar. Si nadie contó (cierre automático) y no hay nada guardado, falta el monto
    select d.fecha, d.ubicacion_id, d.cerrado, d.automatico, case when d.cerrado and (d.retiro > 0 or not d.automatico) then d.retiro end as monto
      from dias d where d.fecha >= date '2027-01-01'
    union all
    -- Diciembre (prueba): el efectivo cobrado en STG POS ese día
    select coalesce(d.fecha, c.fecha), coalesce(d.ubicacion_id, c.ubicacion_id), coalesce(d.cerrado, true), false,
           case when c.total is not null then c.total when d.cerrado then 0 end
      from (select * from dias where fecha < date '2027-01-01') d full join cobrado c on c.fecha = d.fecha and c.ubicacion_id = d.ubicacion_id)
  select s.*, (coalesce(s.monto, 0) > 0 or s.divisas is not null or s.estado <> 'en_sucursal') from (
    select coalesce(t.fecha, r.dia), coalesce(t.ubicacion_id, r.ubicacion_id), coalesce(t.cerrado, false), coalesce(t.automatico, false),
           t.monto as monto_pos, r.monto_manual, coalesce(r.monto_manual, t.monto) as monto, b.divisas,
           coalesce(r.estado, 'en_sucursal') as estado, r.por, r.recibido, r.nota
      from base t
      left join billetes b on b.fecha = t.fecha and b.ubicacion_id = t.ubicacion_id
      full join (select * from retiros where retiros.dia between p_desde and p_hasta) r on r.dia = t.fecha and r.ubicacion_id = t.ubicacion_id) s;
$$;
revoke all on function retiros_sobres(date, date) from public, anon, authenticated;

select 'MIGRACIÓN 77 LISTA' as resultado;
