-- STG POS · Migración 09 (11-dic-2026): metas semanales, Mi STG (productos y tickets), permiso para asignar mercancía.

-- ───────── Quién asigna mercancía a sucursales: solo Tom, Yuval y Gustavo ─────────
alter table usuarios add column if not exists asigna_mercancia boolean not null default false;
update usuarios set asigna_mercancia = true where usuario in ('tom','yuval') or usuario ilike 'gus%';

create or replace function puede_asignar() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from usuarios where auth_id = auth.uid() and asigna_mercancia and activo) $$;

create or replace function asignar_producto(p_ubic int, p_prod int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not puede_asignar() then raise exception 'Solo Tom, Yuval o Gustavo pueden asignar mercancía'; end if;
  insert into inventario (ubicacion_id, producto_id, cantidad) values (p_ubic, p_prod, 0) on conflict do nothing;
end $$;

create or replace function quitar_producto(p_ubic int, p_prod int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not puede_asignar() then raise exception 'Solo Tom, Yuval o Gustavo pueden quitar mercancía'; end if;
  if exists (select 1 from inventario where ubicacion_id = p_ubic and producto_id = p_prod and cantidad <> 0) then
    raise exception 'Solo se puede quitar un producto con 0 piezas. Primero tráspasalo a otra sucursal.';
  end if;
  delete from inventario where ubicacion_id = p_ubic and producto_id = p_prod;
end $$;

-- ───────── Metas semanales por asesor (más adelante vendrán de GoNovaFlow) ─────────
create table if not exists metas_semanales (
  usuario_id uuid not null references usuarios on delete cascade,
  semana date not null,                 -- lunes de la semana
  meta numeric(12,2) not null check (meta >= 0),
  fuente text not null default 'manual', -- 'manual' o 'novaflow'
  actualizado timestamptz default now(),
  primary key (usuario_id, semana)
);
alter table metas_semanales enable row level security;
drop policy if exists "admin todo" on metas_semanales;
create policy "admin todo" on metas_semanales for all to authenticated using (es_admin()) with check (es_admin());
grant select, insert, update, delete on metas_semanales to authenticated;

-- Mi meta de una semana y lo que llevo (mi parte de lo cobrado de lunes a domingo)
create or replace function mi_meta(p_semana date)
returns table (meta numeric, vendido numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_lunes date := date_trunc('week', p_semana)::date;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  return query
  select (select m.meta from metas_semanales m where m.usuario_id = mi_usuario() and m.semana = v_lunes),
         coalesce((select round(sum(pg.monto * va.porcentaje / 100), 2)
                   from pagos pg join venta_asesores va on va.venta_id = pg.venta_id and va.usuario_id = mi_usuario()
                   where pg.metodo <> 'migracion'
                     and (pg.fecha at time zone 'America/Mexico_City')::date between v_lunes and v_lunes + 6), 0);
end $$;

-- Mis productos más vendidos (mi parte de piezas e importe)
create or replace function mis_productos(p_desde date, p_hasta date)
returns table (nombre text, piezas numeric, importe numeric)
language sql stable security definer set search_path = public as $$
  select p.nombre, round(sum(vi.cantidad * va.porcentaje / 100), 1), round(sum(vi.cantidad * vi.precio_unitario * va.porcentaje / 100), 2)
  from venta_asesores va
  join ventas v on v.id = va.venta_id and v.estatus not in ('cancelada','devuelta')
  join venta_items vi on vi.venta_id = v.id
  join productos p on p.id = vi.producto_id
  where va.usuario_id = mi_usuario()
    and (v.fecha at time zone 'America/Mexico_City')::date between p_desde and p_hasta
  group by p.nombre
  order by 3 desc
  limit 10
$$;

grant execute on function puede_asignar(), asignar_producto(int,int), quitar_producto(int,int),
  mi_meta(date), mis_productos(date, date) to authenticated;
