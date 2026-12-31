import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { preparar } from "./ayuda.mjs";

const t = await preparar();
const turno = await t.abrir(1000);
const efectivo = async (id = turno) => { await t.raiz(); return Number(await t.uno("select efectivo_en_caja($1)", [id])); };
const falla = (p, re) => assert.rejects(p, re);
const vender = async (extra) => { await t.como("ana"); return t.rpc("registrar_venta_unica", t.venta({ clave: randomUUID(), ...extra })); };

test("venta: descuenta pieza y suma efectivo; repetirla no la duplica", async () => {
  const ant = await t.pieza(t.A), ef = await efectivo(), clave = randomUUID();
  const v1 = await vender({ clave }), v2 = await vender({ clave });
  assert.equal(v1.id, v2.id); assert.equal(v2.repetida, true);
  assert.equal(await t.pieza(t.A), ant - 1); assert.equal(await efectivo(), ef + 1000);
});
test("venta: abajo del mínimo, sin cobrar completo o con pago negativo se rechaza", async () => {
  await falla(vender({ items: [{ producto_id: t.A, cantidad: 1, precio_unitario: 100 }], pagos: [{ metodo: "efectivo", monto: 100 }] }), /debajo del mínimo/);
  await falla(vender({ pagos: [{ metodo: "efectivo", monto: 500 }] }), /por cobrar/);
  await falla(vender({ pagos: [{ metodo: "efectivo", monto: 1500 }, { metodo: "efectivo", monto: -500 }] }), /negativo/);
});
test("apartado: anticipo, abono sin duplicar, no se cobra de más y se liquida", async () => {
  const v = await vender({ tipo: "apartado", pagos: [{ metodo: "efectivo", monto: 200 }] }), k = randomUUID();
  const abono = (clave, m) => t.rpc("registrar_abono_unico", clave, v.id, t.isla, "efectivo", m);
  await t.como("ana");
  await abono(k, 300); assert.equal(Number((await abono(k, 300)).pagado), 500);
  await falla(abono(randomUUID(), 501), /saldo pendiente/);
  assert.equal((await abono(randomUUID(), 500)).estatus, "liquidada");
});
test("cancelar: regresa pieza y dinero; el asesor no puede solo", async () => {
  const ant = await t.pieza(t.A), ef = await efectivo(), v = await vender();
  await t.como("ana"); await falla(t.rpc("cancelar_venta", v.id, "se equivocó", null), /autorización/);
  await t.como("gina"); await t.rpc("cancelar_venta", v.id, "se equivocó", null);
  assert.equal(await t.pieza(t.A), ant); assert.equal(await efectivo(), ef);
});
test("cancelar una venta en dólares no descuadra los pesos", async () => {
  await t.raiz(); await t.db.exec("update tipos_cambio set casa=20, activa=true where moneda='USD'");
  const ef = await efectivo();
  const v = await vender({ pagos: [{ metodo: "efectivo", monto: 1000, moneda: "USD", monto_moneda: 50, tipo_cambio: 20 }] });
  await t.como("gina"); await t.rpc("cancelar_venta", v.id, "se equivocó", null);
  assert.equal(await efectivo(), ef);
  assert.equal(Number(await t.uno("select sum(monto_moneda) from pagos where venta_id=$1", [v.id])), 0);
});

// ───── Sin internet
test("sin internet: queda con su hora real, en su día y sin duplicarse", async () => {
  const cap = new Date(Date.now() - 500).toISOString(), p = t.venta({ clave: randomUUID(), capturada: cap, vendio: "Ana" });
  await t.como("ana");
  const a = await t.rpc("registrar_venta_sin_internet", p), b = await t.rpc("registrar_venta_sin_internet", p);
  assert.equal(a.id, b.id); await t.raiz();
  const r = (await t.db.query("select v.*, p.turno_id pt, p.fecha pf from ventas v join pagos p on p.venta_id=v.id where v.id=$1", [a.id])).rows;
  assert.equal(r.length, 1); assert.equal(r[0].fecha.toISOString(), cap); assert.equal(r[0].pf.toISOString(), cap); assert.equal(r[0].pt, turno); assert.ok(r[0].sin_internet);
});
test("sin internet: si se sube al día siguiente cae en el día correcto y corrige su corte", async () => {
  await t.raiz();
  const ayer = await t.uno("insert into turnos (ubicacion_id,fecha,abierto,cerrado,efectivo_inicial,efectivo_contado,efectivo_sistema) values ($1, hoy_mx()-1, now()-interval '30 hours', now()-interval '20 hours', 500, 1500, 500) returning id", [t.isla]);
  const ef = await efectivo();
  await t.como("ana");
  await t.rpc("registrar_venta_sin_internet", t.venta({ clave: randomUUID(), capturada: new Date(Date.now() - 25 * 3600e3).toISOString() }));
  assert.equal(await efectivo(), ef);
  assert.equal(Number(await t.uno("select efectivo_sistema from turnos where id=$1", [ayer])), 1500);
});

// ───── Cambios
const itemDe = async (v) => { await t.raiz(); return Number(await t.uno("select id from venta_items where venta_id=$1 order by id limit 1", [v.id])); };
const cambio = (v, item, extra = {}) => ({ clave: randomUUID(), venta_id: v.id, ubicacion_id: t.isla, motivo: "salió defectuosa", devueltos: [{ item_id: item, cantidad: 1, estado: "bueno" }],
  nuevos: [{ producto_id: t.B, cantidad: 1, precio_unitario: 1500 }], pagos: [{ metodo: "efectivo", monto: 500 }], ...extra });
test("cambio: apagado no deja; prendido cobra solo la diferencia y mueve piezas", async () => {
  const v = await vender(), i = await itemDe(v);
  await t.como("gina"); await falla(t.rpc("registrar_cambio", cambio(v, i)), /no están activados/);
  await t.prender("cambios");
  const a = await t.pieza(t.A), b = await t.pieza(t.B), ef = await efectivo(), c = cambio(v, i);
  await t.como("gina"); const r = await t.rpc("registrar_cambio", c), r2 = await t.rpc("registrar_cambio", c);
  assert.equal(r.id, r2.id); assert.equal(Number(r.total), 500);
  assert.equal(await t.pieza(t.A), a + 1); assert.equal(await t.pieza(t.B), b - 1); assert.equal(await efectivo(), ef + 500);
  assert.equal(await t.uno("select comision_descuento($1)", [r.id]), null, "no castiga la comisión");
  await t.como("gina");
  await falla(t.rpc("registrar_cambio", cambio(v, i)), /ya no quedan/);
  await falla(t.rpc("cancelar_venta", v.id, "se equivocó", null), /ya tiene un cambio/);
  await falla(t.rpc("cancelar_venta", r.id, "se equivocó", null), /ya tiene un cambio/);
});
test("cambio: producto dañado no regresa a la venta", async () => {
  const v = await vender(), i = await itemDe(v), a = await t.pieza(t.A);
  await t.como("gina"); await t.rpc("registrar_cambio", cambio(v, i, { devueltos: [{ item_id: i, cantidad: 1, estado: "danado" }] }));
  assert.equal(await t.pieza(t.A), a);
});
test("cambio: regresar dinero solo administración", async () => {
  const v = await vender(), i = await itemDe(v), ef = await efectivo();
  const c = cambio(v, i, { nuevos: [], pagos: [], reembolso_metodo: "efectivo" });
  await t.como("gina"); await falla(t.rpc("registrar_cambio", c), /solo lo autoriza administración/);
  await t.como("adm"); await t.rpc("registrar_cambio", c); assert.equal(await efectivo(), ef - 1000);
});
test("cambio: fuera de plazo solo administración", async () => {
  const v = await vender(), i = await itemDe(v); await t.db.query("update ventas set fecha = now() - interval '25 hours' where id=$1", [v.id]);
  await t.como("gina"); await falla(t.rpc("registrar_cambio", cambio(v, i)), /plazo/);
  await t.como("adm"); await t.rpc("registrar_cambio", cambio(v, i));
});
test("cambio: el asesor necesita la autorización de ESE cambio", async () => {
  const v = await vender(), i = await itemDe(v), c = cambio(v, i);
  await t.como("ana"); await falla(t.rpc("registrar_cambio", c), /autorización/);
  const aut = await t.rpc("solicitar_autorizacion", "cambio", t.isla, { venta_id: v.id, devueltos: c.devueltos, nuevos: c.nuevos });
  await t.como("gina"); await t.rpc("resolver_autorizacion", aut, true);
  await t.como("ana");
  await falla(t.rpc("registrar_cambio", { ...c, nuevos: [{ producto_id: t.B, cantidad: 1, precio_unitario: 1000 }], pagos: [], autorizacion_id: aut }), /autorización/);
  await t.rpc("registrar_cambio", { ...c, autorizacion_id: aut });
});
test("cambio: no sirve para dar producto abajo del mínimo, pero sí para reponer el mismo", async () => {
  const v = await vender(), i = await itemDe(v), a = await t.pieza(t.A);
  await t.como("gina"); await falla(t.rpc("registrar_cambio", cambio(v, i, { nuevos: [{ producto_id: t.B, cantidad: 2, precio_unitario: 500 }], pagos: [] })), /abajo del mínimo/);
  const r = await t.rpc("registrar_cambio", cambio(v, i, { devueltos: [{ item_id: i, cantidad: 1, estado: "danado" }], nuevos: [{ producto_id: t.A, cantidad: 1, precio_unitario: 1000 }], pagos: [] }));
  assert.equal(Number(r.total), 0); assert.equal(await t.pieza(t.A), a - 1);
});
test("cambio: no cuenta como demo ni toca el CRM", async () => {
  const v = await vender(), i = await itemDe(v);
  const opp = () => t.uno("select count(*) from crm_oportunidades");
  const n = await opp(); await t.como("gina"); const r = await t.rpc("registrar_cambio", cambio(v, i)); await t.raiz();
  assert.equal(await opp(), n);
  await t.db.query("update ubicaciones set caja_desde = hoy_mx()-1 where id=$1", [t.isla]);
  assert.equal(await t.uno("select count(*)::int from crm_piso_base(hoy_mx(),hoy_mx()) where venta_id=$1", [r.id]), 0);
});

// ───── Cierre
test("cierre: el efectivo esperado cuadra con todo lo anterior", async () => {
  const ef = await efectivo(); await t.como("ana");
  await t.db.query("select guardar_divisas($1,'{\"USD\":0}')", [turno]).catch(() => {});
  await t.rpc("cerrar_turno", turno, ef, 0); await t.raiz();
  assert.equal(Number(await t.uno("select efectivo_contado - efectivo_sistema from turnos where id=$1", [turno])), 0);
});
