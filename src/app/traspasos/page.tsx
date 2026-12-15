"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase, emailDe } from "@/lib/supabase";
import { clienteTemporal } from "@/lib/clienteTemporal";
import { $, fecha, errorTexto, hoyMX } from "@/lib/fmt";
import { avisar } from "@/lib/avisar";
import { Btn, Tarjeta, Aviso, Campo, inputCls, inputBase } from "@/components/ui";

type Item = { producto_id: number; producto: string; sku: string; imagen: string | null; enviado: number | null; recibido: number | null; costo: number | null };
type T = { id: number; enviado: string; recibido: string | null; estatus: string; notas: string | null; resolucion: string | null; costo_total: number | null;
  origen_id: number; origen: string; destino_id: number; destino: string; envio: string | null; recibio: string | null; dias: number; piezas: number | null; items: Item[] };

const ESTATUS: Record<string, [string, string]> = {
  en_transito: ["En camino", "bg-amber-100 text-amber-800"], recibido: ["Recibido", "bg-emerald-50 text-emerald-800"],
  con_diferencias: ["Con diferencias", "bg-red-100 text-red-800"], resuelto: ["Diferencia resuelta", "bg-stone-200 text-stone-700"], cancelado: ["Cancelado", "bg-stone-200 text-stone-500"],
};
const Chip = ({ e }: { e: string }) => <span className={`rounded px-1.5 py-0.5 text-[11px] ${ESTATUS[e]?.[1] || ""}`}>{ESTATUS[e]?.[0] || e}</span>;
const haceDias = (n: number) => { const d = new Date(hoyMX() + "T12:00:00"); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

export default function Traspasos() {
  const { ubicacion, ubicaciones, usuario } = useSesion();
  const verTodo = usuario?.rol === "admin" || usuario?.rol === "gerente" || !!usuario?.asigna_mercancia;
  const asigna = usuario?.rol === "admin" || !!usuario?.asigna_mercancia;
  const [tab, setTab] = useState<"recibir" | "enviar" | "historial">("recibir");
  const [porRecibir, setPorRecibir] = useState<T[]>([]);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [rev, setRev] = useState(0);

  const cargarPendientes = useCallback(async () => {
    if (!ubicacion) return;
    const { data } = await supabase.rpc("lista_traspasos", { p_desde: "2020-01-01", p_hasta: hoyMX(), p_ubic: ubicacion.id, p_estatus: "en_transito" });
    setPorRecibir(((data as T[]) || []).filter((t) => t.destino_id === ubicacion.id));
  }, [ubicacion]);
  useEffect(() => { cargarPendientes(); }, [cargarPendientes, rev]);

  if (usuario?.rol === "asesor" && !usuario.asigna_mercancia) return <Aviso tipo="info">Los traspasos los manejan gerentes y Gustavo.</Aviso>;
  if (!ubicacion) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="font-serif text-4xl">Traspasos</h1>
        <div className="flex rounded-full border border-linea bg-white p-1 text-sm">
          {([["recibir", `Por recibir${porRecibir.length ? ` (${porRecibir.length})` : ""}`], ...(verTodo ? [["enviar", "Enviar"], ["historial", "Historial"]] : [])] as [typeof tab, string][]).map(([k, t]) => (
            <button key={k} onClick={() => { setTab(k); setMsg(null); }} className={`rounded-full px-3.5 py-1.5 ${tab === k ? "bg-carbon text-oro-claro" : "text-stone-600"}`}>{t}</button>))}
        </div>
      </div>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      {tab === "recibir" && <Recibir lista={porRecibir} onListo={(m) => { setMsg(m); setRev((r) => r + 1); }} />}
      {tab === "enviar" && verTodo && <Enviar origenInicial={ubicacion.id} ubicaciones={ubicaciones} puedeElegirOrigen={asigna} onListo={(m) => { setMsg(m); setRev((r) => r + 1); }} />}
      {tab === "historial" && verTodo && <Historial asigna={asigna} />}
    </div>
  );
}

// ───────── Recibir a ciegas ─────────
function Recibir({ lista, onListo }: { lista: T[]; onListo: (m: { t: "ok" | "error"; m: string }) => void }) {
  const [conteo, setConteo] = useState<Record<string, string>>({});
  const [quien, setQuien] = useState(""); const [clave, setClave] = useState("");
  const [error, setError] = useState(""); const [enviando, setEnviando] = useState(false);
  if (lista.length === 0) return <Tarjeta><p className="py-6 text-center text-stone-500">No hay traspasos en camino a esta sucursal.</p></Tarjeta>;
  const recibir = async (t: T) => {
    setError("");
    const faltan = t.items.filter((i) => (conteo[`${t.id}-${i.producto_id}`] ?? "") === "");
    if (faltan.length) return setError("Escribe cuántas piezas llegaron de cada producto (0 si no llegó).");
    setEnviando(true);
    const c = clienteTemporal();
    const { error: e1 } = await c.auth.signInWithPassword({ email: emailDe(quien), password: clave }); setClave("");
    if (e1) { setEnviando(false); return setError("Usuario o contraseña incorrectos"); }
    const { data, error: e2 } = await c.rpc("recibir_traspaso", { p_id: t.id, p_items: t.items.map((i) => ({ producto_id: i.producto_id, cantidad: Number(conteo[`${t.id}-${i.producto_id}`]) })) });
    c.auth.signOut().catch(() => {}); setEnviando(false);
    if (e2) return setError(errorTexto(e2));
    const dif = (data as { diferencias: number }).diferencias;
    if (dif > 0) avisar("traspaso", t.id);
    setQuien("");
    onListo(dif > 0 ? { t: "error", m: `TR-${t.id} recibido con ${dif} producto(s) con diferencia. Ya se avisó a administración.` } : { t: "ok", m: `TR-${t.id} recibido completo.` });
  };
  return (
    <div className="space-y-4">{lista.map((t) => (
      <Tarjeta key={t.id} titulo={`TR-${t.id} · desde ${t.origen}`}>
        <p className="mb-3 text-sm text-stone-500">Enviado {fecha(t.enviado)} por {t.envio}{t.notas ? ` · ${t.notas}` : ""}. Abre la caja y cuenta lo que llegó de cada producto, sin adivinar: el sistema compara contra lo enviado.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{t.items.map((i) => (
          <label key={i.producto_id} className="flex items-center gap-3 rounded-xl border border-linea bg-white p-2">
            {i.imagen ? <img src={i.imagen} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <div className="h-12 w-12 rounded-lg bg-crema" />}
            <span className="flex-1 text-sm">{i.producto}<span className="block text-xs text-stone-400">{i.sku}</span></span>
            <input className="w-16 rounded-lg border border-linea px-2 py-1.5 text-center" inputMode="numeric" placeholder="?" value={conteo[`${t.id}-${i.producto_id}`] ?? ""}
              onChange={(e) => setConteo({ ...conteo, [`${t.id}-${i.producto_id}`]: e.target.value.replace(/\D/g, "") })} />
          </label>))}</div>
        {error && <div className="mt-3"><Aviso tipo="error">{error}</Aviso></div>}
        <form className="mt-4 grid gap-3 border-t border-crema pt-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" autoComplete="off" onSubmit={(e) => { e.preventDefault(); recibir(t); }}>
          <Campo label="Tu usuario"><input className={inputCls} value={quien} onChange={(e) => setQuien(e.target.value)} autoCapitalize="none" /></Campo>
          <Campo label="Tu contraseña"><input className={inputCls} type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" /></Campo>
          <Btn type="submit" disabled={enviando || !quien || !clave}>{enviando ? "Guardando…" : "Confirmar recepción"}</Btn>
        </form>
      </Tarjeta>))}</div>
  );
}

// ───────── Enviar ─────────
function Enviar({ origenInicial, ubicaciones, puedeElegirOrigen, onListo }: { origenInicial: number; ubicaciones: { id: number; nombre: string; tipo?: string }[]; puedeElegirOrigen: boolean; onListo: (m: { t: "ok" | "error"; m: string }) => void }) {
  const [origen, setOrigen] = useState(origenInicial);
  const [destino, setDestino] = useState("");
  const [inv, setInv] = useState<{ producto_id: number; cantidad: number; productos: { nombre: string; sku: string; costo: number } }[]>([]);
  const [q, setQ] = useState("");
  const [carrito, setCarrito] = useState<{ producto_id: number; nombre: string; cantidad: number; motivo?: string }[]>([]);
  const [notas, setNotas] = useState("");
  const [error, setError] = useState(""); const [cargando, setCargando] = useState(false);
  const [hecho, setHecho] = useState<number | null>(null);
  useEffect(() => {
    supabase.from("inventario").select("producto_id,cantidad,productos(nombre,sku,costo)").eq("ubicacion_id", origen).gt("cantidad", 0)
      .then(({ data }) => setInv(((data as unknown as typeof inv) || []).sort((a, b) => a.productos.nombre.localeCompare(b.productos.nombre))));
    setCarrito([]);
  }, [origen]);
  const disp = (id: number) => inv.find((i) => i.producto_id === id)?.cantidad ?? 0;
  const costo = carrito.reduce((s, c) => s + c.cantidad * Number(inv.find((i) => i.producto_id === c.producto_id)?.productos.costo || 0), 0);
  const filtrados = useMemo(() => inv.filter((i) => q && (i.productos.nombre.toLowerCase().includes(q.toLowerCase()) || i.productos.sku.includes(q))).slice(0, 8), [inv, q]);
  const poner = (id: number, nombre: string, n: number, motivo?: string) => setCarrito((c) => {
    const resto = c.filter((x) => x.producto_id !== id); return n > 0 ? [...resto, { producto_id: id, nombre, cantidad: Math.min(n, disp(id)), motivo }] : resto;
  });
  const sugerido = async () => {
    if (!destino) return setError("Primero elige a dónde se envía");
    setError(""); setCargando(true);
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch(`/api/traspasos/sugerido?origen=${origen}&destino=${destino}`, { headers: { Authorization: `Bearer ${s.session?.access_token}` } });
    const j = await r.json(); setCargando(false);
    if (!r.ok) return setError(j.error || "No se pudo calcular el sugerido");
    if (!j.items.length) return setError("El modelo no sugiere enviar nada hoy a esa sucursal.");
    setCarrito(j.items);
  };
  const enviar = async () => {
    setError("");
    const { data, error } = await supabase.rpc("enviar_traspaso", { p_origen: origen, p_destino: Number(destino), p_items: carrito.map((c) => ({ producto_id: c.producto_id, cantidad: c.cantidad })), p_notas: notas || null });
    if (error) return setError(errorTexto(error));
    setHecho(Number(data)); setCarrito([]); setNotas("");
    onListo({ t: "ok", m: `Traspaso TR-${data} enviado. Imprime la hoja de surtido para que viaje con la mercancía.` });
  };
  if (hecho) return (
    <Tarjeta titulo={`TR-${hecho} enviado`}>
      <div className="flex flex-wrap gap-2">
        <a href={`/traspasos/hoja/${hecho}?imprimir=1`} target="_blank" rel="noreferrer" className="rounded-xl bg-carbon px-4 py-2 text-oro-claro">Imprimir hoja de surtido</a>
        <Btn tipo="secundario" onClick={() => setHecho(null)}>Enviar otro</Btn>
      </div>
    </Tarjeta>);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <Tarjeta titulo="Productos">
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <Campo label="Sale de"><select className={inputCls} value={origen} disabled={!puedeElegirOrigen} onChange={(e) => setOrigen(Number(e.target.value))}>
            {ubicaciones.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></Campo>
          <Campo label="Va a"><select className={inputCls} value={destino} onChange={(e) => setDestino(e.target.value)}>
            <option value="">Elige…</option>{ubicaciones.filter((u) => u.id !== origen).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></Campo>
        </div>
        <div className="flex gap-2">
          <input className={inputBase + " flex-1"} placeholder="Buscar producto por nombre o SKU" value={q} onChange={(e) => setQ(e.target.value)} />
          <Btn tipo="secundario" disabled={cargando} onClick={sugerido}>{cargando ? "Calculando…" : "Cargar sugerido"}</Btn>
        </div>
        <div className="mt-2 divide-y">{filtrados.map((i) => (
          <button key={i.producto_id} className="flex w-full justify-between px-2 py-2 text-left text-sm hover:bg-marfil" onClick={() => { poner(i.producto_id, i.productos.nombre, (carrito.find((c) => c.producto_id === i.producto_id)?.cantidad || 0) + 1); setQ(""); }}>
            <span>{i.productos.nombre}</span><span className="text-stone-500">hay {i.cantidad}</span></button>))}</div>
        <p className="mt-2 text-xs text-stone-500">“Cargar sugerido” usa Proyecciones: desde bodega, lo que le falta a la sucursal para ~3 semanas; entre sucursales, lo que no rota aquí y allá sí se vende.</p>
      </Tarjeta>
      <Tarjeta titulo={`Traspaso · ${carrito.reduce((s, c) => s + c.cantidad, 0)} piezas`}>
        <div className="space-y-2">{carrito.sort((a, b) => a.nombre.localeCompare(b.nombre)).map((c) => (
          <div key={c.producto_id} className="flex items-center gap-2 text-sm">
            <span className="flex-1">{c.nombre}{c.motivo && <span className="block text-[11px] text-stone-500">{c.motivo}</span>}</span>
            <input className="w-14 rounded border px-1.5 py-1 text-center" inputMode="numeric" value={c.cantidad} onChange={(e) => poner(c.producto_id, c.nombre, Number(e.target.value.replace(/\D/g, "")), c.motivo)} />
            <button className="text-stone-400 hover:text-red-600" onClick={() => poner(c.producto_id, c.nombre, 0)}>✕</button>
          </div>))}
          {carrito.length === 0 && <p className="py-4 text-center text-sm text-stone-500">Agrega productos o carga el sugerido.</p>}
        </div>
        <div className="mt-3 border-t border-crema pt-3 text-sm">Valor a costo: <b>{$(costo)}</b></div>
        <input className={inputCls + " mt-3"} placeholder="Notas (opcional)" value={notas} onChange={(e) => setNotas(e.target.value)} />
        {error && <div className="mt-3"><Aviso tipo="error">{error}</Aviso></div>}
        <Btn className="mt-3 w-full" disabled={!destino || carrito.length === 0} onClick={enviar}>Enviar traspaso</Btn>
      </Tarjeta>
    </div>
  );
}

// ───────── Historial ─────────
function Historial({ asigna }: { asigna: boolean }) {
  const [desde, setDesde] = useState(haceDias(14)); const [hasta, setHasta] = useState(hoyMX());
  const [estatus, setEstatus] = useState(""); const [lista, setLista] = useState<T[]>([]); const [sel, setSel] = useState<T | null>(null);
  const [nota, setNota] = useState(""); const [msg, setMsg] = useState(""); const [rev, setRev] = useState(0);
  useEffect(() => {
    supabase.rpc("lista_traspasos", { p_desde: desde, p_hasta: hasta, p_ubic: null, p_estatus: estatus || null }).then(({ data }) => {
      const l = (data as T[]) || []; setLista(l); setSel((s) => (s ? l.find((x) => x.id === s.id) || null : null));
    });
  }, [desde, hasta, estatus, rev]);
  const accion = async (fn: string, args: Record<string, unknown>, ok: string) => {
    const { error } = await supabase.rpc(fn, args); setMsg(error ? errorTexto(error) : ok); if (!error) { setNota(""); setRev((r) => r + 1); }
  };
  const valor = lista.filter((t) => t.estatus === "en_transito").reduce((s, t) => s + Number(t.costo_total || 0), 0);
  return (
    <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
      <Tarjeta titulo="Historial" accion={<div className="flex flex-wrap gap-2 text-sm">
        <input type="date" className={inputBase + " w-40"} value={desde} onChange={(e) => setDesde(e.target.value)} />
        <input type="date" className={inputBase + " w-40"} value={hasta} onChange={(e) => setHasta(e.target.value)} />
        <select className={inputBase + " w-44"} value={estatus} onChange={(e) => setEstatus(e.target.value)}><option value="">Todos</option>{Object.entries(ESTATUS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select></div>}>
        {valor > 0 && <p className="mb-2 text-sm text-stone-500">Mercancía en camino: <b>{$(valor)}</b> a costo.</p>}
        <table className="w-full text-sm"><thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Folio</th><th>De → a</th><th>Envió / recibió</th><th className="text-right">Piezas</th><th className="text-right">Costo</th></tr></thead>
          <tbody>{lista.map((t) => (
            <tr key={t.id} onClick={() => setSel(t)} className={`cursor-pointer border-t border-crema hover:bg-marfil ${sel?.id === t.id ? "bg-crema" : ""}`}>
              <td className="py-1.5"><div className="font-mono text-xs">TR-{t.id}</div><div className="text-xs text-stone-500">{fecha(t.enviado)} <Chip e={t.estatus} />{t.estatus === "en_transito" && t.dias >= 2 && <span className="ml-1 text-[11px] text-red-700">{t.dias} días</span>}</div></td>
              <td>{t.origen} → {t.destino}</td>
              <td className="text-xs">{t.envio}<br />{t.recibio || "—"}{t.recibio && t.recibio === t.envio && <span className="text-red-700"> (misma persona)</span>}</td>
              <td className="text-right">{t.piezas}</td><td className="text-right">{$(t.costo_total)}</td>
            </tr>))}
            {lista.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-stone-500">Sin traspasos</td></tr>}</tbody></table>
      </Tarjeta>
      <div className="xl:sticky xl:top-4 xl:self-start">{sel ? (
        <Tarjeta titulo={`TR-${sel.id}`}>
          <div className="mb-2 text-sm">{sel.origen} → {sel.destino} · <Chip e={sel.estatus} /></div>
          {sel.notas && <p className="mb-2 text-xs text-stone-500">Notas: {sel.notas}</p>}
          <table className="w-full text-sm"><thead><tr className="text-left text-xs text-stone-500"><th>Producto</th><th className="text-right">Envió</th><th className="text-right">Llegó</th></tr></thead>
            <tbody>{sel.items.map((i) => { const d = i.recibido === null ? 0 : (i.recibido - (i.enviado || 0));
              return <tr key={i.producto_id} className={`border-t border-crema ${d !== 0 ? "bg-red-50" : ""}`}><td className="py-1">{i.producto}</td><td className="text-right">{i.enviado}</td>
                <td className="text-right">{i.recibido ?? "—"}{d !== 0 && <b className="text-red-700"> ({d > 0 ? "+" : ""}{d})</b>}</td></tr>; })}</tbody></table>
          {sel.resolucion && <p className="mt-2 text-xs text-stone-500">{sel.resolucion}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={`/traspasos/hoja/${sel.id}`} target="_blank" rel="noreferrer" className="rounded-lg border border-linea px-3 py-1.5 text-xs">Hoja de surtido</a>
          </div>
          {sel.estatus === "con_diferencias" && asigna && (
            <div className="mt-3 space-y-2 border-t border-crema pt-3">
              <p className="text-sm">¿Qué pasó con la diferencia?</p>
              <input className={inputCls} placeholder="Nota (qué se encontró)" value={nota} onChange={(e) => setNota(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Btn tipo="secundario" onClick={() => accion("resolver_traspaso", { p_id: sel.id, p_regresar: true, p_nota: nota || null }, "Se ajustó el inventario del origen")}>Error de envío: ajustar origen</Btn>
                <Btn tipo="peligro" onClick={() => accion("resolver_traspaso", { p_id: sel.id, p_regresar: false, p_nota: nota || null }, "Se dio por perdida")}>Se perdió</Btn>
              </div>
            </div>)}
          {sel.estatus === "en_transito" && (asigna || sel.envio) && (
            <div className="mt-3 space-y-2 border-t border-crema pt-3">
              <input className={inputCls} placeholder="Motivo para cancelar" value={nota} onChange={(e) => setNota(e.target.value)} />
              <Btn tipo="peligro" disabled={nota.trim().length < 3} onClick={() => accion("cancelar_traspaso", { p_id: sel.id, p_motivo: nota }, "Traspaso cancelado; la mercancía regresó al origen")}>Cancelar traspaso</Btn>
            </div>)}
          {msg && <p className="mt-2 text-sm text-oro-oscuro">{msg}</p>}
        </Tarjeta>) : <Tarjeta><p className="py-8 text-center text-sm text-stone-500">Elige un traspaso para ver el detalle.</p></Tarjeta>}</div>
    </div>
  );
}
