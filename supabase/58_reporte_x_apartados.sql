-- STG POS · Migración 58 (29-dic-2026): Reporte X — apartados nuevos con lo cobrado (anticipo), y piezas sin contar apartados abiertos
set search_path = public;
do $$ declare d text; n text; begin
  d := pg_get_functiondef('reporte_dia(int)'::regprocedure);
  if position('anticipo' in d) = 0 then
    n := replace(d,
      $a$'apartados', (select jsonb_build_object('n', count(*), 'monto', coalesce(sum(total),0)) from ventas where turno_id = t.id and tipo = 'apartado' and estatus not in ('cancelada','devuelta')),$a$,
      $b$'apartados', (select jsonb_build_object('n', count(*), 'monto', coalesce(sum(total),0),
                       'anticipo', coalesce(sum((select sum(pg.monto) from pagos pg where pg.venta_id = ventas.id and pg.turno_id = t.id)),0))
                     from ventas where turno_id = t.id and tipo = 'apartado' and estatus not in ('cancelada','devuelta')),$b$);
    n := replace(n,
      $a$'piezas', (select coalesce(sum(vi.cantidad),0) from venta_items vi join ventas v on v.id = vi.venta_id where v.turno_id = t.id and v.estatus not in ('cancelada','devuelta')),$a$,
      $b$'piezas', (select coalesce(sum(vi.cantidad),0) from venta_items vi join ventas v on v.id = vi.venta_id where v.turno_id = t.id and v.estatus not in ('cancelada','devuelta','abierta')),$b$);
    n := replace(n,
      $a$where v.turno_id = t.id and v.estatus not in ('cancelada','devuelta') group by p.nombre) x));$a$,
      $b$where v.turno_id = t.id and v.estatus not in ('cancelada','devuelta','abierta') group by p.nombre) x));$b$);
    if position('anticipo' in n) = 0 or position($c$'devuelta','abierta') group by$c$ in n) = 0 then raise exception 'No se pudo ajustar reporte_dia'; end if;
    execute n;
  end if;
end $$;
select 'listo' as migracion_58;
