-- STG POS · Migración 54 (24-dic-2026): solo la encargada de cabinas (Claudia) configura y bloquea cabinas
set search_path = public;

alter table usuarios add column if not exists encargada_cabinas boolean not null default false;
update usuarios set encargada_cabinas = true where usuario = 'claudia';

create or replace function puede_cabinas() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select encargada_cabinas from usuarios where auth_id = auth.uid() and activo), false) $$;
grant execute on function puede_cabinas() to authenticated;

do $$ declare f text; d text; n text; begin
  foreach f in array array['guardar_cabina(int,int,text,text,uuid,smallint[])', 'bloquear_cabina(int,int,timestamptz,timestamptz,text,text)', 'quitar_bloqueo(bigint)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('puede_cabinas()' in d) = 0 then
      n := regexp_replace(d, 'if not es_gerente\(\) then raise exception ''[^'']*''; end if;',
        'if not puede_cabinas() then raise exception ''Solo la encargada de cabinas puede hacer esto''; end if;');
      if n = d then raise exception 'No se pudo ajustar %', f; end if;
      execute n;
    end if;
  end loop;
end $$;

select 'listo' as migracion_54, (select string_agg(nombre, ', ') from usuarios where encargada_cabinas) as encargada;
