"use client";
import { useEffect, useState } from "react";
import { $ } from "@/lib/fmt";

const DEN = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5];

export default function ContadorEfectivo({ onTotal }: { onTotal: (t: number | null) => void }) {
  const [cant, setCant] = useState<Record<number, string>>({});
  const total = DEN.reduce((s, d) => s + d * (Number(cant[d]) || 0), 0);
  const tocado = Object.values(cant).some((v) => v !== "");
  useEffect(() => { onTotal(tocado ? Math.round(total * 100) / 100 : null); }, [total, tocado, onTotal]);
  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {DEN.map((d) => (
          <label key={d} className="flex items-center gap-2 rounded-lg border border-stone-200 px-2 py-1">
            <span className="w-16 text-right text-sm font-medium">{d >= 20 ? `$${d}` : d === 0.5 ? "50¢" : `$${d}`}</span>
            <span className="text-stone-400">×</span>
            <input inputMode="numeric" className="w-16 rounded border border-stone-300 px-2 py-1"
              value={cant[d] || ""} onChange={(e) => setCant({ ...cant, [d]: e.target.value.replace(/\D/g, "") })} />
          </label>
        ))}
      </div>
      <div className="mt-3 text-lg">Total contado: <b>{$(total)}</b></div>
    </div>
  );
}
