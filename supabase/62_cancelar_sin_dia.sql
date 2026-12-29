-- 62: quien vende sin abrir el día (Tom, Yuval, Joseph) también puede cancelar sin día abierto (29-dic-2026)
-- El reembolso queda sin día (no entra a ningún corte de caja), igual que sus ventas.
do $$
declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('cancelar_venta(bigint,text,bigint)'::regprocedure);
  if position('vende_sin_turno' in v_def) > 0 then return; end if;
  v_nuevo := replace(v_def,
    'if v_turno is null then raise exception ''Abre el día en la sucursal para registrar el reembolso''; end if;',
    'if v_turno is null and not coalesce((select vende_sin_turno from usuarios where id = mi_usuario()), false) then raise exception ''Abre el día en la sucursal para registrar el reembolso''; end if;');
  if v_nuevo = v_def then raise exception 'No encontré dónde poner la regla en cancelar_venta'; end if;
  execute v_nuevo;
end $$;

select 'CANCELAR SIN DÍA: LISTO' as resultado;
