-- 64: Ivonne (asesor de call center) también ve Recibos para seguimiento (30-dic-2026)
do $$
declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('recibos_seguimiento(date,date,integer,text,text,boolean)'::regprocedure);
  if position('''cc_asesor''' in v_def) > 0 then return; end if;
  v_nuevo := replace(v_def, 'not in (''admin'', ''operaciones'', ''cc_gerente'')', 'not in (''admin'', ''operaciones'', ''cc_gerente'', ''cc_asesor'')');
  if v_nuevo = v_def then raise exception 'No encontré la regla de acceso'; end if;
  execute v_nuevo;
end $$;

select 'RECIBOS PARA CALL CENTER: LISTO' as resultado;
