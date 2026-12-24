"use client";
import { TERMINALES, plazosDe, guardarTerminal } from "@/lib/fmt";

// Con qué terminal se cobró y, si es crédito, a cuántos meses sin intereses (define la comisión bancaria del P&L)
export default function TarjetaCobro({ metodo, terminal, msi, onCambio }: {
  metodo: string; terminal: string; msi: number; onCambio: (t: string, m: number) => void;
}) {
  if (!metodo.startsWith("tarjeta")) return null;
  const plazos = plazosDe(terminal);
  return (
    <div className="mt-2 flex gap-2">
      <select className="min-w-0 flex-1 rounded border px-2 py-1" value={terminal}
        onChange={(e) => { const t = e.target.value; guardarTerminal(t); onCambio(t, plazosDe(t).includes(msi) ? msi : 0); }}>
        <option value="">¿Qué terminal?</option>
        {Object.entries(TERMINALES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      {metodo === "tarjeta_credito" && (
        <select className="w-28 shrink-0 rounded border px-2 py-1" value={msi} onChange={(e) => onCambio(terminal, Number(e.target.value))}>
          {plazos.map((m) => <option key={m} value={m}>{m === 0 ? "Contado" : `${m} MSI`}</option>)}
        </select>
      )}
    </div>
  );
}
