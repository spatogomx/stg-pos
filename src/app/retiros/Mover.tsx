"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Aviso } from "@/components/ui";
import { $, errorTexto, fecha } from "@/lib/fmt";
import { fechaCorta } from "@/lib/fechas";
import { nombreEtapa, type Sobre, type Sucursal } from "./tipos";

type H = { fecha: string; quien: string | null; detalle: { estado: string; por?: string; monto?: number; recibido?: number; nota?: string } };
const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/[$,\s]/g, "")));

// Barra de abajo: con uno o varios sobres elegidos, un clic los cambia de etapa
export function Mover({ sobres, sucursales, cerrar, listo }: { sobres: Sobre[]; sucursales: Sucursal[]; cerrar: () => void; listo: (m: string) => void }) {
  const uno = sobres.length === 1 ? sobres[0] : null;
  const [monto, setMonto] = useState(uno?.monto == null ? "" : String(Number(uno.monto))); const [rec, setRec] = useState(uno?.recibido == null ? "" : String(Number(uno.recibido)));
  const [nota, setNota] = useState(uno?.nota || ""); const [otro, setOtro] = useState<string | null>(null);
  const [hist, setHist] = useState<H[]>([]); const [error, setError] = useState(""); const [ocupado, setOcupado] = useState(false);
  const dia = uno?.dia, ub = uno?.ubicacion_id;
  useEffect(() => { if (dia && ub) supabase.rpc("retiros_historia", { p_dia: dia, p_ubic: ub }).then(({ data }) => setHist((data as H[]) || [])); }, [dia, ub]);
  const total = sobres.reduce((s, x) => s + Number(x.monto || 0), 0);
  const mover = async (estado: string, por?: string) => {
    if (ocupado) return;
    const m = num(monto), r = num(rec);
    if (uno && ((m !== null && !(m >= 0)) || (r !== null && !(r >= 0)))) return setError("Escribe solo la cantidad, sin letras.");
    if (estado === "robo" && !window.confirm(`¿Marcar como robo confirmado ${uno ? "este sobre" : `estos ${sobres.length} sobres`} (${$(uno ? m || 0 : total)})?`)) return;
    setOcupado(true); setError("");
    const cambio = uno && m !== null && m !== (uno.monto === null ? null : Number(uno.monto));
    const { error } = await supabase.rpc("retiros_marcar", { p_sobres: sobres.map((s) => ({ dia: s.dia, ubicacion_id: s.ubicacion_id })), p_estado: estado, p_por: por || null,
      p_recibido: uno && estado === "recibido" ? r : null, p_nota: nota.trim() || null, p_monto: cambio ? m : null });
    setOcupado(false);
    if (error) return setError(errorTexto(error));
    listo(`${sobres.length === 1 ? "1 sobre" : `${sobres.length} sobres`}: ${nombreEtapa({ estado, por })}.`);
  };
  const B = ({ t, c, f }: { t: string; c: string; f: () => void }) => <button disabled={ocupado} onClick={f} className={`rounded-xl px-4 py-2.5 text-sm font-medium disabled:opacity-40 ${c}`}>{t}</button>;
  const campo = "w-full rounded-lg border border-linea px-3 py-2 text-base", nom = (id: number) => sucursales.find((u) => u.id === id)?.nombre || "Sucursal";
  return (
    <div role="region" aria-label="Cambiar etapa" className="fixed inset-x-0 bottom-0 z-40 max-h-[75vh] overflow-y-auto border-t border-linea bg-white p-4 shadow-[0_-8px_24px_-12px_rgba(28,26,23,0.3)]">
      <div className="mx-auto max-w-4xl space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div><b className="text-lg">{uno ? `${nom(uno.ubicacion_id)}, ${fechaCorta(uno.dia)}` : `${sobres.length} sobres, ${$(total)}`}</b>
            {uno && <span className="ml-2 text-sm text-stone-600">{uno.hay_sobre ? nombreEtapa(uno) : uno.automatico ? "Nadie cerró el día: falta el monto" : uno.cerrado ? "Cerró sin efectivo" : "El día no se ha cerrado en STG POS"}{uno.divisas && ` · también ${Object.entries(uno.divisas).map(([k, v]) => `${v} ${k}`).join(", ")}`}</span>}</div>
          <button onClick={cerrar} aria-label="Quitar selección" className="px-2 text-2xl leading-none text-stone-500">×</button>
        </div>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <div className="grid gap-2 sm:grid-cols-[9rem_9rem_1fr]">
          {uno && <label className="text-xs text-stone-600">Dice el sobre<input className={campo} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} /></label>}
          {uno && <label className="text-xs text-stone-600">Contaste al recibir<input className={campo} inputMode="decimal" placeholder={monto || "0"} value={rec} onChange={(e) => setRec(e.target.value)} /></label>}
          <label className={`text-xs text-stone-600 ${uno ? "" : "sm:col-span-3"}`}>Nota (opcional)<input className={campo} value={nota} maxLength={300} onChange={(e) => setNota(e.target.value)} /></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <B t="Gus retiró" c="bg-yellow-200 text-yellow-950" f={() => mover("retirado", "Gus")} />
          <B t="Yuval retiró" c="bg-cyan-100 text-cyan-950" f={() => mover("retirado", "Yuval")} />
          {otro === null ? <B t="Otra persona…" c="border border-linea" f={() => setOtro("")} /> : <span className="flex gap-1"><input autoFocus aria-label="Quién lo retiró" placeholder="Nombre" className="w-32 rounded-lg border border-linea px-3" value={otro} onChange={(e) => setOtro(e.target.value)} /><B t="Retiró" c="bg-cyan-100 text-cyan-950" f={() => (otro.trim() ? mover("retirado", otro.trim()) : setError("Escribe quién lo retiró."))} /></span>}
          <B t="Recibido" c="bg-emerald-600 text-white" f={() => mover("recibido")} />
          <B t="No retirado" c="bg-orange-200 text-orange-950" f={() => mover("no_retirado")} />
          <B t="Robo confirmado" c="border border-red-600 text-red-700" f={() => mover("robo")} />
          {sobres.some((s) => s.estado !== "en_sucursal") && <B t="Regresar a «En sucursal»" c="text-stone-600 underline" f={() => mover("en_sucursal")} />}
        </div>
        {hist.length > 0 && <ul className="space-y-0.5 text-xs text-stone-600">{hist.map((h, i) => <li key={i}>{fecha(h.fecha)} · {h.quien}: {nombreEtapa(h.detalle)}{h.detalle.recibido != null ? ` ${$(h.detalle.recibido)}` : ""}{h.detalle.nota ? `, «${h.detalle.nota}»` : ""}</li>)}</ul>}
      </div>
    </div>
  );
}
