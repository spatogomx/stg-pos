-- 65: call center y operaciones ven el asesor de cada compra en Clientes (30-dic-2026)
-- Antes la pantalla mostraba la columna pero la base solo mandaba el nombre a admin y gerentes.
do $$
declare f text; v_def text; v_nuevo text;
begin
  foreach f in array array['clientes_resumen(text,text,int,int,int)', 'historial_cliente(integer)'] loop
    v_def := pg_get_functiondef(f::regprocedure);
    if position('v_ger boolean := es_gerente() or' in v_def) > 0 then continue; end if;
    v_nuevo := replace(v_def, 'v_ger boolean := es_gerente();',
      'v_ger boolean := es_gerente() or coalesce(mi_rol() in (''cc_asesor'',''cc_gerente'',''operaciones''), false);');
    if v_nuevo = v_def then raise exception 'No encontré dónde cambiar %', f; end if;
    execute v_nuevo;
  end loop;
end $$;

select 'ASESORES VISIBLES PARA CALL CENTER: LISTO' as resultado;
