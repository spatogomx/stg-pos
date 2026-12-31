-- STG POS · Migración 82: desde la 68 (se cerró cabina_estado a la app) nadie podía agendar desde la Agenda:
-- la revisión de la cita corre con los permisos de quien agenda. Ahora corre con los del sistema.
alter function public.validar_cita() security definer set search_path = public;
