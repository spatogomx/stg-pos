import test from "node:test";
import assert from "node:assert/strict";
import { preparar } from "./ayuda.mjs";
const t = await preparar();

test("las migraciones nuevas se pueden correr dos veces", async () => {
  const fs = await import("node:fs"); const dir = new URL("../supabase/", import.meta.url);
  for (const f of fs.readdirSync(dir).filter((x) => parseInt(x) >= 68).sort((a, b) => parseInt(a) - parseInt(b))) {
    await t.raiz(); await t.db.exec("set search_path = public, extensions"); await t.db.exec(fs.readFileSync(new URL(f, dir), "utf8"));
  }
});
test("errores: se juntan y solo administración los ve", async () => {
  await t.como("ana");
  const a = await t.rpc("registrar_error", { mensaje: "Falla 12 en caja", pantalla: "/venta" }), b = await t.rpc("registrar_error", { mensaje: "Falla 99 en caja", pantalla: "/venta" });
  assert.equal(a.id, b.id); assert.equal(b.nuevo, false);
  await assert.rejects(t.rpc("estado_sistema"), /Solo administración/);
  await t.como("adm"); assert.equal((await t.rpc("estado_sistema")).errores[0].veces, 2);
});
test("respaldo: incluye todo menos secretos, y nadie lo puede llamar desde la app", async () => {
  await t.como("adm"); await assert.rejects(t.db.query("select respaldo_tablas()"), /permission denied/);
  await t.raiz(); const tb = await t.uno("select respaldo_tablas()");
  assert.ok(tb.length > 40); assert.ok(!tb.some((x) => x.tabla === "app_secretos"));
  for (const x of tb) { const filas = await t.uno("select respaldo_pagina($1,0,10000)", [x.tabla]); assert.equal(filas.length, x.renglones, x.tabla); }
});
test("interruptores: solo administración", async () => {
  await t.como("gina"); await assert.rejects(t.rpc("prender_funcion", "cambios", true), /Solo administración/);
  await t.como("adm"); assert.equal((await t.rpc("prender_funcion", "cambios", true)).cambios, true);
});
test("ninguna función queda abierta a personas sin sesión entre las nuevas", async () => {
  await t.raiz();
  const r = (await t.db.query(`select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where nspname='public' and has_function_privilege('anon',p.oid,'execute')
    and proname in ('registrar_cambio','cambio_info','registrar_venta_sin_internet','registrar_error','estado_sistema','prender_funcion','respaldo_tablas','respaldo_pagina')`)).rows;
  assert.deepEqual(r, []);
});
test("ventas: la búsqueda general es solo de administración; cada quien ve las suyas en Mi STG", async () => {
  await t.raiz(); const id = await t.uno("insert into ventas (codigo,ubicacion_id,tipo,estatus,total,pagado) values ('MISTG-1',$1,'venta','liquidada',1000,1000) returning id", [t.isla]);
  await t.db.query("insert into venta_asesores (venta_id,usuario_id,porcentaje) values ($1,$2,100)", [id, t.ids.ana.id]);
  const buscar = () => t.db.query("select buscar_ventas('2020-01-01','2030-01-01') r");
  for (const q of ["ana", "beto", "gina"]) { await t.como(q); await assert.rejects(buscar(), /Mi STG/); }
  const mias = async (q) => { await t.como(q); return (await t.db.query("select codigo from mis_ventas('2020-01-01','2030-01-01')")).rows.filter((x) => x.codigo === "MISTG-1").length; };
  assert.equal(await mias("ana"), 1); assert.equal(await mias("beto"), 0);
  await t.como("adm"); assert.ok((await buscar()).rows[0].r.filas.some((x) => x.codigo === "MISTG-1"));
});
