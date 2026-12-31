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
test("clientes: cada asesor ve solo los suyos y los compartidos; los teléfonos ajenos salen tapados", async () => {
  await t.raiz();
  const nuevo = async (nombre, tel, quienes) => { const c = await t.uno("insert into clientes (nombre,telefono) values ($1,$2) returning id", [nombre, tel]);
    const v = await t.uno("insert into ventas (codigo,ubicacion_id,tipo,estatus,total,pagado,cliente_id,fecha) values ($1,$2,'apartado','abierta',900,100,$3,now()-interval '2 days') returning id", ["C-" + nombre, t.isla, c]);
    for (const q of quienes) await t.db.query("insert into venta_asesores (venta_id,usuario_id,porcentaje) values ($1,$2,$3)", [v, t.ids[q].id, 100 / quienes.length]); return { c, v }; };
  const deAna = await nuevo("Zoila Ana", "5510001111", ["ana"]), deBeto = await nuevo("Zoila Beto", "5520002222", ["beto"]), comp = await nuevo("Zoila Compartida", "5530003333", ["ana", "beto"]);
  const lista = async (q, ubic = null) => { await t.como(q); return (await t.db.query("select nombre,telefono from clientes_resumen('Zoila','nombre',50,0,$1)", [ubic])).rows; };
  assert.deepEqual((await lista("ana")).map((x) => x.nombre), ["Zoila Ana", "Zoila Compartida"]); assert.deepEqual((await lista("beto")).map((x) => x.nombre), ["Zoila Beto", "Zoila Compartida"]);
  assert.equal((await lista("ana"))[0].telefono, "5510001111"); assert.equal((await lista("adm")).length, 3); assert.equal((await lista("gina", t.isla)).length, 3); assert.equal((await lista("gina")).length, 0);
  // historial y tabla directa
  const hist = async (q, c) => { await t.como(q); return (await t.db.query("select * from historial_cliente($1)", [c])).rows.length; };
  assert.equal(await hist("ana", deBeto.c), 0); assert.equal(await hist("ana", comp.c), 1); assert.equal(await hist("adm", deBeto.c), 1);
  const tabla = async (q) => { await t.como(q); return (await t.db.query("select nombre from clientes where nombre like 'Zoila%' order by 1")).rows.length; };
  assert.equal(await tabla("ana"), 2); assert.equal(await tabla("adm"), 3);
  await t.como("ana"); assert.equal((await t.db.query("update clientes set telefono='1' where id=$1 returning id", [deBeto.c])).rows.length, 0);
  // caja: encuentra a todos, con el teléfono tapado
  const caja = async (q, s) => { await t.como(q); return (await t.db.query("select * from buscar_cliente($1)", [s])).rows; };
  assert.deepEqual((await caja("ana", "Zoila")).map((x) => x.telefono).sort(), ["•••••• 1111", "•••••• 2222", "•••••• 3333"]);
  assert.equal((await caja("ana", "+52 55 2000 2222"))[0].nombre, "Zoila Beto"); assert.equal((await caja("ana", "2222")).length, 1); assert.equal((await caja("ana", "552000")).length, 0, "no se adivina por pedazos");
  assert.equal((await caja("adm", "552000"))[0].telefono, "5520002222");
  // apartados: se le puede cobrar a cualquiera, sin ver su teléfono
  await t.como("ana"); const ap = (await t.rpc("apartados_por_cobrar", null, "Zoila")).filas; assert.equal(ap.length, 3);
  assert.equal(ap.find((x) => x.cliente === "Zoila Beto").telefono, "•••••• 2222"); assert.equal(ap.find((x) => x.cliente === "Zoila Ana").telefono, "5510001111");
  // recibo
  const con = async (q, v, id) => { await t.como(q); return t.uno("select contacto_de_venta($1,$2)", [v, id]); };
  assert.equal((await con("ana", deAna.v, true)).telefono, "5510001111"); assert.equal((await con("ana", deAna.v, false)).telefono, null, "en la caja no, aunque sea la sesión de Ana");
  assert.equal((await con("ana", deBeto.v, true)).telefono, null); assert.equal((await con("ana", deBeto.v, true)).tapado, "•••••• 2222"); assert.equal((await con("adm", deBeto.v, false)).telefono, "5520002222");
  await t.raiz(); await t.db.query("update ventas set fecha=now() where id=$1", [deBeto.v]); assert.equal((await con("ana", deBeto.v, false)).telefono, "5520002222", "recién cobrada se puede mandar");
  // alta: no duplica
  await t.como("ana"); const n = await t.rpc("cliente_nuevo", " Luz ", "Prueba  Dos", "5540004444", "A@b.co"); assert.equal(n.existia, false); assert.equal(n.nombre, "Luz Prueba Dos"); assert.equal(n.telefono, "•••••• 4444");
  assert.equal((await t.rpc("cliente_nuevo", "Otra", "Persona", "5520002222", "x@y.co")).id, deBeto.c);
  // agenda
  await t.raiz(); const cita = await t.uno("insert into citas (ubicacion_id,cabina,inicio,cliente_id,cliente_nombre,telefono) values ($1,1,now()+interval '40 days',$2,'Zoila Beto','5520002222') returning id", [t.isla, deBeto.c]);
  await t.como("ana"); await assert.rejects(t.db.query("select telefono from citas"), /permission denied/); assert.equal((await t.db.query("select id,cliente_nombre from citas where id=$1", [cita])).rows.length, 1);
  assert.deepEqual(await t.uno("select telefono_de_cita($1)", [cita]), { tapado: "•••••• 2222", telefono: null }); await t.como("adm"); assert.equal((await t.uno("select telefono_de_cita($1)", [cita])).telefono, "5520002222");
});
test("candados: una pantalla vieja avisa que refresque, y la agenda sigue agendando y cambiando citas", async () => {
  await t.como("ana");
  await assert.rejects(t.db.query("insert into clientes (nombre,telefono) values ('Vieja','5599998888') returning id"), /refresca la página/);
  const c = await t.rpc("cliente_nuevo", "Nueva", "Ruta", "5599997777", "n@r.co");
  const id = (await t.db.query("insert into citas (ubicacion_id,cabina,inicio,cliente_id,cliente_nombre) values ($1,1,now()+interval '50 days',$2,'Nueva Ruta') returning id", [t.isla, c.id])).rows[0].id;
  assert.equal((await t.db.query("update citas set estatus='confirmada' where id=$1 returning id,estatus", [id])).rows[0].estatus, "confirmada");
  await t.abrir(1000); await t.como("ana");
  await t.rpc("registrar_venta", t.venta({ cliente_id: c.id, cliente_nombre: c.nombre }));
  assert.equal((await t.db.query("select telefono from clientes where id=$1", [c.id])).rows[0].telefono, "5599997777", "ya es su clienta");
});
