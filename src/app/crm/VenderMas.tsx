"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Aviso, Tarjeta } from "@/components/ui";
import { $, errorTexto } from "@/lib/fmt";
import { fechaCorta } from "@/lib/fechas";

const wa = (tel: string, texto: string) => `https://wa.me/52${tel}?text=${encodeURIComponent(texto)}`;
const nom = (n: string) => (n === "Sin nombre" ? "" : " " + n.trim().split(/\s+/)[0]);
function Contacto({ tel, texto, onWa }: { tel: string; texto: string; onWa?: () => void }) {
  return <div className="flex gap-2"><a className="rounded-lg border border-linea bg-white px-3 py-1.5" href={`tel:+52${tel}`}>Llamar {tel}</a><a className="rounded-lg bg-[#1f7a4d] px-3 py-1.5 text-white" href={wa(tel, texto)} target="_blank" rel="noreferrer" onClick={onWa}>WhatsApp</a></div>;
}
function Resultados({ ops, onElegir }: { ops: [string, string][]; onElegir: (k: string, nota: string) => void }) {
  const [nota, setNota] = useState("");
  return <div className="mt-2 flex flex-wrap items-center gap-1.5"><input aria-label="Nota" className="min-w-40 flex-1 rounded-lg border border-linea px-2 py-1.5" placeholder="Nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
    {ops.map(([k, t]) => <button key={k} className="rounded-full border border-linea bg-white px-3 py-1 text-xs hover:border-oro" onClick={() => { if (k !== "no_contactar" || confirm("¿Pidió que ya no la contacten? No volverá a salir en ninguna lista del CRM.")) onElegir(k, nota); }}>{t}</button>)}</div>;
}

type RD = { id: number; fecha: string; nombre: string; telefono: string; productos: string[] | null; motivo: string | null; interes: string | null; nota: string | null; asesor: string; sucursal: string; intentos: number; ultimo: string | null; ultima_nota: string | null };
type RL = { filas: RD[]; resumen: { demos: number; con_telefono: number; contactadas: number; compraron: number; vendido: number } };
export function Rescate() {
  const [d, setD] = useState<RL | null>(null); const [error, setError] = useState("");
  const cargar = useCallback(async () => { const { data, error } = await supabase.rpc("rescate_lista", { p_dias: 30 }); if (error) setError(errorTexto(error)); else { setError(""); setD(data as RL); } }, []);
  useEffect(() => { cargar(); }, [cargar]);
  if (error) return <Aviso tipo="error">{error}</Aviso>; if (!d) return <p className="py-8 text-center text-stone-500">Cargando…</p>;
  const r = d.resumen;
  return <Tarjeta titulo={`Demos sin compra por contactar (${d.filas.length})`}>
    <p className="mb-3 text-sm text-stone-600">Últimos 30 días: {r.demos} demos sin compra, {r.con_telefono} con teléfono, {r.contactadas} contactadas. Después del contacto compraron {r.compraron} ({$(r.vendido)}). Los primeros 2 días le tocan a quien hizo la demo; después salen aquí.</p>
    {d.filas.length === 0 && <p className="py-4 text-center text-sm text-stone-500">No hay nadie por contactar hoy.</p>}
    <div className="divide-y text-sm">{d.filas.map((f) => <div key={f.id} className="py-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><b>{f.nombre}</b> <span className="text-stone-500">· {f.sucursal} · {fechaCorta(f.fecha)} · la atendió {f.asesor}</span>
      <div>Probó: {f.productos?.join(", ") || "sin detalle"}{f.motivo ? ` · No compró por: ${f.motivo}` : ""}{f.interes ? ` · Le interesa: ${f.interes}` : ""}</div>{f.nota && <div className="text-stone-500">{f.nota}</div>}{f.intentos > 0 && <div className="text-xs text-oro-oscuro">{f.intentos} {f.intentos === 1 ? "intento" : "intentos"}{f.ultima_nota ? ` · ${f.ultima_nota}` : ""}</div>}</div>
      <Contacto tel={f.telefono} texto={`Hola${nom(f.nombre)}, te escribimos de Spa To Go. Hace unos días conociste ${f.productos?.length ? f.productos.join(" y ") : "nuestros productos"} en ${f.sucursal}. ¿Te quedó alguna duda? Con gusto te ayudamos o te agendamos otra visita.`} /></div>
      <Resultados ops={[["no_contesto", "No contestó"], ["interesada", "Interesada"], ["cita", "Va a ir"], ["no_interesa", "No le interesa"], ["no_contactar", "No contactar"]]} onElegir={async (k, nota) => { const { error } = await supabase.rpc("rescate_registrar", { p_demo: f.id, p_resultado: k, p_nota: nota || null }); if (error) setError(errorTexto(error)); else cargar(); }} /></div>)}</div></Tarjeta>;
}

type RC = { id: number; nombre: string; telefono: string; producto: string; compro: string; piezas: number; termina: string; sucursal: string; intentos: number };
export function Recompra() {
  const [fs, setFs] = useState<RC[] | null>(null); const [error, setError] = useState("");
  const cargar = useCallback(async () => { const { data, error } = await supabase.rpc("recompra_lista"); if (error) setError(errorTexto(error)); else { setError(""); setFs(data as RC[]); } }, []);
  useEffect(() => { cargar(); }, [cargar]);
  if (error) return <Aviso tipo="error">{error}</Aviso>; if (!fs) return <p className="py-8 text-center text-stone-500">Cargando…</p>;
  return <Tarjeta titulo={`Por acabarse su producto (${fs.length})`}><p className="mb-3 text-sm text-stone-600">Fecha calculada con los días que dura cada producto (administración los pone en Sistema). Si vuelve a comprarlo, sale sola de la lista.</p>
    {fs.length === 0 && <p className="py-4 text-center text-sm text-stone-500">Nadie por ahora.</p>}
    <div className="divide-y text-sm">{fs.map((f) => <div key={f.id} className="py-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><b>{f.nombre}</b> <span className="text-stone-500">· {f.sucursal}</span><div>{f.piezas > 1 ? `${f.piezas} × ` : ""}{f.producto} · lo compró el {fechaCorta(f.compro)} · se le acaba cerca del {fechaCorta(f.termina)}</div>{f.intentos > 0 && <div className="text-xs text-oro-oscuro">{f.intentos} contacto(s)</div>}</div>
      <Contacto tel={f.telefono} texto={`Hola${nom(f.nombre)}, te escribimos de Spa To Go. Tu ${f.producto} ya debe estar por terminarse. ¿Te apartamos el siguiente en ${f.sucursal} para que no pierdas tus resultados?`} /></div>
      <Resultados ops={[["enviado", "Le escribí"], ["no_contesto", "No contestó"], ["interesada", "Interesada"], ["no_interesa", "No le interesa"], ["no_contactar", "No contactar"]]} onElegir={async (k, nota) => { const { error } = await supabase.rpc("recompra_registrar", { p_item: f.id, p_resultado: k, p_nota: nota || null }); if (error) setError(errorTexto(error)); else cargar(); }} /></div>)}</div></Tarjeta>;
}
