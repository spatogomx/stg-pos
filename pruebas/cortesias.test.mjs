// Facial de cortesía desde la caja: ticket, lista por agendar, cita ligada, cancelación. Comentarios opcionales.
import test from "node:test";
import assert from "node:assert/strict";
import { preparar } from "./ayuda.mjs";
const t = await preparar();
const pend = async () => { await t.como("ana"); return (await t.db.query("select * from cortesias_por_agendar($1)", [t.isla])).rows; };
const com = async (id) => { await t.raiz(); return t.uno("select comentarios from ventas where id=$1", [id]); };
const cita = (c, hora, extra = {}) => { const d = { ubicacion_id: t.isla, cabina: 1, inicio: `2027-03-0${hora}T18:00:00Z`, cliente_id: t.cliente, cliente_nombre: "Clienta", cortesia_id: c, ...extra };
  return t.uno(`insert into citas (${Object.keys(d).join(",")}) values (${Object.keys(d).map((_, i) => "$" + (i + 1)).join(",")}) returning id`, Object.values(d)); };

test("sin comentarios se puede vender; con cortesía queda en ticket y agenda", async () => {
  await t.abrir(1000); await t.raiz(); await t.db.query("update ubicaciones set cabinas=1 where id=$1", [t.isla]); await t.como("ana");
  const a = await t.rpc("registrar_venta_unica", { ...t.venta({ comentarios: "" }), clave: "s1", facial_cortesia: null });
  assert.equal(await com(a.id), null);
  assert.equal((await pend()).length, 0);
  const v = await t.rpc("registrar_venta_unica", { ...t.venta({ comentarios: "viene con su mamá" }), clave: "s2", facial_cortesia: { cantidad: 2, doble: true, fecha: "2027-03-05" } });
  assert.equal(await com(v.id), "2 faciales dobles de cortesía, fecha tentativa 5 de marzo de 2027\nviene con su mamá");
  await t.como("ana"); await t.rpc("registrar_venta_unica", { ...t.venta(), clave: "s2", facial_cortesia: { cantidad: 2 } }); // doble clic
  const [p] = await pend(); assert.deepEqual([(await pend()).length, p.faltan, p.doble, p.asesores], [1, 2, true, "prueba_ana"]);
  assert.ok(!p.telefono.includes("5511223344"));
  await cita(p.id, 1); assert.equal((await pend())[0].faltan, 1);
  const c2 = await cita(p.id, 2); assert.equal((await pend()).length, 0);
  await assert.rejects(cita(p.id, 3), /ya se agendó completa/);
  await t.db.query("update citas set estatus='cancelada' where id=$1", [c2]); assert.equal((await pend())[0].faltan, 1);
  await t.rpc("cerrar_cortesia", p.id); assert.equal((await pend()).length, 0);
});
test("apartado con cortesía, cliente obligatorio y venta cancelada", async () => {
  await t.como("ana");
  await assert.rejects(t.rpc("registrar_venta", t.venta({ cliente_id: null, facial_cortesia: { cantidad: 1 } })), /Elige al cliente/);
  await assert.rejects(t.rpc("registrar_venta", t.venta({ facial_cortesia: { cantidad: 99 } })), /de 1 a 12/);
  const v = await t.rpc("registrar_venta", t.venta({ tipo: "apartado", pagos: [{ metodo: "efectivo", monto: 300 }], comentarios: null, facial_cortesia: { cantidad: 1, doble: false, fecha: "" } }));
  assert.equal(await com(v.id), "1 facial de cortesía, por agendar");
  assert.equal((await pend()).length, 1);
  await assert.rejects(t.db.query("select * from faciales_cortesia"), /permission denied/);
  await t.como("adm"); await t.rpc("cancelar_venta", v.id, "se arrepintió"); assert.equal((await pend()).length, 0);
});
test("la nota del producto la lee el equipo, pero el costo sigue cerrado", async () => {
  await t.raiz(); await t.db.query("update productos set nota='Garantía de por vida' where id=$1", [t.A]);
  await t.como("ana"); assert.equal(await t.uno("select nota from productos where id=$1", [t.A]), "Garantía de por vida");
  await assert.rejects(t.db.query("select costo from productos"), /permission denied/);
  await t.db.query("update productos set nota='x' where id=$1", [t.A]).catch(() => {});
  assert.equal(await t.uno("select nota from productos where id=$1", [t.A]), "Garantía de por vida");
});
