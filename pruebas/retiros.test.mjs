import test from "node:test";
import assert from "node:assert/strict";
import { preparar } from "./ayuda.mjs";
const t = await preparar();
await t.raiz();
await t.db.exec("create or replace function hoy_mx() returns date language sql stable as $$ select date '2027-01-20' $$");
const sat = Number(await t.uno("select id from ubicaciones where tipo = 'isla' and activa and id <> $1 order by id limit 1", [t.isla]));
const cierre = (u, dia, retiro, extra = {}) => t.db.query("insert into turnos (ubicacion_id,fecha,efectivo_inicial,cerrado,retiro,cierre_automatico,divisas_contadas) values ($1,$2,1000,$3,$4,$5,$6)",
  [u, dia, extra.abierto ? null : "2027-01-02", retiro, !!extra.auto, extra.divisas ? JSON.stringify(extra.divisas) : null]);
await cierre(t.isla, "2026-12-31", 999); await cierre(t.isla, "2027-01-01", 500); await cierre(sat, "2027-01-01", 1200); await cierre(t.isla, "2027-01-02", 0);
await cierre(t.isla, "2027-01-03", 0, { auto: true }); await cierre(t.isla, "2027-01-04", 0, { divisas: { USD: 40 } }); await cierre(t.isla, "2027-01-05", 700, { abierto: true });
const c = (dia, u = t.isla) => ({ dia, ubicacion_id: u });
const mes = async () => { await t.como("adm"); return t.rpc("retiros_mes", "2027-01-01"); };
const sobre = async (dia, u = t.isla) => (await mes()).sobres.find((s) => s.dia === dia && s.ubicacion_id === u);
const marcar = async (l, estado, por = null, rec = null, nota = null, monto = null) => { await t.como("adm"); return t.rpc("retiros_marcar", l, estado, por, rec, nota, monto); };
const conc = async (dia) => { await t.raiz(); return t.uno("select recibido from conciliaciones where dia=$1 and ubicacion_id=$2 and medio='efectivo'", [dia, t.isla]); };

test("retiros: solo administración ve y mueve, y nadie toca la tabla directo", async () => {
  for (const q of ["ana", "gina"]) { await t.como(q);
    await assert.rejects(t.rpc("retiros_mes", "2027-01-01"), /Solo administración/); await assert.rejects(t.rpc("retiros_marcar", [c("2027-01-01")], "recibido"), /Solo administración/);
    await assert.rejects(t.rpc("retiros_historia", "2027-01-01", t.isla), /Solo administración/); }
  await t.como("adm"); await assert.rejects(t.db.query("select * from retiros"), /permission denied/); await assert.rejects(t.db.query("select * from retiros_sobres('2027-01-01','2027-01-31')"), /permission denied/);
});
test("retiros: los sobres salen solos del cierre, desde el 1 de enero", async () => {
  const m = await mes(); assert.deepEqual(m.pendientes.map((s) => s.dia), ["2027-01-01", "2027-01-01", "2027-01-04"]);
  assert.ok(!m.sobres.some((s) => s.dia < "2027-01-01")); assert.equal((await sobre("2027-01-02")).hay_sobre, false); assert.equal((await sobre("2027-01-03")).monto, null); assert.equal((await sobre("2027-01-05")).monto, null, "abierto todavía no cuenta");
  await t.como("adm"); assert.equal((await t.rpc("retiros_mes", "2026-12-01")).sobres.length, 0);
});
test("retiros: varios a la vez, y recibido con faltante llega a la conciliación", async () => {
  assert.equal(Number(await marcar([c("2027-01-01"), c("2027-01-01", sat)], "retirado", "Gus")), 2);
  await assert.rejects(marcar([c("2027-01-01")], "retirado"), /Falta quién/); await assert.rejects(marcar([c("2027-01-01"), c("2027-01-04")], "recibido", null, 5), /sobre por sobre/);
  await marcar([c("2027-01-01")], "recibido", null, 450, "faltó"); const s = await sobre("2027-01-01");
  assert.equal(s.estado, "recibido"); assert.equal(s.por, "Gus"); assert.equal(Number(s.recibido), 450); assert.equal(Number(s.monto), 500); assert.equal(Number(await conc("2027-01-01")), 450);
  await marcar([c("2027-01-01"), c("2027-01-01", sat)], "recibido"); assert.equal(Number((await sobre("2027-01-01")).recibido), 450, "no borra lo ya contado"); assert.equal(Number((await sobre("2027-01-01", sat)).recibido), 1200);
  await t.como("adm"); const h = await t.rpc("retiros_historia", "2027-01-01", t.isla); assert.deepEqual(h.map((x) => x.detalle.estado), ["recibido", "recibido", "retirado"]);
});
test("retiros: regresar de etapa quita lo recibido; robo queda en cero", async () => {
  await marcar([c("2027-01-01")], "en_sucursal"); const s = await sobre("2027-01-01"); assert.equal(s.por, null); assert.equal(s.recibido, null); assert.equal(await conc("2027-01-01"), undefined);
  await marcar([c("2027-01-01")], "robo"); assert.equal(Number(await conc("2027-01-01")), 0); assert.ok(!(await mes()).pendientes.some((x) => x.dia === "2027-01-01"));
});
test("retiros: sin monto lo pide; a mano se puede capturar; fechas fuera no pasan", async () => {
  await assert.rejects(marcar([c("2027-01-03")], "recibido"), /no tiene monto/); await assert.rejects(marcar([c("2027-01-10")], "recibido"), /no tiene monto/);
  await marcar([c("2027-01-03")], "no_retirado", null, null, null, 300); assert.equal(Number((await sobre("2027-01-03")).monto), 300);
  await marcar([c("2027-01-03")], "recibido"); assert.equal(Number((await sobre("2027-01-03")).recibido), 300, "conserva el monto a mano");
  await marcar([c("2027-01-10")], "recibido", null, null, null, 80); assert.equal(Number((await sobre("2027-01-10")).monto), 80, "día sin turno en STG POS");
  await marcar([c("2027-01-04")], "recibido"); assert.equal((await sobre("2027-01-04")).estado, "recibido");
  await assert.rejects(marcar([c("2026-12-31")], "recibido", null, null, null, 5), /1 de enero/); await assert.rejects(marcar([c("2027-01-21")], "recibido", null, null, null, 5), /todavía no llega/);
});
