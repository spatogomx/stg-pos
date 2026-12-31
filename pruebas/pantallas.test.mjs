// Lo que las pantallas leen directo de la base tiene que poder leerse con los permisos reales de un asesor.
// Nació el 31-dic-2026: un candado de costos en "ventas" dejó a las sucursales sin imprimir tickets.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { preparar } from "./ayuda.mjs";
const t = await preparar();
const RAIZ = path.join(import.meta.dirname, "..", "src");
const constantes = (s) => Object.fromEntries([...s.matchAll(/const (\w+)(?:: string)? = ["`]([^"`]+)["`]/g)].map((m) => [m[1], m[2]]));
const COMUNES = constantes(fs.readFileSync(path.join(RAIZ, "lib/costos.ts"), "utf8"));
const partir = (s) => { const o = []; let n = 0, a = ""; for (const c of s) { if (c === "(") n++; if (c === ")") n--; if (c === "," && !n) { o.push(a); a = ""; } else a += c; } if (a) o.push(a); return o.map((x) => x.trim()); };

test("cada consulta de las pantallas tiene permiso en la base", async () => {
  const archivos = fs.readdirSync(RAIZ, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !/(^|[/\\])(api|server|proyecciones|inventario|r)[/\\]/.test(f));
  const leidas = new Set(); let n = 0; await t.como("ana");
  for (const f of archivos) {
    const s = fs.readFileSync(path.join(RAIZ, f), "utf8"), ctes = constantes(s);
    for (const m of s.matchAll(/\.from\("(\w+)"\)\s*\.select\((?:["`]([^"`]+)["`]|(\w+))/g)) {
      const sel = m[2] ?? ctes[m[3]] ?? COMUNES[m[3]]; assert.ok(sel, `${f}: no entiendo el select de ${m[1]}`);
      const cols = partir(sel).filter((c) => !c.includes("(")).map((c) => c.replace(/^\w+:/, ""));
      n++; leidas.add(m[1]);
      await assert.doesNotReject(t.db.query(`select ${cols.length ? cols.join(",") : "1"} from ${m[1]} limit 1`), `${f}: ${m[1]} (${sel})`);
    }
  }
  assert.ok(n > 40 && leidas.has("ventas") && leidas.has("citas"), `solo encontré ${n}`);
});

test("ticket: un asesor abre la venta completa, y ahí no viene ningún costo", async () => {
  await t.abrir(1000); await t.como("ana");
  await t.rpc("registrar_venta", t.venta());
  const v = (await t.db.query("select * from ventas order by id desc limit 1")).rows[0];
  assert.ok(v.codigo && v.token);
  assert.deepEqual(Object.keys(v).filter((k) => /cost/i.test(k)), []);
  await assert.rejects(t.db.query("select * from ventas_costo_mp"), /permission denied/);
});

test("el costo de MasterPOS sigue contando para dirección", async () => {
  await t.raiz();
  const id = await t.uno("insert into ventas (codigo,ubicacion_id,tipo,estatus,total,pagado,fecha) values ('MP-1',$1,'venta','liquidada',900,900,'2026-11-10 18:00-06') returning id", [t.isla]);
  await t.db.query("insert into ventas_costo_mp values ($1,321)", [id]);
  await t.db.query("update usuarios set ve_pl=true where id=$1", [t.ids.adm.id]);
  await t.como("adm");
  assert.match(JSON.stringify(await t.rpc("dashboard", "2026-11-10", "2026-11-10")), /"costo_vendido":\{[^}]*321/);
  assert.match(JSON.stringify(await t.rpc("pl", "2026-11-10", "2026-11-10")), /321/);
});
