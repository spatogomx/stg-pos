"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fechaCorta } from "@/lib/fechas";

type S = { combina: { id: number; nombre: string; veces: number }[]; antes: { nombre: string; fecha: string }[] };
// Qué suelen llevar junto con esto y qué ha comprado antes la clienta. Si falla o no hay internet, no aparece.
export default function Sugerencias({ ubic, enCarrito, cliente, onVer }: { ubic: number; enCarrito: number[]; cliente: number | null; onVer: (id: number) => void }) {
  const [s, setS] = useState<S | null>(null);
  const ids = enCarrito.join(",");
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(async () => {
      if (!navigator.onLine) return setS(null);
      const { data } = await supabase.rpc("sugerencias_caja", { p_ubic: ubic, p_productos: ids.split(",").map(Number), p_cliente: cliente });
      if (vivo) setS(data as S);
    }, 400);
    return () => { vivo = false; clearTimeout(t); };
  }, [ubic, ids, cliente]);
  if (!s || (!s.combina.length && !s.antes.length)) return null;
  return (
    <div className="rounded-2xl border border-oro/50 bg-crema/60 px-4 py-3 text-sm">
      {s.combina.length > 0 && <div className="flex flex-wrap items-center gap-2"><b>Combina con:</b>
        {s.combina.map((c) => <button key={c.id} onClick={() => onVer(c.id)} title={`${c.veces} ventas lo llevaron junto`} className="rounded-full border border-oro bg-white px-3 py-1 hover:bg-oro/15">{c.nombre}</button>)}</div>}
      {s.antes.length > 0 && <div className={`text-stone-600 ${s.combina.length ? "mt-2" : ""}`}><b>Ya ha comprado:</b> {s.antes.map((a) => `${a.nombre} (${fechaCorta(a.fecha)})`).join(" · ")}</div>}
    </div>
  );
}
