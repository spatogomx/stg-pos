"use client";
import { hoyMX } from "@/lib/fmt";

export type Cortesia = { cantidad: number; doble: boolean; fecha: string };

// Facial de cortesía de la venta: cuántos, sencillo o doble y fecha tentativa. Sale en el ticket y en la Agenda queda por agendar.
export default function FacialCortesia({ v, onCambio }: { v: Cortesia | null; onCambio: (c: Cortesia | null) => void }) {
  return (
    <div className={`mt-3 rounded-xl border p-3 ${v ? "border-oro bg-crema/60" : "border-linea bg-white"}`}>
      <button type="button" role="switch" aria-checked={!!v} className="flex w-full items-center justify-between gap-2 text-left"
        onClick={() => onCambio(v ? null : { cantidad: 1, doble: false, fecha: "" })}>
        <span className="font-medium">Facial de cortesía</span>
        <span className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition ${v ? "justify-end bg-oro-oscuro" : "justify-start bg-stone-300"}`}><i className="h-6 w-6 rounded-full bg-white shadow" /></span>
      </button>
      {v && <div className="mt-3 space-y-2 text-sm">
        <div className="flex items-center justify-between gap-2"><span>¿Cuántos?</span>
          <span className="flex items-center rounded-lg border border-linea bg-white">
            <button type="button" aria-label="Menos faciales" className="px-4 py-1.5 text-lg" onClick={() => onCambio({ ...v, cantidad: Math.max(1, v.cantidad - 1) })}>−</button>
            <b className="w-6 text-center tabular-nums">{v.cantidad}</b>
            <button type="button" aria-label="Más faciales" className="px-4 py-1.5 text-lg" onClick={() => onCambio({ ...v, cantidad: Math.min(12, v.cantidad + 1) })}>+</button>
          </span></div>
        <div className="grid grid-cols-2 gap-2">{[false, true].map((d) => (
          <button key={String(d)} type="button" onClick={() => onCambio({ ...v, doble: d })} className={`rounded-lg border px-2 py-1.5 ${v.doble === d ? "border-carbon bg-carbon text-oro-claro" : "border-linea bg-white"}`}>{d ? "Doble (viene acompañada)" : "Sencillo"}</button>))}</div>
        <label className="flex items-center justify-between gap-2"><span>Fecha tentativa<span className="block text-xs text-stone-500">Si no la sabe, déjala vacía</span></span>
          <input type="date" className="rounded border border-linea bg-white px-2 py-1.5" min={hoyMX()} value={v.fecha} onChange={(e) => onCambio({ ...v, fecha: e.target.value })} /></label>
        <p className="text-xs text-stone-500">Sale en el ticket y queda en la Agenda, en «Cortesías por agendar», para apartar la hora.</p>
      </div>}
    </div>
  );
}
