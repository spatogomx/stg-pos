-- STG POS · Migración 78: la búsqueda de ventas es solo de administración.
-- Los asesores ven las suyas en Mi STG, con su propia contraseña (mis_ventas), no desde la sesión de la caja.
set search_path = public;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('buscar_ventas(date,date,int,uuid,text,text,text,int,int)'::regprocedure);
  if d like '%Mi STG%' then return; end if;
  n := replace(d, 'raise exception ''Sesión no válida''; end if;',
    'raise exception ''Sesión no válida''; end if;' || chr(10) || '  if not v_admin then raise exception ''Tus ventas están en Mi STG, con tu contraseña.''; end if;');
  if n = d then raise exception 'buscar_ventas cambió: revisar la migración 78'; end if;
  execute n;
end $$;
