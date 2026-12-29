-- STG POS · Migración 56 (28-dic-2026): sección RH — asistencia para RRHH, operaciones, administración y gerentes con permiso
set search_path = public;

alter table usuarios add column if not exists ve_rh boolean not null default false;

create or replace function puede_rh() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from usuarios where auth_id = auth.uid() and activo and (rol in ('admin', 'rrhh', 'operaciones') or ve_rh)) $$;
grant execute on function puede_rh() to authenticated;

do $$ declare d text; n text; begin
  d := pg_get_functiondef('reporte_asistencia(date,date)'::regprocedure);
  if position('puede_rh()' in d) = 0 then
    n := replace(d, 'if not es_admin() then raise exception ''Solo administración''; end if;',
                    'if not puede_rh() then raise exception ''Solo RH, operaciones y administración''; end if;');
    if n = d then raise exception 'No se pudo ajustar reporte_asistencia'; end if;
    execute n;
  end if;
end $$;

-- Las fotos del checador las ven los mismos
drop policy if exists "fotos asistencia ver" on storage.objects;
create policy "fotos asistencia ver" on storage.objects for select to authenticated using (bucket_id = 'asistencia' and puede_rh());

select 'listo' as migracion_56;
