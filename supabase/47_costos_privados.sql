-- STG POS · Migración 47 (24-dic-2026): los costos solo los leen Tom y Yuval
-- Nadie con usuario de la app (asesor, gerente, logística…) puede leer el costo de los productos,
-- de las partidas de venta ni de los traspasos, ni siquiera consultando la base directamente.
-- OJO para migraciones futuras: una columna nueva en estas tablas necesita su "grant select".
set search_path = public;

do $$
declare t record; cols text;
begin
  for t in select * from (values ('productos','costo'), ('venta_items','costo'), ('traspaso_items','costo'), ('traspasos','costo_total')) v(tabla, oculta) loop
    select string_agg(quote_ident(column_name), ', ') into cols
      from information_schema.columns where table_schema = 'public' and table_name = t.tabla and column_name <> t.oculta;
    execute format('revoke select on %I from anon, authenticated', t.tabla);
    execute format('grant select (%s) on %I to authenticated', cols, t.tabla);
  end loop;
end $$;

-- Costos para administración
create or replace function costos_productos() returns table (id int, costo numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo administración'; end if;
  return query select p.id, p.costo from productos p;
end $$;
grant execute on function costos_productos() to authenticated;

-- La lista de traspasos solo trae costos para administración
do $$ declare d text; begin
  d := pg_get_functiondef('lista_traspasos(date,date,int,text)'::regprocedure);
  d := replace(d, 't.resolucion, t.costo_total,', 't.resolucion, case when es_admin() then t.costo_total end as costo_total,');
  d := replace(d, '''costo'', case when ver_todo then ti.costo end', '''costo'', case when es_admin() then ti.costo end');
  execute d;
end $$;

-- Comprobación: debe decir false (authenticated ya no puede leer el costo)
select has_column_privilege('authenticated', 'productos', 'costo', 'select') as asesores_ven_costo,
       has_column_privilege('authenticated', 'productos', 'precio_lista', 'select') as ven_precios;
