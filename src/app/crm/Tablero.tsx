"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, errorTexto, hoyMX } from "@/lib/fmt";
import { EMBUDOS, ETAPAS, Fila, diaCorto, fechaCorta, hora } from "./comun";

type Filtros = { embudo: string; ubic: string; asignado: string; vence: boolean };
type Ganados = { total: number; monto: number; filas: { id: number; nombre: string; total: number; sucursal: string; asignado: string | null; cierre: string; cerrada: string }[] };
const COLS = ["contacto1", "contacto2", "contacto3", "cita", "asistio", "reagendar"];
const POR_COL = 25;

// Qué pasa si se suelta la tarjeta ahí. Las reglas finales las revisa la base de datos.
function destino(f: Fila, a: string): "mover" | "agendar" | "no" {
  if (a === f.etapa) return "no";
  if (a === "cita") return "agendar";
  if (a.startsWith("contacto")) return f.etapa === "cita" ? "no" : "mover";
  if (a === "asistio") return f.etapa === "cita" && !!f.cita_inicio && new Date(f.cita_inicio) <= new Date() ? "mover" : "no";
  if (a === "reagendar") return f.etapa === "cita" || f.etapa === "asistio" ? "mover" : "no";
  return "no";
}

export default function Tablero({ activo, filtros, vuelta, sel, onAbrir, onMsg }: { activo: boolean; filtros: Filtros; vuelta: number; sel: number | null;
  onAbrir: (f: Fila, modo?: "" | "agendar") => void; onMsg: (t: "ok" | "error", m: string) => void }) {
  const [cols, setCols] = useState<Record<string, { total: number; filas: Fila[] }>>({});
  const [gan, setGan] = useState<Ganados>({ total: 0, monto: 0, filas: [] });
  const [limite, setLimite] = useState<Record<string, number>>({});
  const [arrastra, setArrastra] = useState<Fila | null>(null); const [sobre, setSobre] = useState("");
  const turno = useRef(0); const { embudo, ubic, asignado, vence } = filtros;

  const cargar = useCallback(async () => {
    const t = ++turno.current; const p = { embudo, ubic, asignado };
    const [g, ...r] = await Promise.all([supabase.rpc("crm_ganados", { p }),
      ...COLS.map((etapa) => supabase.rpc("crm_lista", { p: { ...p, vence, etapa, limite: limite[etapa] || POR_COL } }))]);
    if (t !== turno.current) return;
    const err = [g, ...r].find((x) => x.error)?.error; if (err) return onMsg("error", errorTexto(err));
    setGan(g.data as Ganados); setCols(Object.fromEntries(COLS.map((c, i) => [c, r[i].data as { total: number; filas: Fila[] }])));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embudo, ubic, asignado, vence, limite]);
  useEffect(() => { if (!activo) return; cargar(); }, [cargar, activo, vuelta]);

  const soltar = async (a: string) => {
    const f = arrastra; setArrastra(null); setSobre("");
    if (!f) return;
    const que = destino(f, a);
    if (que === "agendar") return onAbrir(f, "agendar");
    if (que === "no") return;
    if (f.etapa === "cita" && a === "reagendar") {
      const paso = f.cita_inicio && new Date(f.cita_inicio) <= new Date();
      if (!window.confirm(paso ? `¿Marcar que ${f.nombre} no asistió a su facial?` : `Esto cancela el facial de ${f.nombre}. ¿Continuar?`)) return;
    }
    const antes = cols;                        // se mueve al instante; si la base lo rechaza, regresa
    setCols((c) => ({ ...c, [f.etapa]: { total: c[f.etapa].total - 1, filas: c[f.etapa].filas.filter((x) => x.id !== f.id) }, [a]: { total: c[a].total + 1, filas: [{ ...f, etapa: a }, ...c[a].filas] } }));
    const { error } = await supabase.rpc("crm_mover", { p_op: f.id, p_etapa: a });
    if (error) { setCols(antes); return onMsg("error", errorTexto(error)); }
    onMsg("ok", `${f.nombre}: ${ETAPAS[a]}`); cargar();
  };
  const hoy = hoyMX();

  return (
    <div className="-mx-5 overflow-x-auto px-5 pb-3"><div className="flex min-w-max items-start gap-3">
      {COLS.map((c) => { const d = cols[c]; const que = arrastra ? destino(arrastra, c) : "no"; const activa = sobre === c && que !== "no";
        return (
          <section key={c} aria-label={ETAPAS[c]} onDragOver={(e) => { if (que !== "no") { e.preventDefault(); if (sobre !== c) setSobre(c); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setSobre(""); }} onDrop={(e) => { e.preventDefault(); soltar(c); }}
            className={`w-64 rounded-2xl border p-2 transition ${activa ? "border-oro bg-oro/15" : arrastra && que !== "no" ? "border-dashed border-oro bg-crema/60" : "border-linea bg-crema/60"} ${arrastra && que === "no" && arrastra.etapa !== c ? "opacity-45" : ""}`}>
            <h2 className="flex items-baseline justify-between px-2 py-1.5 text-lg font-semibold"><span>{ETAPAS[c]}</span><span className="font-sans text-sm font-normal text-stone-500">{d ? d.total.toLocaleString("es-MX") : "…"}</span></h2>
            <ul className="max-h-[62vh] min-h-24 space-y-2 overflow-y-auto">{d?.filas.map((f) => {
              const atraso = f.siguiente && f.siguiente < hoy; const debe = f.ul_tipo === "apartado" && f.ul_estatus === "abierta";
              return (
                <li key={f.id} draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(f.id)); setArrastra(f); }} onDragEnd={() => { setArrastra(null); setSobre(""); }}>
                  <button onClick={() => onAbrir(f)} className={`w-full cursor-grab rounded-xl border bg-white p-3 text-left text-sm active:cursor-grabbing ${sel === f.id ? "border-oro" : "border-linea hover:border-oro"} ${arrastra?.id === f.id ? "opacity-40" : ""}`}>
                    <span className="block font-medium">{f.nombre}</span>
                    {c === "cita" && f.cita_inicio ? <span className="block">{diaCorto(f.cita_inicio)}, {hora(f.cita_inicio)}{f.cita_estatus === "confirmada" ? " · confirmada" : ""}</span>
                      : f.ul_total != null && <span className="block text-stone-600">{$(f.ul_total)}{debe ? " · debe apartado" : ""}</span>}
                    <span className="block text-stone-500">{(c === "cita" ? f.cita_sucursal : f.sucursal) || EMBUDOS[f.embudo]}</span>
                    <span className="mt-1 flex justify-between gap-2 text-xs text-stone-500"><span className="truncate">{f.asignado || "Sin asignar"}</span>
                      <span className={`shrink-0 ${atraso ? "font-medium text-[#7a2e22]" : ""}`}>{f.siguiente ? (f.siguiente === hoy ? (f.siguiente_hora ? `Hoy ${f.siguiente_hora.slice(0, 5)}` : "Hoy") : atraso ? `Atrasado: ${fechaCorta(f.siguiente)}` : fechaCorta(f.siguiente)) : ""}</span></span>
                  </button></li>); })}
              {d && d.filas.length === 0 && <li className="rounded-xl border border-dashed border-linea px-3 py-6 text-center text-sm text-stone-500">Nadie aquí</li>}
              {d && d.total > d.filas.length && <li><button className="w-full py-2 text-sm text-oro-oscuro underline" onClick={() => setLimite({ ...limite, [c]: (limite[c] || POR_COL) + 50 })}>Ver más</button></li>}
            </ul>
          </section>); })}
      <section aria-label="Compró" className={`w-64 rounded-2xl border border-linea bg-white p-2 ${arrastra ? "opacity-45" : ""}`}>
        <h2 className="flex items-baseline justify-between px-2 py-1.5 text-lg font-semibold"><span>Compró</span><span className="font-sans text-sm font-normal text-stone-500">{gan.total}</span></h2>
        <p className="px-2 pb-2 text-xs text-stone-500">{$(gan.monto)} en 7 días. Lo marca la caja.</p>
        <ul className="max-h-[56vh] space-y-2 overflow-y-auto">{gan.filas.map((g) => <li key={g.id} className="rounded-xl border border-linea p-3 text-sm"><span className="flex justify-between gap-2 font-medium"><span>{g.nombre}</span><span>{$(g.total)}</span></span><span className="block text-stone-500">{g.sucursal} · {g.cierre === "ganado" ? "en su facial" : "sin facial"}</span></li>)}</ul>
      </section>
    </div></div>
  );
}
