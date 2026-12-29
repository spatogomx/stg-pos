-- 60: Tom puede vender y abonar en cualquier sucursal sin abrir el día (29-dic-2026, decisión de Tom)
-- Si la sucursal tiene el día abierto, la venta entra a ese día como siempre.
-- Si no, queda sin día (no entra a ningún corte de caja): el efectivo lo guarda quien cobró.
alter table usuarios add column if not exists vende_sin_turno boolean not null default false;
update usuarios set vende_sin_turno = true where lower(usuario) = 'tom';

do $$
declare f text; v_def text; v_nuevo text;
  v_viejo text := 'if v_turno is null then raise exception ''Primero abre el día en esta sucursal''; end if;';
  v_regla text := 'if v_turno is null and not coalesce((select vende_sin_turno from usuarios where id = mi_usuario()), false) then raise exception ''Primero abre el día en esta sucursal''; end if;';
begin
  foreach f in array array['registrar_venta(jsonb)', 'registrar_abono(bigint,integer,metodo_pago,numeric,text,text,smallint,text,numeric,numeric)'] loop
    v_def := pg_get_functiondef(f::regprocedure);
    if position('vende_sin_turno' in v_def) > 0 then continue; end if;  -- ya aplicada
    v_nuevo := replace(v_def, v_viejo, v_regla);
    if v_nuevo = v_def then raise exception 'No encontré dónde poner la regla en %', f; end if;
    execute v_nuevo;
  end loop;
end $$;

select usuario, nombre, vende_sin_turno from usuarios where vende_sin_turno;
