"use client";
import { useEffect, useState } from "react";
import { $ } from "@/lib/fmt";

const DEN = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5];

export const DENOMINACIONES = DEN;
export const etiquetaDen = (d: number) => (d === 0.5 ? "50¢" : `$${d}`);

export default function ContadorEfectivo({ onTotal, onDetalle, titulo = "Total contado" }: { onTotal: (t: number | null) => void; onDetalle?: (d: Record<string, number>) => void; titulo?: string }) {
  const [cant, setCant] = useState<Record<number, string>>({});
  const total = DEN.reduce((s, d) => s + d * (Number(cant[d]) || 0), 0);
  const [cero, setCero] = useState(false);
  const tocado = cero || Object.values(cant).some((v) => v !== "");
  useEffect(() => { onTotal(tocado ? Math.round(total * 100) / 100 : null); }, [total, tocado, onTotal]);
  useEffect(() => { if (onDetalle) onDetalle(Object.fromEntries(Object.entries(cant).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]))); }, [cant, onDetalle]);
  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {DEN.map((d) => (
          <label key={d} className="flex items-center gap-2 rounded-lg border border-stone-200 px-2 py-1">
            <span className="w-16 text-right text-sm font-medium">{etiquetaDen(d)}</span>
            <span className="text-stone-400">×</span>
            <input inputMode="numeric" className="w-16 rounded border border-stone-300 px-2 py-1"
              value={cant[d] || ""} onChange={(e) => { setCero(false); setCant({ ...cant, [d]: e.target.value.replace(/\D/g, "") }); }} />
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className="text-lg">{titulo}: <b>{tocado ? $(total) : "sin contar"}</b></div>
        {!tocado && <button type="button" onClick={() => setCero(true)} className="rounded-lg border border-stone-300 px-3 py-1 text-sm text-stone-600 hover:border-stone-500">No hay efectivo ($0)</button>}
      </div>
    </div>
  );
}
