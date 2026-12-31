"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Aviso, Tarjeta } from "@/components/ui";
import { $, errorTexto, hoyMX } from "@/lib/fmt";
import { fechaDia, sumarDias } from "@/lib/fechas";
import { ListaAlertas, type Alerta } from "../control/Alertas";

type S = { id: number; nombre: string; venta: number; meta: number; normal: number; tickets: number; demos: number; con_venta: number; abrio: boolean };
type R = { venta: number; meta: number; normal: number; tickets: number; demos: number; con_venta: number; sucursales: S[]; acciones: string[]; por_revisar: Alerta[]; ventas_sin_asesor: number; respaldo: { fin: string; estatus: string } | null };
const pct = (a: number, b: number) => (b > 0 ? Math.round((a * 100) / b) : null);

export default function Resumen() {
  const [dia, setDia] = useState(""); const [r, setR] = useState<R | null>(null); const [error, setError] = useState("");
  useEffect(() => { setDia(new URLSearchParams(window.location.search).get("dia") || sumarDias(hoyMX(), -1)); }, []);
  useEffect(() => { if (!/^\d{4}-\d\d-\d\d$/.test(dia)) return; setR(null); setError(""); supabase.rpc("resumen_diario", { p_dia: dia }).then(({ data, error }) => (error ? setError(errorTexto(error)) : setR(data as R))); }, [dia]);
  const n = r && [["Vendido", $(r.venta), pct(r.venta, r.meta) !== null ? `${pct(r.venta, r.meta)}% de la meta` : "sin meta cargada"], ["Contra un día normal", r.normal > 0 ? `${pct(r.venta, r.normal)! - 100 >= 0 ? "+" : ""}${pct(r.venta, r.normal)! - 100}%` : "—", `normal: ${$(r.normal)}`],
    ["Ticket promedio", r.tickets ? $(r.venta / r.tickets) : "—", `${r.tickets} tickets`], ["Demos que compraron", r.demos ? `${pct(r.con_venta, r.demos)}%` : "—", `${r.con_venta} de ${r.demos}`]];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="font-serif text-4xl">Resumen del día</h1>{dia && <p className="text-stone-600">{fechaDia(dia)}</p>}</div>
        <div className="flex gap-1"><button aria-label="Día anterior" className="rounded-xl border border-linea bg-white px-3" onClick={() => setDia(sumarDias(dia, -1))}>‹</button><input aria-label="Día" type="date" max={hoyMX()} className="rounded-xl border border-linea bg-white px-3 py-2" value={dia} onChange={(e) => setDia(e.target.value)} /><button aria-label="Día siguiente" disabled={dia >= hoyMX()} className="rounded-xl border border-linea bg-white px-3 disabled:opacity-35" onClick={() => setDia(sumarDias(dia, 1))}>›</button></div></div>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {!r && !error && <p className="py-10 text-center text-stone-500">Cargando…</p>}
      {r && n && <>
        <Tarjeta titulo="Lo más importante"><ol className="list-decimal space-y-2 pl-5">{r.acciones.map((a) => <li key={a}>{a}</li>)}{r.ventas_sin_asesor > 0 && <li>{r.ventas_sin_asesor} {r.ventas_sin_asesor === 1 ? "venta quedó" : "ventas quedaron"} sin asesor. Asígnalo en Recibos.</li>}</ol>
          {!r.acciones.length && !r.ventas_sin_asesor && <p>Todo dentro de lo normal.</p>}</Tarjeta>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{n.map(([t, v, d]) => <div key={t} className="rounded-2xl border border-linea bg-white p-4"><div className="text-xs uppercase tracking-wider text-stone-500">{t}</div><div className="font-serif text-3xl font-semibold">{v}</div><div className="text-xs text-stone-500">{d}</div></div>)}</div>
        <Tarjeta titulo="Por sucursal"><div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-sm"><thead><tr className="text-right text-stone-500"><th className="text-left">Sucursal</th><th>Vendido</th><th>Meta</th><th>Día normal</th><th>Tickets</th><th>Demos</th></tr></thead>
          <tbody>{r.sucursales.map((s) => { const bajo = s.normal > 0 && s.venta < s.normal * 0.6; return <tr key={s.id} className="border-t text-right tabular-nums"><td className="py-2 text-left">{s.nombre}{!s.abrio && <span className="ml-2 text-xs text-[#7a2e22]">no abrió</span>}</td><td className={`font-semibold ${bajo ? "text-[#7a2e22]" : ""}`}>{$(s.venta)}</td><td>{s.meta > 0 ? `${pct(s.venta, s.meta)}%` : "—"}</td><td>{$(s.normal)}</td><td>{s.tickets}</td><td>{s.con_venta}/{s.demos}</td></tr>; })}</tbody></table></div>
          <p className="mt-2 text-xs text-stone-500">Día normal: promedio de los últimos 4 días iguales (por ejemplo, los últimos 4 lunes). En rojo, quien vendió menos del 60%.</p></Tarjeta>
        {r.por_revisar.length > 0 && <Tarjeta titulo="Por revisar"><ListaAlertas filas={r.por_revisar} /></Tarjeta>}
      </>}
    </div>
  );
}
