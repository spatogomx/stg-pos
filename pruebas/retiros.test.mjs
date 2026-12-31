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
  await t.como("adm"); assert.equal(m.prueba, false);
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
  await assert.rejects(marcar([c("2026-11-30")], "recibido", null, null, null, 5), /empieza en diciembre/); await assert.rejects(marcar([c("2027-01-21")], "recibido", null, null, null, 5), /todavía no llega/);
});
test("retiros: diciembre es prueba, respeta la hoja y no toca enero ni la conciliación", async () => {
  await t.raiz(); const v = await t.uno("insert into ventas (codigo,ubicacion_id,tipo,estatus,total) values ('DIC-1',$1,'venta','liquidada',1500) returning id", [t.isla]);
  await t.db.query("insert into pagos (venta_id, ubicacion_id, metodo, monto, fecha) values ($2,$1,'efectivo',640,'2026-12-29 18:00-06'), ($2,$1,'efectivo',-40,'2026-12-29 19:00-06'), ($2,$1,'tarjeta_credito',900,'2026-12-29 18:00-06')", [t.isla, v]);
  const antes = (await mes()).pendientes.length, dic = async () => { await t.como("adm"); return t.rpc("retiros_mes", "2026-12-01"); };
  const d = await dic(), de = (dia) => d.sobres.find((s) => s.dia === dia && s.ubicacion_id === t.isla);
  assert.equal(d.prueba, true); assert.equal(d.sobres.filter((s) => s.estado === "recibido").length, 37); assert.equal(Number(d.efectivo_dia["2026-12-07"]), 14180);
  assert.equal(de("2026-12-01").recibido, null, "la hoja no trae monto"); assert.equal(Number(de("2026-12-29").monto), 600, "efectivo cobrado menos devuelto"); assert.equal(de("2026-12-29").estado, "en_sucursal"); assert.equal(Number(de("2026-12-31").monto), 0, "no usa el sobre");
  await marcar([c("2026-12-01")], "recibido", null, 2000, null, 2000); assert.equal(Number((await dic()).sobres.find((s) => s.dia === "2026-12-01" && s.ubicacion_id === t.isla).monto), 2000);
  assert.equal(await conc("2026-12-01"), undefined); assert.equal((await mes()).pendientes.length, antes);
  await t.como("gina"); await assert.rejects(t.rpc("retiros_mes", "2026-12-01"), /Solo administración/); await assert.rejects(t.db.query("select * from retiros_efectivo_dia"), /permission denied/);
});
test("retiros: cerrar y reabrir el mismo día da un solo sobre con la suma", async () => {
  await t.raiz();
  await cierre(sat, "2027-01-06", 300, { divisas: { USD: 10 } }); await cierre(sat, "2027-01-06", 450, { divisas: { USD: 5 } });
  await cierre(sat, "2027-01-07", 200); await cierre(sat, "2027-01-07", 0, { auto: true });
  await cierre(sat, "2027-01-08", 0); await cierre(sat, "2027-01-08", 0, { auto: true });
  await cierre(sat, "2027-01-09", 100); await cierre(sat, "2027-01-09", 0, { abierto: true });
  const v = await t.uno("select id from ventas where codigo = 'DIC-1'");
  await cierre(sat, "2026-12-28", 0); await cierre(sat, "2026-12-28", 0); await t.db.query("insert into pagos (venta_id, ubicacion_id, metodo, monto, fecha) values ($1,$2,'efectivo',100,'2026-12-28 13:00-06')", [v, sat]);
  const m = await mes(), de = (dia) => m.sobres.filter((s) => s.dia === dia && s.ubicacion_id === sat);
  for (const d of ["2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"]) assert.equal(de(d).length, 1, d);
  assert.equal(Number(de("2027-01-06")[0].monto), 750); assert.equal(Number(de("2027-01-06")[0].divisas.USD), 15);
  assert.equal(Number(de("2027-01-07")[0].monto), 200); assert.equal(de("2027-01-08")[0].monto, null, "falta el monto"); assert.equal(de("2027-01-09")[0].cerrado, false); assert.equal(de("2027-01-09")[0].monto, null);
  const d = (await t.rpc("retiros_mes", "2026-12-01")).sobres.filter((s) => s.dia === "2026-12-28" && s.ubicacion_id === sat); assert.equal(d.length, 1); assert.equal(Number(d[0].monto), 100);
  await marcar([c("2027-01-06", sat)], "recibido"); assert.equal(Number((await sobre("2027-01-06", sat)).recibido), 750);
});
