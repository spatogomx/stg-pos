-- STG POS · Migración 03: niveles y esquemas de asesores según "Comisiones Diciembre 2026" (machote)
-- y corrección de la escala de tienda N4 (22.5 / 25 / 27.5 %).

update comision_tramos set porcentaje = 22.5 where esquema = 'tienda_semanal' and nivel = 'N4' and desde = 0;
update comision_tramos set porcentaje = 25   where esquema = 'tienda_semanal' and nivel = 'N4' and desde = 40000;
update comision_tramos set porcentaje = 27.5 where esquema = 'tienda_semanal' and nivel = 'N4' and desde = 60000;

with niveles(usuario, nivel, esquema) as (values
  -- Equipo Norte (islas, escala diaria)
  ('angy',       'N3', 'islas_diario'),      -- ANGY G
  ('angelicaz',  'N4', 'islas_diario'),      -- ANGY.ZAM
  ('danielm',    'N3', 'islas_diario'),
  ('diegop',     'N4', 'islas_diario'),
  ('aylin',      'N3', 'islas_diario'),
  ('monse1',     'N3', 'islas_diario'),
  ('octavio.j',  'N5', 'islas_diario'),
  ('vania',      'N5', 'islas_diario'),
  ('wero',       'N5', 'islas_diario'),
  ('will',       'N3', 'islas_diario'),      -- WIL
  ('leom',       'N5', 'hibrido_medio_iva'), -- LEOM satip: escala de islas ÷1.08 en tienda
  -- Equipo CDMX
  ('axel.v',     'N1', 'islas_diario'),
  ('damian',     'N5', 'islas_diario'),
  ('nicole.a',   'N1', 'islas_diario'),
  ('odalys.go',  'N1', 'islas_diario'),      -- ODALYS G
  ('odaliz',     'N5', 'islas_diario'),      -- ODALYZ
  ('jacque',     'N4', 'islas_diario'),      -- JACQUELINE
  ('jimenar',    'N3', 'islas_diario'),
  ('vanessa.r',  'N1', 'islas_diario'),
  -- Tiendas STG: personal fijo (escala semanal de tienda)
  ('claudia',    'N5', 'tienda_semanal'),
  ('nataliae',   'N3', 'tienda_semanal'),
  ('jenny.c',    'N3', 'tienda_semanal'),
  ('karime',     'N5', 'tienda_semanal'),
  ('diego.z',    'N5', 'tienda_semanal'),
  -- Tiendas STG: no fijos (escala diaria de islas)
  ('bryan.d',    'N5', 'islas_diario'),      -- BRAYAND
  ('jaime1',     'N1', 'islas_diario'),
  ('fany.v',     'N2', 'islas_diario'),
  -- Administración
  ('yuval',      'N5', 'islas_diario'),
  ('nadia',      'N5', 'islas_diario')
)
update usuarios u set nivel = n.nivel, esquema = n.esquema::esquema_comision
from niveles n where u.usuario = n.usuario;

-- Revisión: quién quedó sin nivel del machote (se paga como N1)
select usuario, nombre, nivel, esquema from usuarios where activo order by nivel, nombre;
