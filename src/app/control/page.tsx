"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { Aviso, Tarjeta } from "@/components/ui";
import { $, errorTexto, hoyMX } from "@/lib/fmt";
import { fechaDia, sumarDias } from "@/lib/fechas";
import { ListaAlertas, type Alerta } from "./Alertas";

type C = { dia: string; ubicacion_id: number; sucursal: string; medio: string; caja: number; recibido: number | null; diferencia: number | null; nota: string | null };
const M: Record<string, string> = { mercadopago: "Mercado Pago", zettle: "Zettle", netpay: "NetPay", transferencia: "Transferencias", efectivo: "Efectivo (sobre)", sin_terminal: "Tarjeta sin terminal" };
const EDITA = ["mercadopago", "zettle", "transferencia", "efectivo"];

export default function Control() {
  const { funciones } = useSesion();
  const [desde, setDesde] = useState(() => sumarDias(hoyMX(), -7)); const [hasta, setHasta] = useState(() => sumarDias(hoyMX(), -1));
  const [tab, setTab] = useState(""); const [cs, setCs] = useState<C[]>([]); const [as, setAs] = useState<Alerta[]>([]); const [error, setError] = useState(""); const [solo, setSolo] = useState(false);
  const act = tab || (funciones.conciliacion ? "conciliacion" : "alertas");
  const cargar = useCallback(async () => {
    if (!desde || !hasta || desde > hasta) return;
    const { data, error } = await supabase.rpc(act === "alertas" ? "alertas" : "conciliacion", { p_desde: desde, p_hasta: hasta });
    if (error) return setError(errorTexto(error)); setError("");
    if (act === "alertas") setAs((data as { filas: Alerta[] }).filas); else setCs(data as C[]);
  }, [act, desde, hasta]);
  useEffect(() => { cargar(); }, [cargar]);
  const guardar = async (c: C, v: string, nota: string) => {
    const n = v.trim() === "" ? null : Number(v.replace(/[$,\s]/g, ""));
    if (n !== null && !(n >= 0)) return setError("Escribe solo la cantidad"); if (n === (c.recibido === null ? null : Number(c.recibido)) && nota === (c.nota || "")) return;
    const { error } = await supabase.rpc("guardar_conciliacion", { p_dia: c.dia, p_ubic: c.ubicacion_id, p_medio: c.medio, p_recibido: n, p_nota: nota });
    if (error) setError(errorTexto(error)); else cargar();
  };
  const mal = (c: C) => c.diferencia !== null && Math.abs(c.diferencia) >= 1;
  const vis = solo ? cs.filter((c) => mal(c) || c.recibido === null) : cs, dias = [...new Set(vis.map((c) => c.dia))];
  const falta = cs.filter(mal).reduce((s, c) => s + Number(c.diferencia), 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3"><h1 className="font-serif text-4xl">Control del dinero</h1>
        <div className="flex items-center gap-2 text-sm"><input aria-label="Desde" type="date" className="rounded-xl border border-linea bg-white px-3 py-2" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} /> a <input aria-label="Hasta" type="date" className="rounded-xl border border-linea bg-white px-3 py-2" value={hasta} max={hoyMX()} onChange={(e) => setHasta(e.target.value)} /></div></div>
      {funciones.conciliacion && funciones.alertas && <div className="flex gap-2">{[["conciliacion", "Conciliación"], ["alertas", "Por revisar"]].map(([k, t]) => <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-1.5 text-sm ${act === k ? "bg-carbon text-oro-claro" : "border border-linea bg-white"}`}>{t}</button>)}</div>}
      {error && <Aviso tipo="error">{error}</Aviso>}
      {act === "alertas" ? <Tarjeta titulo={`Por revisar (${as.length})`}><p className="mb-2 text-xs text-stone-500">Son señales para preguntar, no pruebas de nada malo.</p>{as.length ? <ListaAlertas filas={as} /> : <p className="py-4 text-center text-sm text-stone-500">Nada fuera de lo normal en estas fechas.</p>}</Tarjeta> : <>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Escribe lo que de verdad llegó, antes de comisiones. {falta !== 0 && <b className={falta < 0 ? "text-[#7a2e22]" : ""}>{falta < 0 ? "Faltan" : "Sobran"} {$(Math.abs(falta))} en total.</b>}</span>
          <label className="flex items-center gap-2"><input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} /> Solo pendientes y diferencias</label></div>
        {dias.length === 0 && <p className="py-8 text-center text-stone-500">No hay nada por revisar.</p>}
        {dias.map((d) => <Tarjeta key={d} titulo={fechaDia(d)}><div className="overflow-x-auto"><table className="w-full min-w-[38rem] text-sm"><thead><tr className="text-left text-stone-500"><th>Sucursal</th><th>Medio</th><th className="text-right">Caja</th><th className="w-32 pl-4">Llegó</th><th className="w-28 text-right">Diferencia</th><th className="w-40 pl-4">Nota</th></tr></thead>
          <tbody>{vis.filter((c) => c.dia === d).map((c) => <Fila key={`${c.dia}-${c.ubicacion_id}-${c.medio}-${c.recibido}-${c.nota}`} c={c} mal={mal(c)} guardar={guardar} />)}</tbody></table></div></Tarjeta>)}</>}
    </div>
  );
}

function Fila({ c, mal, guardar }: { c: C; mal: boolean; guardar: (c: C, v: string, nota: string) => void }) {
  const [v, setV] = useState(c.recibido === null ? "" : String(c.recibido)); const [n, setN] = useState(c.nota || "");
  const edita = EDITA.includes(c.medio);
  return <tr className="border-t"><td className="py-1.5">{c.sucursal}</td><td>{M[c.medio] || c.medio}</td><td className="text-right tabular-nums">{$(c.caja)}</td>
    <td className="pl-4">{edita ? <input aria-label={`Llegó de ${c.sucursal}, ${M[c.medio]}`} className="w-28 rounded border px-2 py-1 text-right" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => guardar(c, v, n)} /> : <span className="text-xs text-[#7a2e22]">Falta elegir terminal</span>}</td>
    <td className={`text-right tabular-nums ${mal ? "font-semibold text-[#7a2e22]" : "text-emerald-700"}`}>{c.diferencia === null ? "" : mal ? `${c.diferencia > 0 ? "+" : "−"}${$(Math.abs(c.diferencia))}` : "Cuadra"}</td>
    <td className="pl-4">{edita && v !== "" && <input aria-label="Nota" className="w-full rounded border px-2 py-1" value={n} onChange={(e) => setN(e.target.value)} onBlur={() => guardar(c, v, n)} />}</td></tr>;
}
