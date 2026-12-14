"use client";
import { useState } from "react";
import Papa from "papaparse";
import { supabase } from "@/lib/supabase";
import { Aviso, inputCls } from "@/components/ui";

type Fila = Record<string, string>;
const leer = (f: File) => new Promise<Fila[]>((ok, mal) =>
  Papa.parse<Fila>(f, { header: true, skipEmptyLines: true, dynamicTyping: false, complete: (r) => ok(r.data), error: mal }));
const limpio = (v?: string) => { const s = (v ?? "").trim(); return !s || s.toLowerCase() === "none" || s === "0000-00-00" ? null : s; };
const num = (v?: string) => Number(String(v ?? "0").replace(/[^0-9.\-]/g, "")) || 0;
const lotes = async <T,>(arr: T[], n: number, fn: (lote: T[]) => Promise<string | null>, avance: (p: string) => void) => {
  for (let i = 0; i < arr.length; i += n) {
    const e = await fn(arr.slice(i, i + n)); if (e) throw new Error(e);
    avance(`${Math.min(i + n, arr.length)} de ${arr.length}`);
  }
};

// Nombres de sucursal de MasterPOS → id de MasterPOS
const MP: [RegExp, number][] = [[/tlalne/i, 2], [/delta/i, 7], [/lindavista 2/i, 25], [/lindavista/i, 9], [/adore|stg sat/i, 11],
  [/sat[eé]lite/i, 10], [/toreo/i, 13], [/tepeyac/i, 21], [/santa fe/i, 24], [/atizap/i, 16]];

export default function Importar() {
  const [estado, setEstado] = useState("");
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);
  const [meses, setMeses] = useState("12");

  const correr = async (nombre: string, f: File | undefined, fn: (rows: Fila[]) => Promise<string>) => {
    if (!f) return;
    setMsg(null); setEstado(`${nombre}: leyendo…`);
    try { const r = await fn(await leer(f)); setMsg({ t: "ok", m: r }); }
    catch (e) { setMsg({ t: "error", m: `${nombre}: ${(e as Error).message}` }); }
    setEstado("");
  };

  // SKUs que MasterPOS usa para conceptos internos, no son productos
  const NO_PRODUCTO = new Set(["layaway_payment", "storecredit"]);

  const productos = async (rows: Fila[]) => {
    const vistos = new Map<string, number>();
    const repetidos: string[] = [];
    const data = rows.filter((r) => limpio(r["SKU"]) && !NO_PRODUCTO.has(r["SKU"].trim().toLowerCase())).map((r) => {
      const base = r["SKU"].trim();
      const n = (vistos.get(base) || 0) + 1; vistos.set(base, n);
      if (n > 1) repetidos.push(`${base} (${r["Product Name"].trim()})`);
      return { sku: n > 1 ? `${base}-${n}` : base, nombre: r["Product Name"].trim(), proveedor: limpio(r["Supplier"]),
        costo: num(r["Cost Price"]), precio_minimo: num(r["Min Price"]), precio_lista: num(r["Sale Price"]) };
    });
    await lotes(data, 500, async (l) => (await supabase.from("productos").upsert(l, { onConflict: "sku" })).error?.message ?? null, (p) => setEstado(`Productos ${p}`));
    return `${data.length} productos importados` + (repetidos.length ? `. SKUs repetidos en MasterPOS (se les agregó -2): ${repetidos.join(", ")}` : "");
  };

  const inventario = async (rows: Fila[]) => {
    const { data: ps } = await supabase.from("productos").select("id,sku,nombre");
    const { data: us } = await supabase.from("ubicaciones").select("id,masterpos_id");
    const porNombre = new Map((ps || []).map((p) => [p.nombre.trim().toLowerCase(), p.id]));
    const porSku = new Map((ps || []).map((p) => [p.sku, p.id]));
    const uid = new Map((us || []).map((u) => [u.masterpos_id, u.id]));
    const faltan = new Set<string>();
    const unicos = new Map<string, { ubicacion_id: number; producto_id: number; cantidad: number; minimo: number; maximo: number }>();
    for (const r of rows) {
      if (NO_PRODUCTO.has((r["SKU"] || "").trim().toLowerCase())) continue;
      const p = porNombre.get((r["PRODUCT NAME"] || "").trim().toLowerCase()) ?? porSku.get(r["SKU"]?.trim());
      const u = uid.get(Number(r["LOCATION_ID"]));
      if (!p) { faltan.add(r["PRODUCT NAME"]); continue; } if (!u) continue;
      unicos.set(`${u}-${p}`, { ubicacion_id: u, producto_id: p, cantidad: Math.round(num(r["CURRENT QTY"])), minimo: Math.round(num(r["MIN QTY"])), maximo: Math.round(num(r["MAX QTY"])) });
    }
    const data = [...unicos.values()];
    await lotes(data, 500, async (l) => (await supabase.from("inventario").upsert(l)).error?.message ?? null, (p) => setEstado(`Inventario ${p}`));
    return `${data.length} existencias importadas${faltan.size ? ` · ${faltan.size} productos no están en el catálogo (se omitieron)` : ""}`;
  };

  const clientes = async (rows: Fila[]) => {
    const data = rows.filter((r) => limpio(r["Name"])).map((r) => {
      const cumple = limpio(r["Birth Day"]);
      return { nombre: r["Name"].replace(/\s+/g, " ").trim(), email: limpio(r["Email"]),
        telefono: limpio(r["Phone"])?.replace(/\D/g, "") || null, telefono2: limpio(r["Phone2"])?.replace(/\D/g, "") || null,
        cumpleanos: cumple && /^\d{4}-\d{2}-\d{2}$/.test(cumple) && !cumple.startsWith("0000") ? cumple : null, notas: limpio(r["Notes"]) };
    });
    await lotes(data, 1000, async (l) => (await supabase.from("clientes").insert(l)).error?.message ?? null, (p) => setEstado(`Clientes ${p}`));
    return `${data.length} clientes importados`;
  };

  const usuarios = async (rows: Fila[]) => {
    const data = rows.filter((r) => limpio(r["usuario"])).map((r) => ({
      usuario: r["usuario"].trim().toLowerCase(), nombre: r["nombre"].trim(), telefono: limpio(r["telefono"]),
      nivel: limpio(r["nivel"]) || "N1", esquema: limpio(r["esquema"]) || "islas_diario", fecha_ingreso: limpio(r["fecha_ingreso"]) }));
    await lotes(data, 200, async (l) => (await supabase.from("usuarios").upsert(l, { onConflict: "usuario" })).error?.message ?? null, (p) => setEstado(`Asesores ${p}`));
    return `${data.length} asesores importados. Ahora crea su acceso en la pestaña Usuarios.`;
  };

  const apartados = async (rows: Fila[]) => {
    const limite = new Date(); limite.setMonth(limite.getMonth() - (Number(meses) || 12));
    const sel = rows.filter((r) => new Date(r["fecha"].replace(" ", "T")) >= limite);
    let n = 0;
    for (const r of sel) {
      const mp = MP.find(([re]) => re.test(r["sucursal"]))?.[1] ?? null;
      const { error } = await supabase.rpc("importar_apartado", { p: { ...r, masterpos_ubicacion: mp } });
      if (error) throw new Error(`${r["codigo"]}: ${error.message}`);
      if (++n % 50 === 0) setEstado(`Apartados ${n} de ${sel.length}`);
    }
    return `${n} apartados abiertos importados (últimos ${meses} meses)`;
  };

  // Historial completo de ventas y apartados de MasterPOS (archivo JSON que prepara Claude)
  const historial = async (f: File | undefined) => {
    if (!f) return;
    setMsg(null);
    try {
      const filas = JSON.parse(await f.text()) as unknown[];
      let nuevas = 0;
      for (let i = 0; i < filas.length; i += 200) {
        const lote = filas.slice(i, i + 200);
        let ok = false;
        for (let k = 0; k < 3 && !ok; k++) {
          const { data, error } = await supabase.rpc("importar_historial", { p: lote });
          if (!error) { nuevas += Number(data) || 0; ok = true; }
          else if (k === 2) throw new Error(`lote ${i}: ${error.message}`);
          else await new Promise((r) => setTimeout(r, 2000));
        }
        setEstado(`Historial: ${Math.min(i + 200, filas.length).toLocaleString("es-MX")} de ${filas.length.toLocaleString("es-MX")} (${nuevas.toLocaleString("es-MX")} nuevas)`);
      }
      setMsg({ t: "ok", m: `Historial listo: ${nuevas.toLocaleString("es-MX")} ventas y apartados nuevos de ${filas.length.toLocaleString("es-MX")} (los que ya estaban no se duplican).` });
    } catch (e) { setMsg({ t: "error", m: `Historial: ${(e as Error).message}. Puedes volver a subir el archivo: continúa sin duplicar.` }); }
    setEstado("");
  };

  const Fila = ({ titulo, desc, fn }: { titulo: string; desc: string; fn: (rows: Fila[]) => Promise<string> }) => (
    <div className="flex flex-wrap items-center gap-3 border-t py-3">
      <div className="min-w-60 flex-1"><div className="font-medium">{titulo}</div><div className="text-xs text-stone-500">{desc}</div></div>
      <input type="file" accept=".csv" disabled={!!estado} onChange={(e) => correr(titulo, e.target.files?.[0], fn)} />
    </div>
  );

  return (
    <div>
      <p className="mb-2 text-sm text-stone-600">Sube los archivos de la carpeta <b>datos-masterpos</b> en este orden. Se pueden volver a subir: productos, inventario y asesores se actualizan sin duplicar.</p>
      {estado && <Aviso tipo="info">{estado}</Aviso>}
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      <Fila titulo="1. Productos" desc="catalogo_productos_11dic2026.csv" fn={productos} />
      <Fila titulo="2. Inventario" desc="stg_inventario_por_sucursal_11dic2026.csv" fn={inventario} />
      <Fila titulo="3. Asesores" desc="stg_asesores_activos.csv" fn={usuarios} />
      <Fila titulo="4. Clientes" desc="stg_clientes_11dic2026.csv (45 mil, tarda ~1 minuto; súbelo una sola vez)" fn={clientes} />
      <div className="flex flex-wrap items-center gap-3 border-t py-3">
        <div className="min-w-60 flex-1"><div className="font-medium">5. Apartados abiertos</div><div className="text-xs text-stone-500">stg_apartados_abiertos_11dic2026.csv · después de clientes</div></div>
        <label className="text-sm">Últimos <input className={inputCls + " inline w-16"} value={meses} onChange={(e) => setMeses(e.target.value.replace(/\D/g, ""))} /> meses</label>
        <input type="file" accept=".csv" disabled={!!estado} onChange={(e) => correr("Apartados", e.target.files?.[0], apartados)} />
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t py-3">
        <div className="min-w-60 flex-1"><div className="font-medium">6. Historial de ventas de MasterPOS (2016 → hoy)</div><div className="text-xs text-stone-500">historial_masterpos.json · tarda unos minutos; no cierres la pestaña. Si se corta, súbelo otra vez y continúa sin duplicar.</div></div>
        <input type="file" accept=".json" disabled={!!estado} onChange={(e) => historial(e.target.files?.[0])} />
      </div>
    </div>
  );
}
