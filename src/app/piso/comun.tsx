import { ReactNode, createContext, useContext } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

// Cliente con la sesión de quien consulta (en la caja puede ser otra persona que la de la computadora)
export const CliCtx = createContext<SupabaseClient>(supabase);
export const useCli = () => useContext(CliCtx);

export type Demo = { ref: string; demo_id: number | null; venta_id: number | null; fecha: string; compro: boolean; productos: string[]; monto: number; nuevo: boolean | null; motivo: string | null; segundo: boolean | null;
  motivo_segundo: string | null; nota: string | null; nombre: string | null; telefono: string | null; manual: boolean; sucursal: string; asesor?: string };
export type Jornada = { ubicacion_id: number | null; sucursal: string | null; descanso: boolean; turno: string | null; inicio: string | null; fin: string | null; comida_inicio: string | null; comida_min: number; reporte: string | null };
export type Catalogo = { productos: string[]; motivos: string[]; motivos_segundo: string[] };
export type Misiones = { demos: number; ventas: number; nuevos: number };
export type Meta = { tipo: string; nivel: string; demos: number; mes: number };
export type PorCompletar = { venta_id: number; codigo: string; fecha: string; monto: number; nombre: string | null };
export type Pend = { id: number; fecha: string; nombre: string | null; telefono: string; interes: string | null; motivo: string | null };
export type Mio = { jornada: Jornada | null; checador: number | null; caja: number[]; catalogo: Catalogo; misiones: Misiones; meta: Meta; racha: number; hoy: Demo[]; semana: { monto: number; nuevos: number }; por_completar: PorCompletar[]; pendientes: Pend[] };

const TZ = "America/Mexico_City";
export const pesos = (n: number) => Number(n || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
export const hora = (s: string) => new Date(s).toLocaleTimeString("es-MX", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
export const diaHora = (s: string) => new Date(s).toLocaleString("es-MX", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const diaTxt = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("es-MX", { timeZone: "UTC", day: "numeric", month: "short" });
export const masDias = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const lunes = (d: string) => masDias(d, -((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7));
export const mesIni = (d: string) => d.slice(0, 8) + "01";
export const mesFin = (d: string) => { const [a, m] = d.split("-").map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };
export const duracion = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);

export const Barra = ({ t, v, m, txt }: { t: string; v: number; m: number; txt?: string }) => (
  <div><div className="flex items-baseline justify-between gap-3"><span className="text-sm text-stone-600">{t}</span><span className="text-sm tabular-nums">{txt || <><b className="text-lg">{v}</b> de {m}</>}</span></div>
    <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-crema" role="progressbar" aria-label={t} aria-valuenow={v} aria-valuemax={m}><div className={`h-full rounded-full ${m > 0 && v >= m ? "bg-emerald-700" : "bg-oro"}`} style={{ width: `${m > 0 ? Math.min(100, (v / m) * 100) : 0}%` }} /></div></div>);

export const Dato = ({ t, v, nota }: { t: string; v: ReactNode; nota?: ReactNode }) => (
  <div className="min-w-0"><div className="text-sm text-stone-600">{t}</div><div className="truncate text-2xl font-semibold tabular-nums">{v}</div>{nota && <div className="text-xs text-stone-600">{nota}</div>}</div>);

export const Opciones = <T extends string>({ l, v, on, label }: { l: readonly (readonly [T, string])[]; v: T; on: (k: T) => void; label: string }) => (
  <div role="group" aria-label={label} className="flex flex-wrap gap-1">{l.map(([k, t]) => <button key={k} aria-pressed={v === k} onClick={() => on(k)} className={`rounded-full px-4 py-2 text-sm ${v === k ? "bg-carbon text-oro-claro" : "border border-linea bg-white hover:border-oro"}`}>{t}</button>)}</div>);

export const Ranking = ({ l, vacio, dinero }: { l: { t: string; n: number; nota?: string }[]; vacio: string; dinero?: boolean }) => {
  const max = Math.max(1, ...l.map((x) => x.n)); const total = l.reduce((s, x) => s + x.n, 0);
  return l.length === 0 ? <p className="text-sm text-stone-600">{vacio}</p> : <ul className="space-y-2.5 text-sm">{l.map((x) => <li key={x.t}><div className="flex justify-between gap-3"><span>{x.t}</span><span className="shrink-0 tabular-nums"><b>{dinero ? pesos(x.n) : x.n}</b> <span className="text-stone-600">{x.nota ?? pct(x.n, total)}</span></span></div><div className="mt-1 h-1.5 rounded-full bg-oro" style={{ width: `${(x.n / max) * 100}%` }} /></li>)}</ul>; };

export const FilaDemo = ({ d, extra, accion }: { d: Demo; extra?: string; accion?: ReactNode }) => (
  <li className="py-3 text-sm"><div className="flex items-start justify-between gap-3">
    <div className="min-w-0"><div className="font-medium">{d.productos.length ? d.productos.join(", ") : d.manual ? "Sin producto" : "Venta de caja, falta completar"}</div>
      <div className="text-stone-600">{[extra, d.compro ? (d.nuevo === null ? null : d.nuevo ? "Cliente nuevo" : "Cliente recurrente") : d.motivo, d.compro && d.segundo !== null ? (d.segundo ? "Con segundo ticket" : `Sin segundo ticket: ${d.motivo_segundo}`) : null, d.nombre, d.telefono].filter(Boolean).join(" · ")}</div>
      {d.nota && <p className="mt-1 whitespace-pre-wrap break-words">“{d.nota}”</p>}</div>
    <div className="shrink-0 text-right"><div className={`font-semibold tabular-nums ${d.compro ? "text-emerald-800" : "text-stone-600"}`}>{d.compro ? pesos(d.monto) : "No compró"}</div>{accion}</div></div></li>);

// Barras por día: al tocar una se ve su detalle arriba
export function Dias({ datos, sel, on }: { datos: { dia: string; monto: number; ventas: number; demos: number }[]; sel: string | null; on: (d: string | null) => void }) {
  const max = Math.max(1, ...datos.map((d) => d.monto)); const s = datos.find((d) => d.dia === sel); const cada = Math.ceil(datos.length / 7);
  return <div><p className="mb-2 min-h-5 text-sm text-stone-600">{s ? <><b className="text-carbon">{diaTxt(s.dia)}</b>: {pesos(s.monto)}, {s.ventas} ventas, {s.demos} demos</> : "Toca un día para ver su detalle"}</p>
    <div className="flex h-36 items-end gap-0.5 border-b border-linea">{datos.map((d) => <button key={d.dia} aria-label={`${diaTxt(d.dia)}: ${pesos(d.monto)}, ${d.demos} demos`} onClick={() => on(sel === d.dia ? null : d.dia)} className="flex h-full min-w-0 flex-1 items-end"><span className={`block w-full rounded-t ${sel === d.dia ? "bg-carbon" : "bg-oro"}`} style={{ height: `${d.monto ? Math.max(2, (d.monto / max) * 100) : 0}%` }} /></button>)}</div>
    <div className="mt-1 flex gap-0.5 text-xs text-stone-600">{datos.map((d, i) => <span key={d.dia} className="min-w-0 flex-1 whitespace-nowrap text-center">{(datos.length <= 7 || i % cada === 0) && <span className="inline-block">{datos.length <= 7 ? diaTxt(d.dia) : Number(d.dia.slice(8))}</span>}</span>)}</div></div>;
}
