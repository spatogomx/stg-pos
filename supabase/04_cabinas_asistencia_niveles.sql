-- STG POS · Migración 04 (11-dic-2026): cabinas reales, facial en islas, asistencia protegida y ajustes de niveles.
-- Incluye todo lo de la 03, así que basta con correr esta.

-- ───────── Cabinas / espacio de facial ─────────
update ubicaciones set cabinas = 3 where nombre = 'STG Satélite';
update ubicaciones set cabinas = 2 where nombre = 'Santa Fe';
update ubicaciones set cabinas = 1 where tipo = 'isla';     -- en islas no hay cabina: se agenda como "Facial"

-- ───────── Asistencia: una vez marcada, solo gerente o admin la cambia ─────────
create or replace function validar_cita() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.estatus in ('asistio','no_asistio') and new.estatus is distinct from old.estatus and not es_gerente() then
    raise exception 'La asistencia ya está marcada. Solo un gerente puede cambiarla.';
  end if;
  if new.estatus <> 'cancelada' and exists (
    select 1 from citas c
    where c.ubicacion_id = new.ubicacion_id and c.cabina = new.cabina and c.id <> coalesce(new.id, -1)
      and c.estatus <> 'cancelada'
      and tstzrange(c.inicio, c.inicio + make_interval(mins => c.duracion_min)) &&
          tstzrange(new.inicio, new.inicio + make_interval(mins => new.duracion_min))
  ) then
    raise exception 'Ya hay una cita en ese espacio a esa hora';
  end if;
  if new.creado_por is null then new.creado_por := mi_usuario(); end if;
  return new;
end $$;

-- ───────── Escala tienda N4 (22.5 / 25 / 27.5 %) ─────────
update comision_tramos set porcentaje = 22.5 where esquema = 'tienda_semanal' and nivel = 'N4' and desde = 0;
update comision_tramos set porcentaje = 25   where esquema = 'tienda_semanal' and nivel = 'N4' and desde = 40000;
update comision_tramos set porcentaje = 27.5 where esquema = 'tienda_semanal' and nivel = 'N4' and desde = 60000;

-- ───────── Asesores que faltaban ─────────
insert into usuarios (usuario, nombre) values ('daniel.l', 'Daniel.L') on conflict (usuario) do nothing;

-- ───────── Niveles según "Comisiones Diciembre 2026" + indicaciones de Tom (11-dic) ─────────
with niveles(usuario, nivel, esquema) as (values
  ('angel.a',    'N3', 'islas_diario'),      -- ANGEL
  ('angy',       'N3', 'islas_diario'),      -- ANGY G
  ('angelicaz',  'N4', 'islas_diario'),      -- ANGY.ZAM
  ('danielm',    'N3', 'islas_diario'),
  ('daniel.l',   'N3', 'islas_diario'),      -- DANIEL G (rotativo)
  ('diegop',     'N4', 'islas_diario'),
  ('aylin',      'N3', 'islas_diario'),
  ('monse1',     'N3', 'islas_diario'),
  ('octavio.j',  'N5', 'islas_diario'),
  ('vania',      'N5', 'islas_diario'),
  ('wero',       'N5', 'islas_diario'),
  ('will',       'N3', 'islas_diario'),
  ('leom',       'N5', 'hibrido_medio_iva'), -- LeoM y Brandon: islas ÷1.08 en tienda
  ('brandon.p',  'N5', 'hibrido_medio_iva'),
  ('axel.v',     'N1', 'islas_diario'),
  ('damian',     'N5', 'islas_diario'),
  ('nicole.a',   'N1', 'islas_diario'),
  ('odalys.go',  'N1', 'islas_diario'),
  ('odaliz',     'N5', 'islas_diario'),
  ('jacque',     'N4', 'islas_diario'),
  ('jimenar',    'N3', 'islas_diario'),
  ('vanessa.r',  'N1', 'islas_diario'),
  ('claudia',    'N5', 'tienda_semanal'),
  ('nataliae',   'N3', 'tienda_semanal'),
  ('jenny.c',    'N3', 'tienda_semanal'),
  ('karime',     'N5', 'tienda_semanal'),
  ('diego.z',    'N5', 'tienda_semanal'),
  ('bryan.d',    'N5', 'islas_diario'),
  ('jaime1',     'N1', 'islas_diario'),
  ('fany.v',     'N2', 'islas_diario'),      -- Fany nueva (la Fany con esquema especial ya se retiró)
  ('yuval',      'N5', 'islas_diario'),
  ('nadia',      'N5', 'islas_diario')
)
update usuarios u set nivel = n.nivel, esquema = n.esquema::esquema_comision
from niveles n where u.usuario = n.usuario;

select u.nombre, u.usuario, u.nivel, u.esquema from usuarios u where u.activo order by u.esquema, u.nivel desc, u.nombre;
