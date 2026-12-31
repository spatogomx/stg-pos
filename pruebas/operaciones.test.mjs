import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { preparar } from "./ayuda.mjs";
const t = await preparar(); const LL = randomUUID() + randomUUID(), CAJA = randomUUID(), CEL = randomUUID();
const sesion = (s) => t.db.query("select set_config('prueba.sesion',$1,false)", [s]);
const rol = async () => (await t.db.query("select mi_rol() r, es_gerente() g, ve_operaciones() o, puede_rh() h, ve_todos_clientes() c")).rows[0];

test("Operaciones: solo en el equipo autorizado; en la caja sigue siendo asesor", async () => {
  const asesor = { r: "asesor", g: false, o: false, h: false, c: false }, ope = { r: "operaciones", g: true, o: true, h: true, c: true };
  await t.como("ana"); await sesion(CEL);
  await assert.rejects(t.rpc("pedir_equipo_operaciones", LL, "iPhone"), /no tiene Operaciones/);
  await t.raiz(); await t.db.query("update usuarios set ve_operaciones=true where id=$1", [t.ids.ana.id]);
  await t.como("ana"); await sesion(CEL);
  assert.deepEqual(await rol(), asesor);
  assert.equal(await t.rpc("pedir_equipo_operaciones", LL, "iPhone"), "pendiente");
  assert.equal(await t.rpc("entrar_equipo_operaciones", LL), "pendiente");
  assert.deepEqual(await rol(), asesor, "pendiente no abre nada");
  await t.raiz(); const id = await t.uno("select id from equipos_operaciones");
  await t.como("ana");
  await assert.rejects(t.rpc("resolver_equipo_operaciones", id, true), /Solo administración/);
  await assert.rejects(t.db.query("select * from equipos_operaciones"), /permission denied/);
  await assert.rejects(t.db.query("insert into sesiones_operaciones values (gen_random_uuid(),1)"), /permission denied/);
  await t.como("adm"); await t.rpc("resolver_equipo_operaciones", id, true);
  await t.como("ana");
  assert.equal(await t.rpc("entrar_equipo_operaciones", LL), "autorizado");
  assert.deepEqual(await rol(), ope);
  await sesion(CAJA);
  assert.deepEqual(await rol(), asesor, "misma persona en una caja");
  await assert.rejects(t.db.query("select tablero_operaciones(current_date)"));
  assert.equal(await t.rpc("entrar_equipo_operaciones", randomUUID() + randomUUID()), "nuevo");
  await t.como("adm"); await sesion(""); await t.rpc("resolver_equipo_operaciones", id, false);
  await t.como("ana"); await sesion(CEL);
  assert.deepEqual(await rol(), asesor, "al quitarlo se corta de inmediato");
  assert.equal(await t.rpc("entrar_equipo_operaciones", LL), "quitado");
});

test("Operaciones no ve costos ni dinero de dirección", async () => {
  await t.raiz(); await t.db.query("update equipos_operaciones set estatus='autorizado'");
  await t.como("ana"); await sesion(CEL); assert.equal(await t.rpc("entrar_equipo_operaciones", LL), "autorizado"); assert.equal((await rol()).r, "operaciones");
  for (const q of ["select costo from ventas_costo_mp", "select costo from productos", "select costo from venta_items", "select costo from traspaso_items", "select costo_total from traspasos",
    "select costos_productos()", "select dashboard(current_date,current_date)", "select pl(current_date,current_date)", "select nomina_semana(current_date)"])
    await assert.rejects(t.db.query(q), undefined, q);
  for (const q of ["pl_tasas", "pl_gastos", "pl_gastos_fijos", "bitacora", "nomina_ajustes", "nomina_cierres"])
    assert.equal((await t.db.query(`select count(*)::int n from ${q}`)).rows[0].n, 0, q);
  await t.db.query("select id,codigo,total,pagado,cliente_nombre,token from ventas");
});
