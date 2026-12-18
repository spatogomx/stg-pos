"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";

type Fila = { nombre: string; pct: number | null; pct_mes: number | null; hoy?: number; meta_hoy?: number };
type D = { mia: { nombre: string; meta_hoy: number | null; meta_mes: number | null; hoy: number; mes: number } | null; ranking: Fila[] };

const Barra = ({ pct, grande }: { pct: number; grande?: boolean }) => (
  <div className={`w-full overflow-hidden rounded-full bg-crema ${grande ? "h-5" : "h-2.5"}`}>
    <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-600" : pct >= 60 ? "bg-oro" : "bg-[#b5683f]"}`} style={{ width: `${Math.min(100, pct)}%` }} />
  </div>);

// Meta del día de la sucursal, cuánto llevan, cuánto falta y el ranking de sucursales. Se actualiza sola cada minuto.
export default function MetaEnVivo({ ubicacionId, grande = false }: { ubicacionId: number | null; grande?: boolean }) {
  const [d, setD] = useState<D | null>(null);
  useEffect(() => {
    const cargar = () => supabase.rpc("metas_en_vivo", { p_ubic: ubicacionId }).then(({ data }) => setD(data as D));
    cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t);
  }, [ubicacionId]);
  if (!d) return null;
  const m = d.mia;
  const pct = m?.meta_hoy ? (Number(m.hoy) / Number(m.meta_hoy)) * 100 : 0;
  const falta = m?.meta_hoy ? Math.max(0, Number(m.meta_hoy) - Number(m.hoy)) : 0;
  const pctMes = m?.meta_mes ? (Number(m.mes) / Number(m.meta_mes)) * 100 : 0;
  return (
    <div className={`grid gap-4 ${grande ? "lg:grid-cols-[1.3fr_1fr]" : "md:grid-cols-[1.3fr_1fr]"}`}>
      <div className="rounded-2xl border border-linea bg-white p-5">
        <div className="text-xs uppercase tracking-wider text-stone-500">Meta de hoy · {m?.nombre}</div>
        {m?.meta_hoy ? (<>
          <div className={`mt-1 flex items-end justify-between gap-3 ${grande ? "text-6xl" : "text-4xl"} font-serif font-semibold`}>
            <span>{$(m.hoy)}</span><span className={`${grande ? "text-4xl" : "text-2xl"} text-stone-500`}>de {$(m.meta_hoy)}</span></div>
          <div className="mt-3"><Barra pct={pct} grande={grande} /></div>
          <div className={`mt-2 flex justify-between ${grande ? "text-xl" : "text-sm"}`}>
            <b>{pct.toFixed(0)}%</b>
            <span>{falta > 0 ? <>Faltan <b>{$(falta)}</b></> : <b className="text-emerald-700">¡Meta del día lograda!</b>}</span></div>
          {m.meta_mes && <div className="mt-4 border-t border-crema pt-3 text-sm text-stone-600">Mes: {$(m.mes)} de {$(m.meta_mes)} · <b>{pctMes.toFixed(0)}%</b><div className="mt-1"><Barra pct={pctMes} /></div></div>}
        </>) : <p className="mt-2 text-sm text-stone-500">Esta sucursal todavía no tiene meta del mes. Se captura en Administración → Configuración → Metas.</p>}
      </div>
      <div className="rounded-2xl border border-linea bg-white p-5">
        <div className="mb-2 text-xs uppercase tracking-wider text-stone-500">Así van hoy las sucursales</div>
        <ol className="space-y-2">{d.ranking.map((r, i) => (
          <li key={r.nombre} className={`${r.nombre === m?.nombre ? "font-semibold" : ""} ${grande ? "text-lg" : "text-sm"}`}>
            <div className="flex justify-between"><span>{i + 1}. {r.nombre}</span><span>{r.pct ?? 0}%{r.hoy !== undefined && <span className="ml-2 text-xs font-normal text-stone-500">{$(r.hoy)}</span>}</span></div>
            <Barra pct={Number(r.pct || 0)} />
          </li>))}
          {d.ranking.length === 0 && <li className="text-sm text-stone-500">Sin metas capturadas este mes.</li>}
        </ol>
      </div>
    </div>
  );
}
