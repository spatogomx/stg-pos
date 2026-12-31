-- STG POS · Migración 85: el costo de las ventas importadas de MasterPOS se muda de "ventas" a una tabla que nadie lee desde la app.
-- No se pierde nada: el Dashboard y el estado de resultados lo toman de ahí. Los tickets siguen leyendo "ventas" completa.
set search_path = public;

create table if not exists ventas_costo_mp (venta_id bigint primary key references ventas(id) on delete cascade, costo numeric(12,2) not null);
alter table ventas_costo_mp enable row level security;
revoke all on ventas_costo_mp from public, anon, authenticated;

do $$
declare v_a numeric; v_b numeric; f record; v_def text; v_ini text;
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ventas' and column_name = 'costo_mp') then return; end if;
  execute 'insert into ventas_costo_mp select id, costo_mp from ventas where costo_mp is not null on conflict (venta_id) do nothing';
  execute 'select coalesce(sum(costo_mp), 0) from ventas' into v_a;
  execute 'select coalesce(sum(k.costo), 0) from ventas_costo_mp k join ventas v on v.id = k.venta_id where v.costo_mp is not null' into v_b;
  if v_a <> v_b then raise exception 'No cuadra la mudanza del costo: % contra %', v_a, v_b; end if;

  for f in select oid, proname from pg_proc where pronamespace = 'public'::regnamespace and replace(prosrc, 'ventas_costo_mp', '') ~ 'costo_mp' loop
    v_def := pg_get_functiondef(f.oid);
    v_def := replace(v_def, 'select v.costo_mp, v.total from ventas v where v.id in (select id from vend) and v.costo_mp is not null',
                            'select k.costo, v.total from ventas v join ventas_costo_mp k on k.venta_id = v.id where v.id in (select id from vend)');
    v_def := replace(v_def, '(select v.costo_mp from ventas v where v.id = vd.id and not exists', '(select k.costo from ventas_costo_mp k where k.venta_id = vd.id and not exists');
    v_def := replace(v_def, 'masterpos_id, costo_mp)', 'masterpos_id)');
    v_def := replace(v_def, 'nullif(r->>''mid'','''')::int, nullif(r->>''costo'','''')::numeric)', 'nullif(r->>''mid'','''')::int)');
    v_def := replace(v_def, 'v_n := v_n + 1;', 'v_n := v_n + 1;
      if nullif(r->>''costo'','''') is not null then insert into ventas_costo_mp values (v_id, (r->>''costo'')::numeric) on conflict do nothing; end if;');
    v_def := replace(v_def, 'update ventas set costo_mp = (r->>''costo'')::numeric where id = v_id and costo_mp is null;', 'insert into ventas_costo_mp values (v_id, (r->>''costo'')::numeric) on conflict do nothing;');
    if replace(v_def, 'ventas_costo_mp', '') ~ 'costo_mp' then raise exception 'Falta ajustar la función %', f.proname; end if;
    execute v_def;
  end loop;
  execute 'alter table ventas drop column costo_mp';
end $$;
