-- STG POS · Migración 57 (28-dic-2026): cierre automático de los días que se quedan abiertos (11:30 pm) y aviso al día siguiente
set search_path = public;

alter table turnos add column if not exists cierre_automatico boolean not null default false;

-- Cierra todos los días que sigan abiertos. No hay arqueo: el efectivo contado queda vacío y se avisa.
create or replace function cerrar_dias_olvidados() returns int language plpgsql security definer set search_path = public as $$
declare t record; v_n int := 0;
begin
  for t in select * from turnos where cerrado is null and abierto < now() - interval '2 hours' loop
    update turnos set cerrado = now(), cerrado_por = null, efectivo_sistema = efectivo_en_caja(t.id), retiro = 0,
           cierre_automatico = true,
           notas = concat_ws(' | ', notas, 'Cierre automático: nadie cerró el día. Falta el arqueo de efectivo y el conteo.')
     where id = t.id and cerrado is null;
    insert into bitacora (accion, ubicacion_id, referencia, detalle)
    values ('cierre_automatico', t.ubicacion_id, 'T-' || t.id, jsonb_build_object('fecha', t.fecha, 'efectivo_sistema', efectivo_en_caja(t.id)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function cerrar_dias_olvidados() from public, anon, authenticated;

-- Para la pantalla de abrir día: el último día de la sucursal se cerró solo y nadie lo ha revisado
create or replace function ultimo_cierre_automatico(p_ubic int) returns jsonb language sql stable security definer set search_path = public as $$
  select case when t.cierre_automatico then jsonb_build_object('turno', t.id, 'fecha', t.fecha, 'abrio', (select nombre from usuarios where id = t.abierto_por)) end
    from turnos t where t.ubicacion_id = p_ubic and t.cerrado is not null and mi_usuario() is not null
   order by t.cerrado desc limit 1;
$$;
grant execute on function ultimo_cierre_automatico(int) to authenticated;

-- Todos los días a las 11:30 pm (CDMX)
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'cierre_automatico';
  perform cron.schedule('cierre_automatico', '30 5 * * *', 'select public.cerrar_dias_olvidados()');
exception when others then raise notice 'Programación del cierre automático: %', sqlerrm;
end $$;

select 'listo' as migracion_57, (select count(*) from turnos where cerrado is null) as dias_abiertos_ahora;
