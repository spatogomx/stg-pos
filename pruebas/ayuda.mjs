// Datos y atajos para las pruebas. Todo es inventado; no hay información real.
import { crearBase } from "./base.mjs";

export async function preparar() {
  const { db, fallas } = await crearBase();
  if (fallas.length) throw new Error("Migraciones que fallan:\n" + fallas.join("\n"));
  const uno = async (q, p = []) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
  const ids = {};
  for (const [u, rol] of [["prueba_ana", "asesor"], ["prueba_beto", "asesor"], ["prueba_gina", "gerente"], ["prueba_adm", "admin"]]) {
    const auth = await uno("select gen_random_uuid()");
    ids[u.slice(7)] = { auth, id: await uno("insert into usuarios (usuario,nombre,rol,auth_id,nivel) values ($1,$1,$2::rol_usuario,$3,'N1') returning id", [u, rol, auth]) };
  }
  // Hace todo como esa persona, con los permisos reales de la app (rol authenticated + RLS)
  const como = async (quien) => { await db.exec("reset role"); await db.query("select set_config('prueba.uid',$1,false)", [quien ? ids[quien].auth : ""]); if (quien) await db.exec("set role authenticated"); };
  const raiz = () => db.exec("reset role");
  const isla = await uno("select id from ubicaciones where nombre='Delta'");
  const prod = async (sku, minimo, lista, costo, extra = "") => {
    const id = await uno("insert into productos (sku,nombre,precio_minimo,precio_lista,costo) values ($1,$1,$2,$3,$4) returning id", [sku, minimo, lista, costo]);
    await db.query("insert into inventario (ubicacion_id,producto_id,cantidad) values ($1,$2,10)", [isla, id]);
    if (extra) await db.exec(`update productos set ${extra} where id=${id}`);
    return id;
  };
  const A = await prod("PRUEBA-A", 500, 1000, 100), B = await prod("PRUEBA-B", 900, 1500, 200);
  const cliente = await uno("insert into clientes (nombre,telefono) values ('Clienta Prueba','5511223344') returning id");
  const rpc = (f, ...args) => uno(`select ${f}(${args.map((_, i) => "$" + (i + 1)).join(",")})`, args.map((a) => (a && typeof a === "object" ? JSON.stringify(a) : a)));
  const pieza = async (p) => { await raiz(); return uno("select cantidad from inventario where ubicacion_id=$1 and producto_id=$2", [isla, p]); };
  const abrir = async (efectivo = 1000) => { await como("ana"); return rpc("abrir_turno", isla, efectivo); };
  const venta = (extra = {}) => ({ ubicacion_id: isla, tipo: "venta", comentarios: "prueba", cliente_id: cliente, cliente_nombre: "Clienta Prueba",
    items: [{ producto_id: A, cantidad: 1, precio_unitario: 1000 }], asesores: [{ usuario_id: ids.ana.id, porcentaje: 100 }], pagos: [{ metodo: "efectivo", monto: 1000 }], ...extra });
  const prender = async (...fs) => { await raiz(); for (const f of fs) await db.query("update config set valor = valor || jsonb_build_object($1::text,true) where clave='funciones'", [f]); };
  return { db, uno, ids, como, raiz, isla, A, B, prod, cliente, rpc, pieza, abrir, venta, prender };
}
