"use client";
import TiposCambio from "./TiposCambio";
import { useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";
import { costosProductos, COLS_PRODUCTO } from "@/lib/costos";
import { Btn, Tarjeta, Aviso, inputCls, inputBase } from "@/components/ui";
import Importar from "./Importar";
import InstalarProyecciones from "./InstalarProyecciones";
import DatosRecibo from "./DatosRecibo";
import MetasSucursal from "./MetasSucursal";
import Paquetes from "./Paquetes";
import Metas from "./Metas";
import Usuarios from "@/components/Usuarios";

type P = { id: number; sku: string; nombre: string; proveedor: string | null; costo: number; precio_minimo: number; precio_lista: number; activo: boolean; imagen_url: string | null; lleva_tester: boolean; modo_uso?: string | null; nota?: string | null };

type Tab = "usuarios" | "productos" | "mercancia" | "sucursales" | "cambio" | "metas" | "base";
const TABS: [Tab, string][] = [["usuarios", "Usuarios"], ["productos", "Productos y precios"], ["mercancia", "Mercancía por sucursal"], ["sucursales", "Sucursales y recibo"], ["cambio", "Tipo de cambio"], ["metas", "Metas"], ["base", "Base de datos"]];

export default function Admin() {
  const { usuario } = useSesion();
  const [tab, setTab] = useState<Tab>("usuarios");
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab") as Tab | null; if (t && TABS.some(([k]) => k === t)) setTab(t); }, []);
  if (usuario?.rol !== "admin") return <Aviso tipo="error">Solo administradores.</Aviso>;
  const cambiar = (t: Tab) => { setTab(t); window.history.replaceState(null, "", `/admin?tab=${t}`); };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-serif text-4xl">Configuración</h1>
        <div className="flex flex-wrap rounded-full border border-linea bg-white p-1 text-sm">
          {TABS.map(([k, t]) => <button key={k} onClick={() => cambiar(k)} className={`rounded-full px-3.5 py-1.5 ${tab === k ? "bg-carbon text-oro-claro" : "text-stone-600"}`}>{t}</button>)}
        </div>
      </div>
      {tab === "usuarios" && <Usuarios />}
      {tab === "productos" && <div className="space-y-4"><Productos /><Paquetes /></div>}
      {tab === "mercancia" && <Tarjeta titulo="Mercancía por sucursal">
        <p className="mb-3 text-sm text-stone-600">Revisión de cada sucursal: los productos que debe contar, sus piezas, el mínimo y máximo proyectados con su venta real, y el valor de la mercancía a costo, a precio mínimo y a precio de lista. Tú y Yuval ven los costos; Logística ve lo mismo sin costos.</p>
        <a href="/proyecciones/sucursal" className="inline-block rounded-xl bg-carbon px-5 py-2.5 font-medium text-oro-claro">Abrir revisión por sucursal</a></Tarjeta>}
      {tab === "sucursales" && <div className="space-y-4"><Config /><Tarjeta titulo="Datos del recibo"><DatosRecibo /></Tarjeta></div>}
      {tab === "cambio" && <TiposCambio />}
      {tab === "metas" && <div className="space-y-4"><MetasSucursal /><Metas /></div>}
      {tab === "base" && <div className="space-y-4"><Tarjeta titulo="Actualizaciones de la base de datos"><InstalarProyecciones /></Tarjeta><Tarjeta titulo="Importar datos de MasterPOS"><Importar /></Tarjeta></div>}
    </div>
  );
}

function Productos() {
  const [ps, setPs] = useState<P[]>([]);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [uso, setUso] = useState<number | null>(null);
  const [soloSinFoto, setSoloSinFoto] = useState(false);
  const [exist, setExist] = useState<Record<number, number>>({});
  const [marca, setMarca] = useState("");
  const [sucFiltro, setSucFiltro] = useState(0);
  const [abiertoSuc, setAbiertoSuc] = useState<number | null>(null);
  const [editando, setEditando] = useState<number | null>(null);
  const [form, setForm] = useState({ nombre: "", sku: "", proveedor: "", costo: "" });
  const editar = (p: P) => { setEditando(editando === p.id ? null : p.id); setForm({ nombre: p.nombre, sku: p.sku, proveedor: p.proveedor || "", costo: String(p.costo) }); };
  const guardarDatos = async (p: P) => {
    const cambios = { nombre: form.nombre.trim(), sku: form.sku.trim(), proveedor: form.proveedor.trim() || null, costo: Number(form.costo) };
    if (!cambios.nombre || !cambios.sku) return setMsg("El nombre y el SKU no pueden quedar vacíos");
    if (!Number.isFinite(cambios.costo) || cambios.costo < 0) return setMsg("Revisa el costo");
    const { error } = await supabase.from("productos").update(cambios).eq("id", p.id);
    if (error) return setMsg(error.message.includes("duplicate") ? `El SKU ${cambios.sku} ya lo tiene otro producto` : error.message);
    setPs(ps.map((x) => (x.id === p.id ? { ...x, ...cambios } : x)));
    setMsg(`${cambios.nombre} actualizado`); setEditando(null);
  };
  const [ubics, setUbics] = useState<{ id: number; nombre: string; tipo: string }[]>([]);
  // pza[producto][ubicacion] = piezas (existe el renglón = va en esa sucursal), excl = quitados con piezas
  const [pza, setPza] = useState<Record<number, Record<number, number>>>({});
  const [excl, setExcl] = useState<Set<string>>(new Set());
  const cargarAsignacion = async () => {
    const todo: { producto_id: number; ubicacion_id: number; cantidad: number }[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data } = await supabase.from("inventario").select("producto_id,ubicacion_id,cantidad").range(desde, desde + 999);
      todo.push(...(data || [])); if (!data || data.length < 1000) break;
    }
    const m: Record<number, number> = {}; const a: Record<number, Record<number, number>> = {};
    for (const r of todo) { m[r.producto_id] = (m[r.producto_id] || 0) + Number(r.cantidad); (a[r.producto_id] ||= {})[r.ubicacion_id] = Number(r.cantidad); }
    setExist(m); setPza(a);
    const { data: ex } = await supabase.from("producto_excluido").select("producto_id,ubicacion_id");
    setExcl(new Set((ex || []).map((x) => `${x.producto_id}-${x.ubicacion_id}`)));
  };
  useEffect(() => { (async () => {
    const { data } = await supabase.from("productos").select(COLS_PRODUCTO).eq("es_paquete", false).order("nombre");
    const costos = await costosProductos();
    setPs(((data as unknown as P[]) || []).map((p) => ({ ...p, costo: costos.get(p.id) ?? 0 })));
    const { data: u } = await supabase.from("ubicaciones").select("id,nombre,tipo").eq("activa", true).order("nombre"); setUbics(u || []);
    await cargarAsignacion();
  })(); }, []);
  const sucursales = ubics.filter((u) => u.tipo !== "bodega");
  const va = (pid: number, uid: number) => pza[pid]?.[uid] !== undefined && !excl.has(`${pid}-${uid}`);
  const cuantas = (pid: number) => sucursales.filter((u) => va(pid, u.id)).length;
  const asignar = async (p: P, uids: number[], si: boolean) => {
    const msgs: string[] = [];
    for (const uid of uids) {
      if (va(p.id, uid) === si) continue;
      const { data, error } = await supabase.rpc("asignar_producto_sucursal", { p_producto: p.id, p_ubic: uid, p_va: si });
      msgs.push(error ? error.message : String(data));
    }
    setMsg(msgs.length ? msgs.join(" · ") : "Sin cambios");
    await cargarAsignacion();
  };
  const marcas = Array.from(new Set(ps.map((p) => p.proveedor || "Sin marca"))).sort((a, b) => a.localeCompare(b));
  const sinFoto = ps.filter((p) => p.activo && !p.imagen_url && !p.sku.startsWith("HIST-")).sort((a, b) => (exist[b.id] || 0) - (exist[a.id] || 0));
  const copiarSinFoto = () => navigator.clipboard.writeText(sinFoto.map((p) => `${p.sku}\t${p.nombre}\t${p.proveedor || ""}\t${exist[p.id] || 0} pzas`).join("\n")).then(() => setMsg(`Lista de ${sinFoto.length} productos sin foto copiada`));
  const subirFoto = async (p: P, f: File) => {
    const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
    const ruta = `${p.sku}.${ext}`;
    const { error } = await supabase.storage.from("productos").upload(ruta, f, { upsert: true, contentType: f.type || undefined });
    if (error) return `${p.nombre}: ${error.message}`;
    const url = supabase.storage.from("productos").getPublicUrl(ruta).data.publicUrl + `?v=${Date.now()}`;
    const { error: e2 } = await supabase.from("productos").update({ imagen_url: url }).eq("id", p.id);
    if (e2) return `${p.nombre}: ${e2.message}`;
    setPs((prev) => prev.map((x) => (x.id === p.id ? { ...x, imagen_url: url } : x)));
    return null;
  };
  const subirVarias = async (files: FileList) => {
    let ok = 0; const errores: string[] = []; const sinProducto: string[] = [];
    for (const f of Array.from(files)) {
      const base = f.name.replace(/\.[^.]+$/, "").trim();
      const mismos = ps.filter((x) => x.sku === base);
      if (mismos.length > 1) { sinProducto.push(`${f.name} (ese SKU lo tienen ${mismos.length} productos: súbela tocando el cuadro de la foto de cada uno)`); continue; }
      const p = mismos[0] || ps.find((x) => x.nombre.toLowerCase() === base.toLowerCase());
      if (!p) { sinProducto.push(f.name); continue; }
      setMsg(`Subiendo ${f.name}…`);
      const e = await subirFoto(p, f); if (e) errores.push(e); else ok++;
    }
    setMsg(`${ok} fotos subidas.` + (sinProducto.length ? ` Sin producto con ese SKU o nombre: ${sinProducto.join(", ")}.` : "") + (errores.length ? ` Errores: ${errores.join("; ")}` : ""));
  };
  // Fotos que Claude dejó preparadas en /carga-fotos: solo llena productos que aún no tienen foto
  const cargarPreparadas = async () => {
    const r = await fetch("/carga-fotos/manifest.json", { cache: "no-store" });
    if (!r.ok) return setMsg("No hay fotos preparadas");
    const lista: { archivo: string; sku: string; nombre?: string; forzar?: boolean }[] = await r.json();
    let ok = 0, yaTenia = 0; const sinProducto: string[] = []; const errores: string[] = [];
    for (const it of lista) {
      const mismos = ps.filter((x) => x.sku === it.sku);
      const p = it.nombre ? mismos.find((x) => x.nombre.toLowerCase() === it.nombre!.toLowerCase()) : mismos.length === 1 ? mismos[0] : undefined;
      if (!p) { sinProducto.push(it.archivo); continue; }
      if (p.imagen_url && !it.forzar) { yaTenia++; continue; }
      setMsg(`Subiendo ${p.nombre}…`);
      const b = await fetch(`/carga-fotos/${it.archivo}`).then((x) => x.blob());
      const e = await subirFoto(p, new File([b], it.archivo, { type: "image/jpeg" }));
      if (e) errores.push(e); else ok++;
    }
    setMsg(`${ok} fotos subidas · ${yaTenia} productos ya tenían foto.` + (sinProducto.length ? ` Sin producto: ${sinProducto.join(", ")}.` : "") + (errores.length ? ` Errores: ${errores.join("; ")}` : ""));
  };
  const guardarUso = async (p: P, texto: string) => {
    const { error } = await supabase.from("productos").update({ modo_uso: texto.trim() || null }).eq("id", p.id);
    setMsg(error ? error.message : `Modo de uso de ${p.nombre} guardado`);
    if (!error) setPs(ps.map((x) => (x.id === p.id ? { ...x, modo_uso: texto.trim() || null } : x)));
  };
  const guardarNota = async (p: P, texto: string) => {
    const nota = texto.trim() || null;
    const { error } = await supabase.from("productos").update({ nota }).eq("id", p.id);
    setMsg(error ? error.message : `Nota de ${p.nombre} guardada`);
    if (!error) setPs(ps.map((x) => (x.id === p.id ? { ...x, nota } : x)));
  };
  const guardar = async (p: P, campo: keyof P, valor: string | boolean) => {
    const v = typeof valor === "string" ? Number(valor) : valor;
    const { error } = await supabase.from("productos").update({ [campo]: v }).eq("id", p.id);
    setMsg(error ? error.message : `${p.nombre} actualizado`);
    if (!error) setPs(ps.map((x) => (x.id === p.id ? { ...x, [campo]: v } : x)));
  };
  return (
    <Tarjeta titulo="Productos y precios" accion={<div className="flex flex-wrap gap-2">
      <select className={inputBase + " w-44"} value={marca} onChange={(e) => setMarca(e.target.value)}>
        <option value="">Todas las marcas</option>{marcas.map((m) => <option key={m} value={m}>{m} ({ps.filter((p) => (p.proveedor || "Sin marca") === m).length})</option>)}</select>
      <select className={inputBase + " w-44"} value={sucFiltro} onChange={(e) => setSucFiltro(Number(e.target.value))}>
        <option value={0}>Todas las sucursales</option>{sucursales.map((u) => <option key={u.id} value={u.id}>Van en {u.nombre}</option>)}</select>
      <input className={inputBase + " w-56"} placeholder="Buscar por nombre o SKU" value={q} onChange={(e) => setQ(e.target.value)} /></div>}>
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-crema px-3 py-2 text-sm">
        <button type="button" onClick={cargarPreparadas} className="rounded-xl bg-[#1c1a17] px-3 py-1.5 text-sm text-[#f3e3b5]">Cargar fotos preparadas por Claude</button>
        <span>Subir varias fotos a la vez (el nombre del archivo debe ser el SKU, ej. <code>00000119.jpg</code>):</span>
        <input type="file" accept="image/*" multiple onChange={(e) => e.target.files && subirVarias(e.target.files)} />
        <label className="ml-auto flex items-center gap-1.5"><input type="checkbox" checked={soloSinFoto} onChange={(e) => setSoloSinFoto(e.target.checked)} /> Ver solo los {sinFoto.length} activos sin foto (los de más existencia primero)</label>
        <button onClick={copiarSinFoto} className="rounded-lg border border-linea bg-white px-2.5 py-1 text-xs">Copiar lista</button>
      </div>
      {msg && <p className="mb-2 text-sm text-oro-oscuro">{msg}</p>}
      <datalist id="marcas-lista">{marcas.filter((m) => m !== "Sin marca").map((m) => <option key={m} value={m} />)}</datalist>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-stone-500"><th>Foto</th><th>Producto</th><th>SKU</th><th>Marca</th><th className="text-right">Existencia</th><th className="text-right">Costo</th><th className="text-right">Mínimo</th><th className="text-right">Lista</th><th>Tester</th><th>Activo</th><th>Sucursales</th><th>Modo de uso</th></tr></thead>
        <tbody>{(soloSinFoto ? sinFoto : ps).filter((p) => (!q || p.nombre.toLowerCase().includes(q.toLowerCase()) || p.sku.includes(q)) && (!marca || (p.proveedor || "Sin marca") === marca) && (!sucFiltro || va(p.id, sucFiltro))).map((p) => [
          <tr key={p.id} className="border-t">
            <td className="py-1">
              <label className="block h-11 w-11 cursor-pointer overflow-hidden rounded-lg border border-linea bg-marfil" title="Cambiar foto">
                {p.imagen_url ? <img src={p.imagen_url} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-lg text-stone-300">+</span>}
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const r = await subirFoto(p, f); setMsg(r || `Foto de ${p.nombre} actualizada`); } }} />
              </label>
            </td>
            <td className="py-1">{p.nombre} <button className="ml-1 text-xs text-oro-oscuro underline" onClick={() => editar(p)}>{editando === p.id ? "Cerrar" : "Editar"}</button></td><td>{p.sku}</td><td>{p.proveedor}</td><td className="text-right">{exist[p.id] ?? 0}</td><td className="text-right">{$(p.costo)}</td>
            {(["precio_minimo", "precio_lista"] as const).map((c) => (
              <td key={c} className="text-right"><input className="w-28 rounded border px-2 py-1 text-right" defaultValue={p[c]} onBlur={(e) => Number(e.target.value) !== Number(p[c]) && guardar(p, c, e.target.value)} /></td>
            ))}
            <td><input type="checkbox" checked={p.lleva_tester} onChange={(e) => guardar(p, "lleva_tester", e.target.checked)} /></td>
            <td><input type="checkbox" checked={p.activo} onChange={(e) => guardar(p, "activo", e.target.checked)} /></td>
            <td><button className="text-xs text-oro-oscuro underline" onClick={() => setAbiertoSuc(abiertoSuc === p.id ? null : p.id)}>{cuantas(p.id)} de {sucursales.length}</button></td>
            <td><button className={`text-xs underline ${p.modo_uso ? "text-oro-oscuro" : "text-stone-400"}`} onClick={() => setUso(uso === p.id ? null : p.id)}>{p.modo_uso ? "Editar" : "Agregar"}</button></td>
          </tr>,
          editando === p.id && (
            <tr key={`e${p.id}`} className="bg-crema/40"><td colSpan={12} className="px-3 py-3">
              <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end">
                <label className="text-xs text-stone-500">Nombre<input className={inputCls} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
                <label className="text-xs text-stone-500">SKU<input className={inputCls} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></label>
                <label className="text-xs text-stone-500">Marca<input className={inputCls} list="marcas-lista" value={form.proveedor} onChange={(e) => setForm({ ...form, proveedor: e.target.value })} /></label>
                <label className="text-xs text-stone-500">Costo<input className={inputCls} inputMode="decimal" value={form.costo} onChange={(e) => setForm({ ...form, costo: e.target.value.replace(/[^0-9.]/g, "") })} /></label>
                <Btn onClick={() => guardarDatos(p)}>Guardar</Btn>
              </div>
              <p className="mt-2 text-xs text-stone-500">Los precios, el tester, si está activo y las sucursales se cambian directo en el renglón. Cada cambio queda registrado en la bitácora.</p>
            </td></tr>
          ),
          abiertoSuc === p.id && (
            <tr key={`s${p.id}`} className="bg-crema/40"><td colSpan={12} className="px-3 py-3">
              <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium">¿En qué sucursales va {p.nombre}?</span>
                <button className="rounded-lg border border-linea bg-white px-2.5 py-1 text-xs" onClick={() => asignar(p, sucursales.map((u) => u.id), true)}>En todas</button>
                <button className="rounded-lg border border-linea bg-white px-2.5 py-1 text-xs" onClick={() => confirm(`¿Quitar ${p.nombre} de todas las sucursales?`) && asignar(p, sucursales.map((u) => u.id), false)}>En ninguna</button>
              </div>
              <div className="grid gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
                {sucursales.map((u) => {
                  const piezas = pza[p.id]?.[u.id]; const quitado = excl.has(`${p.id}-${u.id}`);
                  return (
                    <label key={u.id} className="flex items-center justify-between gap-2 rounded-lg border border-linea bg-white px-2.5 py-1.5 text-sm">
                      <span className="flex items-center gap-2"><input type="checkbox" checked={va(p.id, u.id)} onChange={(e) => asignar(p, [u.id], e.target.checked)} />{u.nombre}</span>
                      <span className={`text-xs ${quitado ? "text-red-700" : "text-stone-400"}`}>{piezas === undefined ? "" : quitado ? `${piezas} pzas por regresar` : `${piezas} pzas`}</span>
                    </label>);
                })}
              </div>
              <p className="mt-2 text-xs text-stone-500">Si quitas un producto que todavía tiene piezas, deja de venderse ahí pero sigue en el conteo hasta que lo regresen a bodega con un traspaso.</p>
            </td></tr>
          ),
          uso === p.id && (
            <tr key={`u${p.id}`} className="bg-crema/40"><td colSpan={12} className="px-3 py-2">
              <textarea className={inputCls} rows={4} defaultValue={p.modo_uso || ""} autoFocus
                placeholder="Cómo se usa: cuándo, cuánto, frecuencia, recomendaciones. Esto se le manda al cliente por WhatsApp después de su compra."
                onBlur={(e) => e.target.value.trim() !== (p.modo_uso || "") && guardarUso(p, e.target.value)} />
              <input className={`${inputCls} mt-2`} maxLength={300} defaultValue={p.nota || ""} placeholder="Nota para el equipo: garantía, usos. Se ve en la ficha de la caja; no se le manda al cliente."
                onBlur={(e) => e.target.value.trim() !== (p.nota || "") && guardarNota(p, e.target.value)} />
            </td></tr>
          ),
        ])}</tbody>
      </table>
    </Tarjeta>
  );
}

function Config() {
  const [pct, setPct] = useState("");
  const [umbral, setUmbral] = useState("");
  const [conteoOblig, setConteoOblig] = useState(true);
  const [telCorp, setTelCorp] = useState("");
  const [msg, setMsg] = useState("");
  const [ubics, setUbics] = useState<{ id: number; nombre: string; cabinas: number; lista_con_cantidades: boolean }[]>([]);
  useEffect(() => { (async () => {
    const { data } = await supabase.from("config").select("valor").eq("clave", "anticipo_minimo_pct").single(); if (data) setPct(String(data.valor));
    const { data: u2 } = await supabase.from("config").select("valor").eq("clave", "umbral_venta_grande").maybeSingle(); if (u2) setUmbral(String(u2.valor));
    const { data: co } = await supabase.from("config").select("valor").eq("clave", "conteo_obligatorio").maybeSingle(); if (co) setConteoOblig(co.valor !== false && co.valor !== "false");
    const { data: tc } = await supabase.from("config").select("valor").eq("clave", "telefono_corporativo").maybeSingle(); if (tc) setTelCorp(String(tc.valor || ""));
    const { data: u } = await supabase.from("ubicaciones").select("id,nombre,cabinas,lista_con_cantidades").neq("tipo", "bodega").order("id"); setUbics(u || []);
  })(); }, []);
  const guardarCabinas = async (id: number, n: number) => {
    const { error } = await supabase.from("ubicaciones").update({ cabinas: n }).eq("id", id);
    setMsg(error ? error.message : "Cabinas actualizadas"); if (!error) setUbics(ubics.map((u) => (u.id === id ? { ...u, cabinas: n } : u)));
  };
  const guardarLista = async (id: number, v: boolean) => {
    const { error } = await supabase.from("ubicaciones").update({ lista_con_cantidades: v }).eq("id", id);
    setMsg(error ? error.message : v ? "La lista impresa trae las piezas que debe haber" : "La lista impresa sale en blanco (conteo a ciegas)");
    if (!error) setUbics(ubics.map((u) => (u.id === id ? { ...u, lista_con_cantidades: v } : u)));
  };
  const guardar = async () => {
    const { error } = await supabase.from("config").update({ valor: Number(pct), actualizado: new Date().toISOString() }).eq("clave", "anticipo_minimo_pct");
    setMsg(error ? error.message : "Guardado");
  };
  return (
    <Tarjeta titulo="Reglas de operación por sucursal">
      <label className="flex items-center gap-2">Anticipo mínimo de apartado:
        <input className="w-20 rounded border px-2 py-1 text-right" value={pct} onChange={(e) => setPct(e.target.value)} /> % del total
        <Btn onClick={guardar}>Guardar</Btn></label>
      <label className="mt-4 flex items-center gap-2">Notificar ventas desde:
        $<input className="w-28 rounded border px-2 py-1 text-right" value={umbral} onChange={(e) => setUmbral(e.target.value.replace(/[^0-9]/g, ""))} />
        <Btn tipo="secundario" onClick={async () => { const { error } = await supabase.from("config").upsert({ clave: "umbral_venta_grande", valor: Number(umbral) }); setMsg(error ? error.message : "Guardado"); }}>Guardar</Btn></label>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={conteoOblig} onChange={async (e) => { const v = e.target.checked; const { error } = await supabase.from("config").upsert({ clave: "conteo_obligatorio", valor: v }); if (!error) setConteoOblig(v); setMsg(error ? error.message : v ? "Conteo de inventario obligatorio activado" : "Conteo de inventario desactivado"); }} />
        Conteo de inventario obligatorio al abrir y cerrar el día (apágalo mientras se prueba la app)</label>
      <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">Teléfono de corporativo para faltantes en el conteo:
        <input className="w-44 rounded border px-2 py-1" value={telCorp} onChange={(e) => setTelCorp(e.target.value)} placeholder="55 1234 5678" />
        <Btn tipo="secundario" onClick={async () => { const { error } = await supabase.from("config").upsert({ clave: "telefono_corporativo", valor: telCorp.trim() }); setMsg(error ? error.message : "Teléfono guardado"); }}>Guardar</Btn></label>
      <div className="mt-6">
        <div className="mb-2 font-medium">Cabinas de faciales por sucursal</div>
        <p className="mb-2 text-sm text-stone-500">Las sucursales con 1 o más cabinas aparecen en la Agenda de faciales.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {ubics.map((u) => (
            <label key={u.id} className="flex items-center justify-between rounded-xl border border-linea px-3 py-2">
              <span>{u.nombre}</span>
              <select className="rounded border px-2 py-1" value={u.cabinas} onChange={(e) => guardarCabinas(u.id, Number(e.target.value))}>
                {[0, 1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>
      <div className="mt-6">
        <div className="mb-2 font-medium">Lista de conteo impresa</div>
        <p className="mb-2 text-sm text-stone-500">Al abrir el día se imprime la lista de productos para contar. Con la casilla marcada trae las piezas que debe haber y el equipo solo pone palomita; si ves que no cuentan bien, desmárcala y la lista sale en blanco para que cuenten a ciegas.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {ubics.map((u) => (
            <label key={u.id} className="flex items-center justify-between gap-2 rounded-xl border border-linea px-3 py-2 text-sm">
              <span>{u.nombre}</span>
              <span className="flex items-center gap-1.5"><input type="checkbox" checked={u.lista_con_cantidades !== false} onChange={(e) => guardarLista(u.id, e.target.checked)} />Con cantidades</span>
            </label>
          ))}
        </div>
      </div>
      {msg && <p className="mt-2 text-sm text-oro-oscuro">{msg}</p>}
    </Tarjeta>
  );
}
