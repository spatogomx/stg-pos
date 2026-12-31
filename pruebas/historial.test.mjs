// Historial importado de sucursales cerradas: entra una sola vez, sin mover el CRM ni ligar clientas por adivinanza.
import test from "node:test";
import assert from "node:assert/strict";
import { preparar } from "./ayuda.mjs";
const t = await preparar();
const una = (o) => ({ suc: "Cerrada 1", ubic_mp: "916", fecha: "2024-03-10 12:00:00", cli_seguro: true, ases: ["Ana"], total: 1000, pagado: 1000, tipo: "venta", estatus: "liquidada", costo: 77, ...o });

test("entra, no se duplica y no abre CRM ni vencimientos", async () => {
  await t.raiz();
  await t.db.query("insert into clientes (nombre) values ('Unica Persona Prueba'),('Repetida Persona Prueba'),('Repetida Persona Prueba'),('Solita')");
  const crm = await t.uno("select count(*) from crm_oportunidades");
  await t.como("adm");
  const p = JSON.stringify([una({ codigo: "9-1LC916", cli: "unica persona prueba" }), una({ codigo: "9-2LC916", cli: "Repetida Persona Prueba" }), una({ codigo: "9-3LC916", cli: "Solita" }),
    una({ codigo: "9-4LC916", cli: "Nadie Conocida", tipo: "apartado", estatus: "cancelada", pagado: 100, abonos: [{ ref: "LW1S1", fecha: "2024-03-10 12:00:00", monto: 100 }] }),
    una({ codigo: "9-5LC916", cli: "", tipo: "apartado", estatus: "abierta", pagado: 300, abonos: [{ ref: "LW2S1", fecha: "2024-03-10 12:00:00", monto: 100 }, { ref: "LW2S2", fecha: "2024-04-10 12:00:00", monto: 200 }] })]);
  assert.equal(Number(await t.rpc("importar_historial", p)), 5);
  assert.equal(Number(await t.rpc("importar_historial", p)), 0);
  await t.raiz();
  const v = (await t.db.query("select codigo,cliente_id,pagado::int pagado,estatus,fecha_limite from ventas where codigo like '%LC916' order by codigo")).rows;
  assert.deepEqual(v.map((x) => !!x.cliente_id), [true, false, false, false, false]);
  assert.deepEqual(v.map((x) => x.pagado), [1000, 1000, 1000, 100, 300]);
  assert.deepEqual(v.map((x) => x.estatus), ["liquidada", "liquidada", "liquidada", "cancelada", "abierta"]);
  assert.ok(v.every((x) => x.fecha_limite === null));
  assert.equal(await t.uno("select count(*) from crm_oportunidades"), crm);
  assert.equal(Number(await t.uno("select sum(costo) from ventas_costo_mp k join ventas v on v.id=k.venta_id where v.codigo like '%LC916'")), 385);
  assert.equal(await t.uno("select activa from ubicaciones where masterpos_id=916"), false);
});
