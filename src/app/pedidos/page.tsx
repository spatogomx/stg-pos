"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $, errorTexto } from "@/lib/fmt";
import { avisar } from "@/lib/avisar";
import { Btn, Tarjeta, Aviso, Campo, inputCls, inputBase } from "@/components/ui";

type Item = { producto_id: number; nombre: string; sku: string; nombre_factura: string | null; esperado: number | null; recibido: number | null; costo: number | null };
type Pedido = { id: number; proveedor: string; factura: string | null; fecha_factura: string | null; estatus: string; notas: string | null; creado: string; recibido: string | null;
  notas_recepcion: string | null; resolucion: string | null; destino: string; destino_id: number; creo: string | null; recibio: string | null; items: Item[]; productos: number; costo_total: number | null };
type Prod = { id: number; nombre: string; sku: string; proveedor: string | null };
type Linea = { producto_id: number | null; nombre_factura: string; sku: string; cantidad: string; costo: string };

const ESTATUS: Record<string, [string, string]> = {
  por_recibir: ["Por recibir", "bg-amber-100 text-amber-800"], recibido: ["Recibido completo", "bg-emerald-50 text-emerald-800"],
  con_diferencias: ["Con diferencias", "bg-red-100 text-red-800"], cerrado: ["Diferencia cerrada", "bg-stone-200 text-stone-700"], cancelado: ["Cancelado", "bg-stone-200 text-stone-500"] };
const Chip = ({ e }: { e: string }) => <span className={`rounded px-1.5 py-0.5 text-[11px] ${ESTATUS[e]?.[1] || ""}`}>{ESTATUS[e]?.[0] || e}</span>;
const dia = (s: string | null) => (s ? new Date(s.length === 10 ? s + "T12:00:00" : s).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "");
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const VACIA: Linea = { producto_id: null, nombre_factura: "", sku: "", cantidad: "", costo: "" };

export default function Pedidos() {
  const { usuario, ubicaciones } = useSesion();
  const admin = usuario?.rol === "admin";
  const carga = admin || !!usuario?.asigna_mercancia;
  const [tab, setTab] = useState<"recibir" | "cargar" | "historial">("recibir");
  const [lista, setLista] = useState<Pedido[]>([]);
  const [prods, setProds] = useState<Prod[]>([]);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.rpc("pedidos_lista", { p_estatus: null });
    if (error) return setMsg({ t: "error", m: /pedidos_lista/.test(error.message) ? "Falta correr en Supabase la migración 69 (pedidos de proveedor)." : errorTexto(error) });
    setLista((data as Pedido[]) || []);
  }, []);
  useEffect(() => { cargar(); supabase.from("productos").select("id,nombre,sku,proveedor").eq("activo", true).order("nombre").then(({ data }) => setProds((data as Prod[]) || [])); }, [cargar]);
  const pendientes = lista.filter((p) => p.estatus === "por_recibir");

  return (
    <div className="space-y-4">
      <div><h1 className="font-serif text-4xl">Pedidos de proveedor</h1>
        <p className="mt-1 text-sm text-stone-500">La mercancía que manda el proveedor se carga aquí (con la factura o lista de empaque) y quien la recibe la cuenta sin ver lo que dice la factura. El sistema compara y lo recibido entra al inventario.</p></div>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      <div className="flex flex-wrap gap-2">
        {([["recibir", `Por recibir (${pendientes.length})`], ...(carga ? [["cargar", "Cargar pedido"]] : []), ["historial", "Historial"]] as [typeof tab, string][]).map(([k, t]) =>
          <button key={k} onClick={() => { setTab(k); setMsg(null); }} className={`rounded-full px-4 py-1.5 text-sm ${tab === k ? "bg-carbon text-oro-claro" : "border border-linea bg-white"}`}>{t}</button>)}
      </div>
      {tab === "recibir" && (pendientes.length === 0 ? <Tarjeta><p className="text-sm text-stone-500">No hay pedidos por recibir.</p></Tarjeta>
        : pendientes.map((p) => <Recibir key={p.id} p={p} prods={prods} admin={admin} puedeCancelar={carga} listo={(m, t) => { setMsg({ t, m }); cargar(); }} />))}
      {tab === "cargar" && carga && <Cargar prods={prods} ubicaciones={ubicaciones} listo={(m) => { setMsg({ t: "ok", m }); setTab("recibir"); cargar(); }} />}
      {tab === "historial" && <Historial lista={lista} admin={admin} listo={(m, t) => { setMsg({ t, m }); cargar(); }} />}
    </div>
  );
}

// ───────── Recepción a ciegas ─────────
function Recibir({ p, prods, admin, puedeCancelar, listo }: { p: Pedido; prods: Prod[]; admin: boolean; puedeCancelar: boolean; listo: (m: string, t: "ok" | "error") => void }) {
  const [abierto, setAbierto] = useState(false);
  const [cuenta, setCuenta] = useState<Record<number, string>>({});
  const [extras, setExtras] = useState<{ id: number; nombre: string }[]>([]);
  const [extraSel, setExtraSel] = useState("");
  const [notas, setNotas] = useState("");
  const [err, setErr] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const filas = [...p.items.map((i) => ({ id: i.producto_id, nombre: i.nombre, sku: i.sku, factura: i.nombre_factura, esperado: i.esperado })), ...extras.map((x) => ({ id: x.id, nombre: x.nombre, sku: "", factura: "No venía en la factura", esperado: 0 }))];
  const faltan = filas.filter((f) => (cuenta[f.id] ?? "") === "").length;

  const confirmar = async () => {
    if (ocupado) return; setErr("");
    if (faltan) return setErr(`Falta contar ${faltan} producto(s). Si alguno no llegó, pon 0.`);
    setOcupado(true);
    const { data, error } = await supabase.rpc("recibir_pedido_proveedor", { p_id: p.id, p: { notas, items: filas.map((f) => ({ producto_id: f.id, cantidad: Number(cuenta[f.id]) })) } });
    setOcupado(false);
    if (error) return setErr(errorTexto(error));
    const r = data as { diferencias: boolean; faltan: number; sobran: number };
    if (r.diferencias) avisar("pedido_proveedor", p.id);
    listo(r.diferencias ? `Pedido PP-${p.id} recibido CON DIFERENCIAS (${r.faltan} producto(s) con faltante, ${r.sobran} con sobrante). Ya se avisó a administración. Lo que contaste ya entró al inventario de ${p.destino}.`
      : `Pedido PP-${p.id} recibido completo. Ya entró al inventario de ${p.destino}.`, r.diferencias ? "error" : "ok");
  };
  const cancelar = async () => {
    const m = prompt("¿Por qué se cancela este pedido? (por ejemplo: se cargó dos veces)"); if (!m) return;
    const { error } = await supabase.rpc("cancelar_pedido_proveedor", { p_id: p.id, p_motivo: m });
    if (error) return listo(errorTexto(error), "error"); listo(`Pedido PP-${p.id} cancelado`, "ok");
  };

  return (
    <Tarjeta titulo={`PP-${p.id} · ${p.proveedor}${p.factura ? ` · factura ${p.factura}` : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-stone-600">Llega a <b>{p.destino}</b> · {p.productos} productos · cargado {dia(p.creado)}{p.creo ? ` por ${p.creo}` : ""}{p.notas ? ` · ${p.notas}` : ""}</span>
        <div className="flex gap-2">
          {!abierto && <Btn onClick={() => setAbierto(true)}>Recibir y contar</Btn>}
          {puedeCancelar && <button className="text-xs text-stone-400 underline hover:text-[#7a2e22]" onClick={cancelar}>Cancelar pedido</button>}
        </div>
      </div>
      {abierto && <div className="mt-4 space-y-3">
        <Aviso tipo="info">Abre las cajas y cuenta lo que llegó de cada producto. <b>No adivines ni copies la factura</b>: el sistema compara solo y avisa si falta o sobra algo.</Aviso>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-stone-500"><th>Producto</th>{admin && <th className="text-right">Factura</th>}<th className="w-32 text-right">Llegaron</th></tr></thead>
          <tbody>{filas.map((f) => <tr key={f.id} className="border-t">
            <td className="py-2">{f.nombre}<div className="text-xs text-stone-400">{[f.sku, f.factura].filter(Boolean).join(" · ")}</div></td>
            {admin && <td className="text-right text-stone-500">{f.esperado ?? ""}</td>}
            <td className="py-2 text-right"><input className="w-24 rounded border px-2 py-1.5 text-right" inputMode="numeric" placeholder="0" value={cuenta[f.id] ?? ""}
              onChange={(e) => setCuenta({ ...cuenta, [f.id]: e.target.value.replace(/\D/g, "") })} /></td></tr>)}</tbody>
        </table>
        <div className="flex flex-wrap items-end gap-2">
          <select className={inputBase + " min-w-64"} value={extraSel} onChange={(e) => setExtraSel(e.target.value)}>
            <option value="">+ Llegó un producto que no está en la lista…</option>
            {prods.filter((x) => !filas.some((f) => f.id === x.id)).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
          <Btn tipo="secundario" disabled={!extraSel} onClick={() => { const x = prods.find((y) => y.id === Number(extraSel)); if (x) setExtras([...extras, { id: x.id, nombre: x.nombre }]); setExtraSel(""); }}>Agregar</Btn>
        </div>
        <Campo label="Notas de la recepción (cajas golpeadas, producto dañado, etc.)"><input className={inputCls} value={notas} onChange={(e) => setNotas(e.target.value)} /></Campo>
        {err && <Aviso tipo="error">{err}</Aviso>}
        <div className="flex gap-2"><Btn className="py-3" disabled={ocupado} onClick={confirmar}>{ocupado ? "Guardando…" : `Confirmar recepción${faltan ? ` (faltan ${faltan})` : ""}`}</Btn>
          <Btn tipo="secundario" onClick={() => setAbierto(false)}>Cerrar</Btn></div>
      </div>}
    </Tarjeta>
  );
}

// ───────── Cargar pedido (desde el archivo que prepara Claude o a mano) ─────────
function Cargar({ prods, ubicaciones, listo }: { prods: Prod[]; ubicaciones: { id: number; nombre: string; tipo?: string }[]; listo: (m: string) => void }) {
  const bodegas = ubicaciones.filter((u) => u.tipo === "bodega");
  const [cab, setCab] = useState({ proveedor: "", factura: "", fecha_factura: "", destino_id: "", notas: "" });
  const [lineas, setLineas] = useState<Linea[]>([{ ...VACIA }]);
  const [err, setErr] = useState(""); const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (!cab.destino_id && bodegas[0]) setCab((c) => ({ ...c, destino_id: String(bodegas[0].id) })); }, [bodegas, cab.destino_id]);
  const porSku = useMemo(() => new Map(prods.map((p) => [norm(p.sku), p.id])), [prods]);
  const porNombre = useMemo(() => new Map(prods.map((p) => [norm(p.nombre), p.id])), [prods]);
  const buscar = (sku: string, nombre: string) => porSku.get(norm(sku)) ?? porNombre.get(norm(nombre)) ?? null;

  const leerArchivo = async (f?: File) => {
    if (!f) return; setErr("");
    try {
      const txt = await f.text();
      let d: { proveedor?: string; factura?: string; fecha_factura?: string; destino?: string; notas?: string; items?: { producto_id?: number; sku?: string; nombre_factura?: string; nombre?: string; cantidad: number; costo?: number }[] };
      if (f.name.toLowerCase().endsWith(".json")) d = JSON.parse(txt);
      else { // CSV: sku,nombre,cantidad,costo
        const filas = txt.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(/[,;\t]/).map((c) => c.replace(/^"|"$/g, "").trim()));
        const ini = isNaN(Number(filas[0]?.[2])) ? 1 : 0;
        d = { items: filas.slice(ini).map((c) => ({ sku: c[0], nombre_factura: c[1], cantidad: Number(c[2]), costo: c[3] ? Number(c[3]) : undefined })) };
      }
      const dest = d.destino ? ubicaciones.find((u) => norm(u.nombre) === norm(d.destino!)) : undefined;
      setCab((c) => ({ proveedor: d.proveedor || c.proveedor, factura: d.factura || c.factura, fecha_factura: d.fecha_factura || c.fecha_factura, destino_id: dest ? String(dest.id) : c.destino_id, notas: d.notas || c.notas }));
      setLineas((d.items || []).map((i) => ({ producto_id: i.producto_id && prods.some((p) => p.id === i.producto_id) ? i.producto_id : buscar(i.sku || "", i.nombre_factura || i.nombre || ""),
        nombre_factura: i.nombre_factura || i.nombre || "", sku: i.sku || "", cantidad: String(i.cantidad || ""), costo: i.costo != null ? String(i.costo) : "" })));
    } catch { setErr("No pude leer el archivo. Debe ser el .json que te preparó Claude o un CSV con columnas: sku, nombre, cantidad, costo."); }
  };
  const sinProducto = lineas.filter((l) => (l.nombre_factura || l.cantidad) && !l.producto_id).length;
  const piezas = lineas.reduce((s, l) => s + (Number(l.cantidad) || 0), 0);
  const costo = lineas.reduce((s, l) => s + (Number(l.cantidad) || 0) * (Number(l.costo) || 0), 0);

  const guardar = async () => {
    setErr("");
    const items = lineas.filter((l) => l.producto_id || l.cantidad);
    if (!cab.proveedor.trim()) return setErr("Escribe el proveedor");
    if (!items.length) return setErr("Agrega al menos un producto");
    if (sinProducto) return setErr(`Hay ${sinProducto} renglón(es) sin producto del catálogo. Elígelo en la lista (si es nuevo, primero dalo de alta en Configuración → Productos).`);
    if (items.some((l) => !(Number(l.cantidad) > 0))) return setErr("Cada producto necesita cantidad");
    setOcupado(true);
    const { data, error } = await supabase.rpc("crear_pedido_proveedor", { p: { ...cab, destino_id: Number(cab.destino_id) || null,
      items: items.map((l) => ({ producto_id: l.producto_id, cantidad: Number(l.cantidad), costo: l.costo === "" ? null : Number(l.costo), nombre_factura: l.nombre_factura })) } });
    setOcupado(false);
    if (error) return setErr(errorTexto(error));
    listo(`Pedido PP-${data} cargado: ${items.length} productos, ${piezas} piezas. Ya le aparece a Gus en «Por recibir».`);
  };
  const pon = (i: number, x: Partial<Linea>) => setLineas(lineas.map((l, j) => (j === i ? { ...l, ...x } : l)));

  return (
    <Tarjeta titulo="Cargar pedido">
      <div className="mb-4 rounded-xl border border-dashed border-oro/60 bg-crema/50 p-4 text-sm">
        <b>Lo más rápido:</b> mándale a Claude la foto de la factura o lista de empaque. Él te regresa un archivo; súbelo aquí, revisa y guarda.
        <input type="file" accept=".json,.csv,.txt" className="mt-2 block text-sm" onChange={(e) => leerArchivo(e.target.files?.[0])} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Campo label="Proveedor"><input className={inputCls} value={cab.proveedor} onChange={(e) => setCab({ ...cab, proveedor: e.target.value })} placeholder="Ej. Celestolite USA" /></Campo>
        <Campo label="Factura / folio"><input className={inputCls} value={cab.factura} onChange={(e) => setCab({ ...cab, factura: e.target.value })} /></Campo>
        <Campo label="Fecha de la factura"><input type="date" className={inputCls} value={cab.fecha_factura} onChange={(e) => setCab({ ...cab, fecha_factura: e.target.value })} /></Campo>
        <Campo label="Llega a"><select className={inputCls} value={cab.destino_id} onChange={(e) => setCab({ ...cab, destino_id: e.target.value })}>
          {[...bodegas, ...ubicaciones.filter((u) => u.tipo !== "bodega")].map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></Campo>
      </div>
      <table className="mt-4 w-full text-sm">
        <thead><tr className="text-left text-stone-500"><th>Como viene en la factura</th><th>Producto del catálogo</th><th className="w-24 text-right">Piezas</th><th className="w-28 text-right">Costo unitario</th><th /></tr></thead>
        <tbody>{lineas.map((l, i) => <tr key={i} className={`border-t ${(l.nombre_factura || l.cantidad) && !l.producto_id ? "bg-[#f6e7e3]" : ""}`}>
          <td className="py-1.5 pr-2"><input className="w-full rounded border px-2 py-1" value={l.nombre_factura} onChange={(e) => pon(i, { nombre_factura: e.target.value })} placeholder={l.sku ? `SKU ${l.sku}` : "Descripción"} /></td>
          <td className="pr-2"><select className="w-full rounded border px-2 py-1" value={l.producto_id ?? ""} onChange={(e) => pon(i, { producto_id: Number(e.target.value) || null })}>
            <option value="">{l.producto_id ? "" : "¿Cuál es? Elígelo…"}</option>{prods.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.proveedor ? ` · ${p.proveedor}` : ""}</option>)}</select></td>
          <td className="text-right"><input className="w-20 rounded border px-2 py-1 text-right" inputMode="numeric" value={l.cantidad} onChange={(e) => pon(i, { cantidad: e.target.value.replace(/\D/g, "") })} /></td>
          <td className="text-right"><input className="w-24 rounded border px-2 py-1 text-right" inputMode="decimal" value={l.costo} onChange={(e) => pon(i, { costo: e.target.value })} placeholder="opcional" /></td>
          <td className="text-right"><button className="px-2 text-red-600" onClick={() => setLineas(lineas.length > 1 ? lineas.filter((_, j) => j !== i) : [{ ...VACIA }])}>✕</button></td></tr>)}</tbody>
      </table>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <button className="underline" onClick={() => setLineas([...lineas, { ...VACIA }])}>+ Otro producto</button>
        <span className="text-stone-600">{(() => { const n = lineas.filter((l) => l.producto_id).length; return `${n} ${n === 1 ? "producto" : "productos"} · ${piezas} ${piezas === 1 ? "pieza" : "piezas"}`; })()}{costo > 0 ? ` · costo ${$(costo)}` : ""}</span>
      </div>
      {sinProducto > 0 && <p className="mt-2 text-sm text-[#7a2e22]">{sinProducto} renglón(es) en rojo: elige a qué producto del catálogo corresponden.</p>}
      <Campo label="Notas (opcional)"><input className={inputCls + " mt-1"} value={cab.notas} onChange={(e) => setCab({ ...cab, notas: e.target.value })} /></Campo>
      {err && <div className="mt-3"><Aviso tipo="error">{err}</Aviso></div>}
      <Btn className="mt-3 py-3" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar pedido"}</Btn>
      <p className="mt-2 text-xs text-stone-500">Quien recibe no ve las cantidades ni los costos: cuenta a ciegas y el sistema compara.</p>
    </Tarjeta>
  );
}

// ───────── Historial y diferencias ─────────
function Historial({ lista, admin, listo }: { lista: Pedido[]; admin: boolean; listo: (m: string, t: "ok" | "error") => void }) {
  const [abierto, setAbierto] = useState<number | null>(null);
  const [nota, setNota] = useState("");
  const cerrar = async (id: number) => {
    const { error } = await supabase.rpc("resolver_pedido_proveedor", { p_id: id, p_nota: nota });
    if (error) return listo(errorTexto(error), "error"); setNota(""); listo(`Diferencia del pedido PP-${id} cerrada`, "ok");
  };
  if (!lista.length) return <Tarjeta><p className="text-sm text-stone-500">Todavía no hay pedidos.</p></Tarjeta>;
  return (
    <Tarjeta titulo="Historial">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-stone-500"><th>Pedido</th><th>Proveedor</th><th>Llegó a</th><th>Recibió</th><th>Estatus</th>{admin && <th className="text-right">Costo</th>}</tr></thead>
        <tbody>{lista.map((p) => <Fragment key={p.id}>
          <tr className="cursor-pointer border-t hover:bg-crema/40" onClick={() => setAbierto(abierto === p.id ? null : p.id)}>
            <td className="py-2 font-medium underline decoration-linea underline-offset-2">PP-{p.id}<div className="text-xs font-normal text-stone-400">{dia(p.creado)}</div></td>
            <td>{p.proveedor}{p.factura && <div className="text-xs text-stone-400">Factura {p.factura}</div>}</td>
            <td>{p.destino}</td><td>{p.recibio ? <>{p.recibio}<div className="text-xs text-stone-400">{dia(p.recibido)}</div></> : "—"}</td>
            <td><Chip e={p.estatus} /></td>{admin && <td className="text-right">{p.costo_total ? $(p.costo_total) : ""}</td>}</tr>
          {abierto === p.id && <tr><td colSpan={6} className="bg-marfil p-3">
            <table className="w-full text-xs"><thead><tr className="text-left text-stone-500"><th>Producto</th><th className="text-right">Factura</th><th className="text-right">Llegaron</th><th className="text-right">Diferencia</th>{admin && <th className="text-right">Costo</th>}</tr></thead>
              <tbody>{p.items.map((i) => { const dif = i.recibido != null && i.esperado != null ? i.recibido - i.esperado : null; return <tr key={i.producto_id} className="border-t border-crema">
                <td className="py-1">{i.nombre}{i.nombre_factura && <span className="text-stone-400"> · {i.nombre_factura}</span>}</td>
                <td className="text-right">{i.esperado ?? "—"}</td><td className="text-right">{i.recibido ?? "—"}</td>
                <td className={`text-right font-medium ${dif && dif < 0 ? "text-[#7a2e22]" : dif && dif > 0 ? "text-[#1f7a4d]" : ""}`}>{dif == null ? "" : dif === 0 ? "✓" : dif > 0 ? `+${dif}` : dif}</td>
                {admin && <td className="text-right">{i.costo != null ? $(i.costo) : ""}</td>}</tr>; })}</tbody></table>
            {p.notas_recepcion && <p className="mt-2 text-xs">Notas de recepción: {p.notas_recepcion}</p>}
            {p.resolucion && <p className="mt-1 text-xs">Cómo se cerró: {p.resolucion}</p>}
            {admin && p.estatus === "con_diferencias" && <div className="mt-3 flex flex-wrap gap-2">
              <input className={inputBase + " min-w-72 flex-1"} placeholder="¿Qué se hizo? Ej. se reclamó al proveedor, viene en el siguiente envío" value={nota} onChange={(e) => setNota(e.target.value)} />
              <Btn onClick={() => cerrar(p.id)}>Cerrar diferencia</Btn></div>}
          </td></tr>}
        </Fragment>)}</tbody>
      </table>
    </Tarjeta>
  );
}
