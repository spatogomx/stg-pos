-- STG POS · Migración 89: facial de cortesía desde la caja, y los comentarios de la venta ya no son obligatorios.
-- La cortesía queda escrita en el ticket y en la lista "por agendar" de la Agenda hasta que se agendan todos sus faciales.
set search_path = public;

create table if not exists faciales_cortesia (
  id bigserial primary key,
  venta_id bigint not null unique references ventas(id) on delete cascade,
  ubicacion_id int not null references ubicaciones(id),
  cliente_id int not null references clientes(id),
  cantidad int not null check (cantidad between 1 and 12),
  doble boolean not null default false,
  fecha_tentativa date,
  creado timestamptz not null default now(),
  cerrada timestamptz,
  cerrada_por uuid references usuarios(id)
);
alter table faciales_cortesia enable row level security;
revoke all on faciales_cortesia from public, anon, authenticated;
create index if not exists faciales_cortesia_cliente on faciales_cortesia (cliente_id) where cerrada is null;
alter table citas add column if not exists cortesia_id bigint references faciales_cortesia(id) on delete set null;
create index if not exists citas_cortesia on citas (cortesia_id) where cortesia_id is not null;

create or replace function texto_cortesia(f jsonb) returns text language sql immutable set search_path = public as $$
  select case when f is null or jsonb_typeof(f) <> 'object' then null else
    concat(n, case when n = 1 then ' facial' else ' faciales' end, case when d then case when n = 1 then ' doble' else ' dobles' end end, ' de cortesía',
      case when dia is null then ', por agendar' else ', fecha tentativa ' || extract(day from dia) || ' de ' ||
        (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from dia)::int] || ' de ' || extract(year from dia) end) end
  from (select coalesce((f->>'cantidad')::int, 1) n, coalesce((f->>'doble')::boolean, false) d, nullif(f->>'fecha', '')::date dia) x
$$;

do $$
declare v_def text; v_ini text; r record;
begin
  v_def := pg_get_functiondef('registrar_venta(jsonb)'::regprocedure);
  if v_def ~ 'faciales_cortesia' then return; end if;
  for r in select * from (values
    ($a$if length(trim(coalesce(p->>'comentarios',''))) < 3 then raise exception 'Los comentarios son obligatorios'; end if;$a$,
     $b$if jsonb_typeof(p->'facial_cortesia') = 'object' then
    if nullif(p->>'cliente_id','') is null then raise exception 'Elige al cliente para darle el facial de cortesía'; end if;
    if coalesce((p->'facial_cortesia'->>'cantidad')::int, 1) not between 1 and 12 then raise exception 'Los faciales de cortesía van de 1 a 12'; end if;
  end if;$b$),
    ($a$v_total, trim(p->>'comentarios'))$a$,
     $b$v_total, nullif(concat_ws(E'\n', texto_cortesia(p->'facial_cortesia'), nullif(trim(p->>'comentarios'), '')), ''))$b$),
    ($a$return jsonb_build_object('id', v_id, 'codigo', v_codigo, 'total', v_total,$a$,
     $b$if jsonb_typeof(p->'facial_cortesia') = 'object' then
    insert into faciales_cortesia (venta_id, ubicacion_id, cliente_id, cantidad, doble, fecha_tentativa)
    values (v_id, v_ubic, (p->>'cliente_id')::int, coalesce((p->'facial_cortesia'->>'cantidad')::int, 1), coalesce((p->'facial_cortesia'->>'doble')::boolean, false), nullif(p->'facial_cortesia'->>'fecha', '')::date);
  end if;
  return jsonb_build_object('id', v_id, 'codigo', v_codigo, 'total', v_total,$b$)) t(antes, despues) loop
    v_ini := v_def; v_def := replace(v_def, r.antes, r.despues);
    if v_def = v_ini then raise exception 'registrar_venta cambió: no encontré «%»', left(r.antes, 60); end if;
  end loop;
  execute v_def;
end $$;

-- Lo que falta por agendar en una sucursal (o de un cliente)
create or replace function cortesias_por_agendar(p_ubic int) returns table (
  id bigint, cliente_id int, cliente text, telefono text, codigo text, fecha timestamptz, cantidad int, faltan int, doble boolean, fecha_tentativa date, asesores text)
language sql stable security definer set search_path = public as $$
  select f.id, f.cliente_id, c.nombre, tapar_telefono(c.telefono), v.codigo, v.fecha, f.cantidad, f.cantidad - a.n, f.doble, f.fecha_tentativa,
         (select string_agg(u.nombre, ', ' order by va.porcentaje desc) from venta_asesores va join usuarios u on u.id = va.usuario_id where va.venta_id = v.id)
    from faciales_cortesia f join ventas v on v.id = f.venta_id join clientes c on c.id = f.cliente_id
    cross join lateral (select count(*)::int n from citas ci where ci.cortesia_id = f.id and ci.estatus not in ('cancelada', 'no_asistio')) a
   where mi_usuario() is not null and f.ubicacion_id = p_ubic and f.cerrada is null and v.estatus not in ('cancelada', 'devuelta') and a.n < f.cantidad
   order by f.fecha_tentativa nulls last, f.id
$$;
revoke all on function cortesias_por_agendar(int) from public, anon;
grant execute on function cortesias_por_agendar(int) to authenticated;

-- Quitarla de la lista (ya se dio, o el cliente no la quiso). Queda en la bitácora.
create or replace function cerrar_cortesia(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
declare f record;
begin
  if mi_usuario() is null then raise exception 'Sesión no válida'; end if;
  update faciales_cortesia set cerrada = now(), cerrada_por = mi_usuario() where id = p_id and cerrada is null returning * into f;
  if f.id is null then raise exception 'Esa cortesía ya no está pendiente'; end if;
  perform anotar('cortesia_cerrada', f.ubicacion_id, (select codigo from ventas where id = f.venta_id), jsonb_build_object('cantidad', f.cantidad));
end $$;
revoke all on function cerrar_cortesia(bigint) from public, anon;
grant execute on function cerrar_cortesia(bigint) to authenticated;

-- La cita debe ser del mismo cliente. Si la agenda el call center, se descuenta sola de su cortesía pendiente.
create or replace function ligar_cortesia() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cortesia_id is not null then
    if not exists (select 1 from faciales_cortesia f where f.id = new.cortesia_id and f.cliente_id = new.cliente_id
        and f.cantidad > (select count(*) from citas where cortesia_id = f.id and estatus not in ('cancelada', 'no_asistio'))) then
      raise exception 'Esa cortesía ya se agendó completa o es de otro cliente'; end if;
  elsif new.oportunidad_id is not null and new.cliente_id is not null then
    select f.id into new.cortesia_id from faciales_cortesia f join ventas v on v.id = f.venta_id
     where f.cliente_id = new.cliente_id and f.cerrada is null and v.estatus not in ('cancelada', 'devuelta')
       and f.cantidad > (select count(*) from citas where cortesia_id = f.id and estatus not in ('cancelada', 'no_asistio')) order by f.id limit 1;
  end if;
  return new;
end $$;
revoke all on function ligar_cortesia() from public, anon, authenticated;
drop trigger if exists trg_ligar_cortesia on citas;
create trigger trg_ligar_cortesia before insert on citas for each row execute function ligar_cortesia();

-- El facial suelto va con los demás faciales en el filtro de marcas
update productos set proveedor = 'STG - Faciales' where nombre = 'S - FACIAL' and es_servicio and proveedor = 'Aparatos';
