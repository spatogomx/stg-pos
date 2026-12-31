import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { preparar } from "./ayuda.mjs";
const t = await preparar();
const turno = await t.abrir(1000);
const vender = async (extra) => { await t.como("ana"); return t.rpc("registrar_venta_unica", t.venta({ clave: randomUUID(), ...extra })); };
const hoy = await (async () => { await t.raiz(); return t.uno("select hoy_mx()::text"); })();
const demo = async (tel, dias, extra = "") => { await t.raiz(); return Number(await t.uno(`insert into crm_demos (usuario_id,ubicacion_id,compro,productos,motivo,nombre,telefono,fecha) values ($1,$2,false,'{Suero}','Precio','Demo',$3,now()-make_interval(days=>$4)) returning id`, [t.ids.ana.id, t.isla, tel, dias])); };

test("conciliación: compara caja contra lo recibido y solo la ve administración", async () => {
  await vender({ pagos: [{ metodo: "tarjeta_credito", monto: 1000, ultimos4: "1234", terminal: "mercadopago", msi: 0 }] });
  await t.como("gina"); await assert.rejects(t.rpc("conciliacion", hoy, hoy), /Solo administración/);
  await t.como("adm"); await t.rpc("guardar_conciliacion", hoy, t.isla, "mercadopago", 950, "faltó");
  const f = (await t.rpc("conciliacion", hoy, hoy)).find((x) => x.medio === "mercadopago");
  assert.equal(Number(f.caja), 1000); assert.equal(Number(f.diferencia), -50);
});
test("por revisar: 3 cancelaciones levantan aviso, 2 no", async () => {
  const cancelar = async () => { const v = await vender(); await t.como("gina"); await t.rpc("cancelar_venta", v.id, "se equivocó", null); };
  const n = async () => { await t.como("adm"); return (await t.rpc("alertas", hoy, hoy)).filas.filter((x) => x.tipo === "cancelaciones").length; };
  await cancelar(); await cancelar(); assert.equal(await n(), 0); await cancelar(); assert.equal(await n(), 1);
  await t.como("gina"); await assert.rejects(t.rpc("alertas", hoy, hoy), /Solo administración/);
});
test("rescate: entra después de 2 días, sale al comprar o si pide no ser contactada", async () => {
  const d1 = await demo("5500000001", 3); await demo("5500000002", 0); const d3 = await demo("5511223344", 5); await demo("111", 5);
  const lista = async () => { await t.como("adm"); return t.rpc("rescate_lista", 30); };
  let l = await lista(); assert.deepEqual(l.filas.map((x) => x.id), [d1], "la de hoy es del asesor; la 3 ya compró; la 4 sin teléfono válido");
  await t.como("ana"); await assert.rejects(t.rpc("rescate_registrar", d1, "cita"), /Solo call center/);
  await t.como("adm"); await t.rpc("rescate_registrar", d1, "no_contactar"); l = await lista(); assert.equal(l.filas.length, 0); assert.ok(d3);
});
test("rescate: no contestó vuelve a salir en su fecha, no antes", async () => {
  const d = await demo("5500000009", 4); await t.como("adm"); await t.rpc("rescate_registrar", d, "no_contesto");
  assert.equal((await t.rpc("rescate_lista", 30)).filas.length, 0);
  await t.raiz(); await t.db.exec("update rescate_gestiones set proxima = hoy_mx()"); await t.como("adm");
  assert.equal((await t.rpc("rescate_lista", 30)).filas[0].intentos, 1);
});
test("recompra: avisa cuando se acaba y se quita si ya recompró", async () => {
  const v = await vender(); await t.raiz(); await t.db.query("update ventas set fecha = now() - interval '60 days' where cliente_id=$1", [t.cliente]);
  await t.como("adm"); await t.rpc("fijar_duracion", t.A, 60);
  const l = await t.rpc("recompra_lista"); assert.equal(l.length, 1); assert.equal(l[0].producto, "PRUEBA-A"); assert.ok(v);
  await vender(); await t.como("adm"); assert.equal((await t.rpc("recompra_lista")).length, 0);
});
test("sugerencias: solo con 3 o más ventas juntas y con existencia", async () => {
  await t.prender("sugerencias");
  const juntos = () => vender({ items: [{ producto_id: t.A, cantidad: 1, precio_unitario: 1000 }, { producto_id: t.B, cantidad: 1, precio_unitario: 1500 }], pagos: [{ metodo: "efectivo", monto: 2500 }] });
  await t.raiz(); await t.db.exec("update inventario set cantidad = 10");
  const s = async () => { await t.como("ana"); return (await t.uno("select sugerencias_caja($1,$2::int[],null)", [t.isla, [t.A]])).combina.map((x) => x.id); };
  await juntos(); await juntos(); assert.deepEqual(await s(), []); await juntos(); assert.deepEqual(await s(), [t.B]);
  await t.raiz(); await t.db.query("update inventario set cantidad=0 where producto_id=$1", [t.B]); assert.deepEqual(await s(), []);
});
test("resumen diario: cuadra con lo cobrado y solo lo ve administración", async () => {
  await t.raiz(); const cobrado = Number(await t.uno("select sum(monto) from pagos where dia_mx(fecha)=hoy_mx()"));
  await t.como("adm"); const r = await t.rpc("resumen_diario", hoy); assert.equal(Number(r.venta), cobrado); assert.ok(r.sucursales.length >= 9);
  await t.como("gina"); await assert.rejects(t.rpc("resumen_diario", hoy), /Solo administración/); assert.ok(turno);
});
