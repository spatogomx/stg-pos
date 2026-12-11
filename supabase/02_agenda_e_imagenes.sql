-- STG POS · Migración 02: Agenda de faciales + imágenes de productos (11-dic-2026)

-- ───────── Cabinas por sucursal ─────────
alter table ubicaciones add column if not exists cabinas int not null default 0;
update ubicaciones set cabinas = 2 where tipo = 'tienda' and cabinas = 0;

-- ───────── Citas ─────────
do $$ begin
  create type estatus_cita as enum ('agendada','confirmada','asistio','no_asistio','cancelada');
exception when duplicate_object then null; end $$;

create table if not exists citas (
  id bigserial primary key,
  ubicacion_id int not null references ubicaciones,
  cabina int not null default 1,
  inicio timestamptz not null,
  duracion_min int not null default 60 check (duracion_min between 15 and 240),
  cliente_id int references clientes,
  cliente_nombre text not null,
  telefono text,
  servicio text,
  facialista_id uuid references usuarios,
  estatus estatus_cita not null default 'agendada',
  notas text,
  creado_por uuid references usuarios,
  creado timestamptz not null default now()
);
create index if not exists citas_dia on citas (ubicacion_id, inicio);

-- No se pueden empalmar dos citas en la misma cabina
create or replace function validar_cita() returns trigger language plpgsql as $$
begin
  if new.estatus <> 'cancelada' and exists (
    select 1 from citas c
    where c.ubicacion_id = new.ubicacion_id and c.cabina = new.cabina and c.id <> coalesce(new.id, -1)
      and c.estatus <> 'cancelada'
      and tstzrange(c.inicio, c.inicio + make_interval(mins => c.duracion_min)) &&
          tstzrange(new.inicio, new.inicio + make_interval(mins => new.duracion_min))
  ) then
    raise exception 'Ya hay una cita en la cabina % a esa hora', new.cabina;
  end if;
  if new.creado_por is null then new.creado_por := mi_usuario(); end if;
  return new;
end $$;
drop trigger if exists trg_validar_cita on citas;
create trigger trg_validar_cita before insert or update on citas for each row execute function validar_cita();

alter table citas enable row level security;
drop policy if exists "citas leer" on citas;
drop policy if exists "citas crear" on citas;
drop policy if exists "citas editar" on citas;
create policy "citas leer" on citas for select to authenticated using (true);
create policy "citas crear" on citas for insert to authenticated with check (mi_usuario() is not null);
create policy "citas editar" on citas for update to authenticated using (mi_usuario() is not null);

-- ───────── Imágenes de productos ─────────
alter table productos add column if not exists imagen_url text;

insert into storage.buckets (id, name, public) values ('productos', 'productos', true)
on conflict (id) do nothing;
drop policy if exists "fotos productos admin subir" on storage.objects;
drop policy if exists "fotos productos admin cambiar" on storage.objects;
drop policy if exists "fotos productos admin borrar" on storage.objects;
create policy "fotos productos admin subir" on storage.objects for insert to authenticated with check (bucket_id = 'productos' and public.es_admin());
create policy "fotos productos admin cambiar" on storage.objects for update to authenticated using (bucket_id = 'productos' and public.es_admin());
create policy "fotos productos admin borrar" on storage.objects for delete to authenticated using (bucket_id = 'productos' and public.es_admin());

-- Permisos de API para lo nuevo
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
