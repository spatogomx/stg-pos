-- 59: solo asesores y gerentes abren y cierran el día (29-dic-2026, decisión de Tom)
-- Administración, call center, RH, logística y operaciones no pueden abrir ni cerrar caja.
-- El rol que cuenta es el de quien confirma con su usuario y contraseña.
-- El cierre automático de las 11:30 pm no pasa por aquí y sigue funcionando.
do $$
declare f text; v_def text; v_nuevo text;
  v_viejo text := 'if mi_usuario() is null then raise exception ''Sesión no válida''; end if;';
  v_check text := 'if mi_usuario() is null then raise exception ''Sesión no válida''; end if;
  if coalesce(mi_rol(), '''') not in (''asesor'', ''gerente'') then
    raise exception ''Solo asesores y gerentes de la sucursal pueden abrir o cerrar el día. Confirma con el usuario de un asesor o gerente.'';
  end if;';
begin
  foreach f in array array['abrir_turno(integer,numeric,text,jsonb,jsonb)', 'cerrar_turno(integer,numeric,numeric,text,jsonb,jsonb,jsonb)'] loop
    v_def := pg_get_functiondef(f::regprocedure);
    if position('Solo asesores y gerentes' in v_def) > 0 then continue; end if;  -- ya aplicada
    v_nuevo := replace(v_def, v_viejo, v_check);
    if v_nuevo = v_def then raise exception 'No encontré dónde poner la regla en %', f; end if;
    execute v_nuevo;
  end loop;
end $$;

select 'SOLO PISO ABRE Y CIERRA: LISTO' as resultado;
