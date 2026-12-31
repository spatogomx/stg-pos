-- STG POS · Migración 84: las tasas del banco solo las lee quien ve el estado de resultados.
-- (La primera versión también quitó el permiso de tabla en "ventas" y eso rompió la impresión de tickets, que lee "ventas" completa.
--  Se regresó el mismo día; el costo de MasterPOS se saca de "ventas" en la 85.)
set search_path = public;
grant select on ventas to authenticated;
drop policy if exists "pl_tasas_ver" on pl_tasas;
create policy "pl_tasas_ver" on pl_tasas for select to authenticated using (puede_pl());
