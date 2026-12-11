-- STG POS · Migración 07 (11-dic-2026): testers con foto obligatoria + notificaciones al celular

-- ───────── Productos que llevan tester ─────────
alter table productos add column if not exists lleva_tester boolean not null default true;
update productos set lleva_tester = false where proveedor = 'Aparatos';

-- ───────── Testers ─────────
create table if not exists testers (
  id bigserial primary key,
  ubicacion_id int not null references ubicaciones,
  producto_id int not null references productos,
  abierto timestamptz not null default now(),
  abierto_por uuid references usuarios,
  foto_url text not null,
  comentario text,
  activo boolean not null default true,
  cerrado timestamptz,
  cerrado_por uuid references usuarios,
  motivo_cierre text
);
create index if not exists testers_sucursal on testers (ubicacion_id, activo);
alter table testers enable row level security;
drop policy if exists "testers leer" on testers;
create policy "testers leer" on testers for select to authenticated using (true);

create or replace function abrir_tester(p_ubic int, p_prod int, p_foto text, p_com text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_prod record;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if coalesce(trim(p_foto), '') = '' then raise exception 'La foto del tester es obligatoria'; end if;
  select * into v_prod from productos where id = p_prod;
  if not v_prod.lleva_tester then raise exception '% no lleva tester', v_prod.nombre; end if;
  insert into testers (ubicacion_id, producto_id, abierto_por, foto_url, comentario)
  values (p_ubic, p_prod, mi_usuario(), p_foto, p_com) returning id into v_id;
  perform mover_inventario(p_ubic, p_prod, -1, 'tester', 'TS-' || v_id, p_com);
  return v_id;
end $$;

create or replace function cerrar_tester(p_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indica por qué se da de baja'; end if;
  update testers set activo = false, cerrado = now(), cerrado_por = mi_usuario(), motivo_cierre = p_motivo
  where id = p_id and activo;
end $$;

-- Fotos de testers
insert into storage.buckets (id, name, public) values ('testers', 'testers', true) on conflict (id) do nothing;
drop policy if exists "fotos testers subir" on storage.objects;
create policy "fotos testers subir" on storage.objects for insert to authenticated with check (bucket_id = 'testers');

-- ───────── Notificaciones ─────────
create table if not exists push_subs (
  id bigserial primary key,
  usuario_id uuid not null references usuarios on delete cascade,
  endpoint text unique not null,
  p256dh text not null,
  auth text not null,
  dispositivo text,
  creado timestamptz not null default now()
);
alter table push_subs enable row level security;
drop policy if exists "subs propias" on push_subs;
create policy "subs propias" on push_subs for all to authenticated using (usuario_id = mi_usuario()) with check (usuario_id = mi_usuario());

create table if not exists notif_prefs (
  usuario_id uuid not null references usuarios on delete cascade,
  evento text not null,
  activo boolean not null,
  primary key (usuario_id, evento)
);
alter table notif_prefs enable row level security;
drop policy if exists "prefs propias" on notif_prefs;
create policy "prefs propias" on notif_prefs for all to authenticated using (usuario_id = mi_usuario()) with check (usuario_id = mi_usuario());

-- Registro para no mandar dos veces el mismo aviso
create table if not exists notif_enviadas (
  evento text not null,
  ref text not null,
  enviado timestamptz not null default now(),
  primary key (evento, ref)
);
alter table notif_enviadas enable row level security;

-- Llaves del servidor (solo las lee el servidor con su llave privada; ninguna política para la app)
create table if not exists app_secretos (clave text primary key, valor text not null);
alter table app_secretos enable row level security;
revoke all on app_secretos from anon, authenticated;
revoke all on notif_enviadas from anon, authenticated;

insert into config values ('umbral_venta_grande', '15000') on conflict (clave) do nothing;
insert into config values ('hora_limite_apertura', '"11:30"') on conflict (clave) do nothing;

grant select, insert, update, delete on testers, push_subs, notif_prefs to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function abrir_tester(int, int, text, text), cerrar_tester(bigint, text) to authenticated;

-- ───────── Foto del tester desde el celular con código QR ─────────
create table if not exists tester_solicitudes (
  token uuid primary key default gen_random_uuid(),
  ubicacion_id int not null references ubicaciones,
  producto_id int not null references productos,
  solicitado_por uuid not null references usuarios,
  comentario text,
  creado timestamptz not null default now(),
  expira timestamptz not null default now() + interval '15 minutes',
  tester_id bigint references testers
);
alter table tester_solicitudes enable row level security;
drop policy if exists "solicitudes leer" on tester_solicitudes;
create policy "solicitudes leer" on tester_solicitudes for select to authenticated using (true);

-- El asesor pide abrir un tester: se genera un código de un solo uso
create or replace function solicitar_tester(p_ubic int, p_prod int, p_com text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_prod record; v_token uuid;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  select * into v_prod from productos where id = p_prod;
  if not v_prod.lleva_tester then raise exception '% no lleva tester', v_prod.nombre; end if;
  insert into tester_solicitudes (ubicacion_id, producto_id, solicitado_por, comentario)
  values (p_ubic, p_prod, mi_usuario(), p_com) returning token into v_token;
  return v_token;
end $$;

-- El servidor la completa cuando llega la foto del celular (no se puede llamar desde la app)
create or replace function completar_tester(p_token uuid, p_foto text)
returns bigint language plpgsql security definer set search_path = public as $$
declare s record; v_id bigint; v_antes int;
begin
  select * into s from tester_solicitudes where token = p_token for update;
  if s is null then raise exception 'Código no válido'; end if;
  if s.tester_id is not null then raise exception 'Este código ya se usó'; end if;
  if s.expira < now() then raise exception 'El código caducó; genera otro en la caja'; end if;
  if coalesce(trim(p_foto), '') = '' then raise exception 'Falta la foto'; end if;
  insert into testers (ubicacion_id, producto_id, abierto_por, foto_url, comentario)
  values (s.ubicacion_id, s.producto_id, s.solicitado_por, p_foto, s.comentario) returning id into v_id;
  insert into inventario (ubicacion_id, producto_id, cantidad) values (s.ubicacion_id, s.producto_id, 0) on conflict do nothing;
  select cantidad into v_antes from inventario where ubicacion_id = s.ubicacion_id and producto_id = s.producto_id for update;
  update inventario set cantidad = v_antes - 1 where ubicacion_id = s.ubicacion_id and producto_id = s.producto_id;
  insert into movimientos_inventario (ubicacion_id, producto_id, tipo, cambio, antes, despues, usuario_id, referencia, comentario)
  values (s.ubicacion_id, s.producto_id, 'tester', -1, v_antes, v_antes - 1, s.solicitado_por, 'TS-' || v_id, s.comentario);
  update tester_solicitudes set tester_id = v_id where token = p_token;
  return v_id;
end $$;

grant select on tester_solicitudes to authenticated;
grant execute on function solicitar_tester(int, int, text) to authenticated;
revoke all on function completar_tester(uuid, text) from public, anon, authenticated;
