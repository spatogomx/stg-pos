// El producto apartado sigue en la tienda: no se puede vender otra vez, pero el conteo sí lo espera hasta que se liquida.
import test from "node:test";
import assert from "node:assert/strict";
import { preparar } from "./ayuda.mjs";
const t = await preparar();
const apartar = (items, total) => t.rpc("registrar_venta", t.venta({ tipo: "apartado", items, pagos: [{ metodo: "efectivo", monto: total / 2 }] }));
const apartadas = async () => { await t.como("ana"); return Object.fromEntries((await t.db.query("select * from piezas_apartadas($1)", [t.isla])).rows.map((r) => [r.producto_id, r.piezas])); };
const contar = async (momento, cuantas) => {
  await t.raiz();
  const filas = (await t.db.query("select i.producto_id from inventario i join productos p on p.id=i.producto_id where ubicacion_id=$1 and p.activo and not es_paquete and not es_servicio", [t.isla])).rows;
  const turno = await t.uno("select id from turnos where ubicacion_id=$1 and cerrado is null", [t.isla]);
  const inv = Object.fromEntries((await t.db.query("select producto_id,cantidad from inventario where ubicacion_id=$1", [t.isla])).rows.map((r) => [r.producto_id, r.cantidad]));
  // guardar_conteo es interna: se llama con permisos de la base, pero con la persona en sesión
  await t.db.query("select set_config('prueba.uid',$1,false)", [t.ids.ana.auth]);
  const falt = await t.uno("select guardar_conteo($1,$2,$3,$4)", [turno, t.isla, momento, JSON.stringify(filas.map((f) => ({ producto_id: f.producto_id, contado: String(cuantas[f.producto_id] ?? inv[f.producto_id]) })))]);
  return { falt: Number(falt), dif: (await t.db.query("select producto_id,diferencia from conteos_inventario where momento=$1 and turno_id=$2 and estatus='pendiente'", [momento, turno])).rows };
};

test("apartar, contar, liquidar y cancelar", async () => {
  await t.abrir(1000);
  await t.raiz();
  const paq = await t.uno("insert into productos (sku,nombre,es_paquete,precio_lista,precio_minimo) values ('PRUEBA-PAQ','PRUEBA-PAQ',true,2000,1000) returning id");
  await t.db.query("insert into paquete_componentes (paquete_id,producto_id,cantidad) values ($1,$2,2)", [paq, t.B]);
  const limpio = await contar("apertura", {});
  assert.deepEqual(limpio, { falt: 0, dif: [] });
  await t.como("ana");
  const uno = await apartar([{ producto_id: t.A, cantidad: 1, precio_unitario: 1000 }], 1000);
  const dos = await apartar([{ producto_id: paq, cantidad: 1, precio_unitario: 2000 }], 2000);
  assert.equal(await t.pieza(t.A), 9); assert.equal(await t.pieza(t.B), 8); // ya no se pueden vender
  assert.deepEqual(await apartadas(), { [t.A]: 1, [t.B]: 2 });
  assert.deepEqual(await contar("cierre", { [t.A]: 10, [t.B]: 10 }), { falt: 0, dif: [] }); // están en la repisa: cuadra
  await t.raiz(); await t.db.query("delete from conteos_inventario where momento='cierre'");
  assert.deepEqual(await contar("cierre", { [t.A]: 9, [t.B]: 10 }), { falt: 1, dif: [{ producto_id: t.A, diferencia: -1 }] }); // si de verdad falta, sí avisa
  await t.como("ana");
  const r = await t.rpc("registrar_abono", uno.id, t.isla, "efectivo", 500);
  assert.equal(r.estatus, "liquidada");
  assert.deepEqual(await apartadas(), { [t.B]: 2 }); // se entregó
  await t.como("adm"); await t.rpc("cancelar_venta", dos.id, "ya no lo quiere");
  assert.deepEqual(await apartadas(), {});
  assert.equal(await t.pieza(t.A), 9); assert.equal(await t.pieza(t.B), 10);
  await t.raiz(); await t.db.query("delete from conteos_inventario where momento='cierre'");
  assert.deepEqual(await contar("cierre", { [t.A]: 9, [t.B]: 10 }), { falt: 0, dif: [] });
});
test("los de antes del 31 de diciembre no se suman, y sin sesión no se ve nada", async () => {
  await t.como("ana");
  const v = await apartar([{ producto_id: t.A, cantidad: 1, precio_unitario: 1000 }], 1000);
  await t.raiz(); await t.db.query("update ventas set fecha='2026-12-29 12:00+00' where id=$1", [v.id]);
  assert.deepEqual(await apartadas(), {});
  await t.raiz();
  assert.equal(await t.uno("select has_function_privilege('anon','piezas_apartadas(int)','execute')"), false);
});
