-- STG POS · Migración 80: candado en la tabla de clientes. Cada quien lee directo solo a los suyos;
-- la caja usa buscar_cliente / cliente_nuevo (79). Si una pantalla vieja intenta dar de alta directo, avisa que hay que refrescar.
set search_path = public;

drop policy if exists "leer autenticados" on clientes;
drop policy if exists "clientes leer" on clientes;
create policy "clientes leer" on clientes for select to authenticated using ((select ve_todos_clientes()) or es_mi_cliente(id));
drop policy if exists "clientes editar" on clientes;
create policy "clientes editar" on clientes for update to authenticated using ((select ve_todos_clientes()) or es_mi_cliente(id));

create or replace function clientes_pantalla_vieja() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and not ve_todos_clientes() then
    raise exception 'Hay una versión nueva del POS. Guarda la venta en espera y refresca la página (F5) para seguir.';
  end if;
  return new;
end $$;
drop trigger if exists clientes_pantalla_vieja on clientes;
create trigger clientes_pantalla_vieja before insert on clientes for each row execute function clientes_pantalla_vieja();
