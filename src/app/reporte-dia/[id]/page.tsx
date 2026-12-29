"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, METODOS, errorTexto } from "@/lib/fmt";
import { Aviso } from "@/components/ui";
import { DENOMINACIONES, etiquetaDen } from "@/components/ContadorEfectivo";

type N = { n: number; monto: number };
type R = { turno: number; sucursal: string; fecha: string; abierto: string; cerrado: string | null; abrio: string | null; cerro: string | null;
  efectivo_inicial: number; denom_apertura: Record<string, number> | null; efectivo_contado: number | null; denom_cierre: Record<string, number> | null;
  efectivo_sistema: number | null; diferencia: number | null; retiro: number | null; denom_retiro: Record<string, number> | null; notas: string | null;
  pagos: Record<string, number>; cobrado: number; ventas: N; apartados: N & { anticipo?: number }; abonos: N; canceladas: N; piezas: number; productos: { nombre: string; piezas: number }[] };

const hora = (s: string | null) => (s ? new Date(s).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit" }) : "—");

function Denom({ t, d }: { t: string; d: Record<string, number> | null }) {
  if (!d || !Object.keys(d).length) return null;
  return (<div className="mt-2"><div className="text-xs font-semibold uppercase tracking-wider text-stone-500">{t}</div>
    <div className="grid grid-cols-2 gap-x-4 text-sm">{DENOMINACIONES.filter((x) => d[String(x)]).map((x) => (
      <div key={x} className="flex justify-between"><span>{etiquetaDen(x)} × {d[String(x)]}</span><span className="tabular-nums">{$(x * d[String(x)])}</span></div>))}</div></div>);
}

const Fila = ({ a, b, fuerte }: { a: string; b: string; fuerte?: boolean }) => (
  <div className={`flex justify-between gap-3 ${fuerte ? "text-base font-semibold" : "text-sm"}`}><span>{a}</span><span className="tabular-nums">{b}</span></div>);

export default function ReporteDia({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [cierre, setCierre] = useState(false);
  useEffect(() => { setCierre(new URLSearchParams(window.location.search).get("cierre") === "1"); }, []);
  const [r, setR] = useState<R | null>(null); const [err, setErr] = useState("");
  useEffect(() => { supabase.rpc("reporte_dia", { p_turno: Number(id) }).then(({ data, error }) => { if (error) setErr(errorTexto(error)); else setR(data as R); }); }, [id]);
  if (err) return <Aviso tipo="error">{err}</Aviso>;
  if (!r) return <p className="py-10 text-center text-stone-500">Cargando reporte…</p>;
  const cuadra = r.diferencia !== null && Math.abs(Number(r.diferencia)) < 1;
  return (
    <div className="mx-auto max-w-md space-y-4">
      {cierre && r.diferencia !== null && <Aviso tipo={cuadra ? "ok" : "error"}>{cuadra ? `Día cerrado. El efectivo cuadró: ${$(r.efectivo_contado)}.`
        : `Día cerrado con ${Number(r.diferencia) < 0 ? "faltante" : "sobrante"} de ${$(Math.abs(Number(r.diferencia)))}. Ya se avisó a administración.`}</Aviso>}
      {cierre && <p className="text-center text-sm text-stone-600">Toma una foto de este reporte y mándala al grupo de cortes, junto con el corte físico.</p>}
      <div id="reporte-x" className="rounded-2xl border-2 border-carbon bg-white p-5 font-mono">
        <div className="text-center">
          <div className="text-xs tracking-[0.3em]">SPA TO GO MÉXICO</div>
          <div className="mt-1 text-2xl font-bold">REPORTE X</div>
          <div className="font-sans text-lg font-semibold">{r.sucursal}</div>
          <div className="text-sm">{new Date(r.fecha + "T12:00:00").toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</div>
          <div className="text-xs text-stone-500">Día T-{r.turno} · {r.cerrado ? "cerrado" : "abierto (reporte parcial)"}</div>
        </div>
        <hr className="my-3 border-dashed border-stone-400" />
        <Fila a={`Abrió: ${r.abrio || "—"}`} b={hora(r.abierto)} />
        <Fila a={`Cerró: ${r.cerro || "—"}`} b={hora(r.cerrado)} />
        <hr className="my-3 border-dashed border-stone-400" />
        <Fila a={`Ventas (${r.ventas.n})`} b={$(r.ventas.monto)} />
        <Fila a={`Anticipos de apartados nuevos (${r.apartados.n})`} b={$(r.apartados.anticipo ?? r.apartados.monto)} />
        {r.apartados.n > 0 && r.apartados.anticipo !== undefined && <div className="-mt-0.5 mb-1 text-[11px] text-stone-500">Valor de los apartados {$(r.apartados.monto)} · quedan por cobrar {$(r.apartados.monto - r.apartados.anticipo)}</div>}
        <Fila a={`Abonos a apartados (${r.abonos.n})`} b={$(r.abonos.monto)} />
        {r.canceladas.n > 0 && <Fila a={`Canceladas (${r.canceladas.n})`} b={$(r.canceladas.monto)} />}
        <Fila a="Piezas entregadas" b={String(r.piezas)} />
        <hr className="my-3 border-dashed border-stone-400" />
        <div className="text-xs font-semibold uppercase tracking-wider text-stone-500">Cobrado por forma de pago</div>
        {Object.entries(r.pagos).map(([m, v]) => <Fila key={m} a={METODOS[m] || m} b={$(v)} />)}
        <Fila a="Total cobrado" b={$(r.cobrado)} fuerte />
        <hr className="my-3 border-dashed border-stone-400" />
        <div className="text-xs font-semibold uppercase tracking-wider text-stone-500">Efectivo</div>
        <Fila a="Fondo inicial" b={$(r.efectivo_inicial)} />
        {r.efectivo_contado !== null && <Fila a="Contado al cerrar" b={$(r.efectivo_contado)} />}
        {r.efectivo_sistema !== null && <Fila a="Según el sistema" b={$(r.efectivo_sistema)} />}
        {r.diferencia !== null && <Fila a="Diferencia" b={$(r.diferencia)} fuerte />}
        {r.retiro !== null && Number(r.retiro) > 0 && <Fila a="Sobre de retiro" b={$(r.retiro)} fuerte />}
        {r.efectivo_contado !== null && <Fila a="Queda en caja" b={$(Number(r.efectivo_contado) - Number(r.retiro || 0))} />}
        <Denom t="Billetes y monedas al abrir" d={r.denom_apertura} />
        <Denom t="Billetes y monedas al cerrar" d={r.denom_cierre} />
        <Denom t="Billetes y monedas en el sobre" d={r.denom_retiro} />
        {r.productos.length > 0 && <>
          <hr className="my-3 border-dashed border-stone-400" />
          <div className="text-xs font-semibold uppercase tracking-wider text-stone-500">Productos</div>
          {r.productos.map((p) => <Fila key={p.nombre} a={p.nombre} b={`${p.piezas}`} />)}</>}
        {r.notas && <><hr className="my-3 border-dashed border-stone-400" /><p className="text-xs">Notas: {r.notas}</p></>}
        <div className="mt-3 text-center text-[10px] text-stone-500">Generado {new Date().toLocaleString("es-MX", { timeZone: "America/Mexico_City" })}</div>
      </div>
      <div className="flex gap-2 print:hidden">
        <button onClick={() => window.print()} className="flex-1 rounded-xl border border-linea bg-white py-3 font-medium">Imprimir</button>
        <Link href="/" className="flex-1 rounded-xl bg-carbon py-3 text-center font-medium text-oro-claro">Listo</Link>
      </div>
    </div>
  );
}
