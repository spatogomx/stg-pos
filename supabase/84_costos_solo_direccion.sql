-- STG POS · Migración 84: el costo de ventas importadas (ventas.costo_mp) y las tasas del banco solo los lee dirección.
-- OJO: si se agrega una columna a "ventas" que la app deba leer, hay que darle permiso aquí (grant select (columna) on ventas to authenticated).
set search_path = public;
do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'ventas' and column_name <> 'costo_mp';
  revoke select on ventas from authenticated, anon;
  execute format('grant select (%s) on ventas to authenticated', v_cols);
end $$;
drop policy if exists "pl_tasas_ver" on pl_tasas;
create policy "pl_tasas_ver" on pl_tasas for select to authenticated using (puede_pl());
