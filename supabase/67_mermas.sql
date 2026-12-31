-- 67: Mermas y daños desde Inventario (30-dic-2026)
-- Solo gerentes, operaciones, logística y administración; siempre con motivo. Queda en la bitácora y en Notas del equipo.
create or replace function registrar_merma(p_ubic int, p_prod int, p_cant int, p_tipo tipo_mov, p_com text)
returns void language plpgsql security definer set search_path = public as $$
declare v_hay int;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if p_tipo not in ('merma', 'tester') then raise exception 'Tipo inválido'; end if;
  if p_tipo = 'merma' then
    if coalesce(mi_rol(), '') not in ('admin', 'gerente', 'operaciones', 'logistica') then
      raise exception 'Solo gerentes, operaciones, logística o administración registran mermas';
    end if;
    if length(trim(coalesce(p_com, ''))) < 5 then raise exception 'Explica el motivo de la merma'; end if;
    if coalesce(p_cant, 0) < 1 then raise exception 'Escribe cuántas piezas'; end if;
    select cantidad into v_hay from inventario where ubicacion_id = p_ubic and producto_id = p_prod;
    if coalesce(v_hay, 0) < p_cant then raise exception 'No hay tantas piezas en el sistema (hay %)', coalesce(v_hay, 0); end if;
  end if;
  perform mover_inventario(p_ubic, p_prod, -abs(p_cant), p_tipo, null, p_com);
end $$;

-- Las mermas aparecen en "Notas del equipo" del Tablero de Operaciones
do $$ declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('tablero_operaciones(date)'::regprocedure);
  if position('''Merma: ''' in v_def) > 0 then return; end if;
  v_nuevo := replace(v_def, $q$        union all
        select j.inicio, 'Reporte de jornada'$q$, $q$        union all
        select mi.fecha, 'Merma: ' || pr.nombre || ' (' || abs(mi.cambio) || ' pz)', u.nombre, us.nombre, mi.comentario
          from movimientos_inventario mi join productos pr on pr.id = mi.producto_id join ubicaciones u on u.id = mi.ubicacion_id
          left join usuarios us on us.id = mi.usuario_id
          where mi.tipo = 'merma' and dia_mx(mi.fecha) between v_lun and v_corte
        union all
        select j.inicio, 'Reporte de jornada'$q$);
  if v_nuevo = v_def then raise exception 'No encontré dónde agregar las mermas al tablero (¿corriste la 66?)'; end if;
  execute v_nuevo;
end $$;

select 'MERMAS: LISTO' as resultado;
