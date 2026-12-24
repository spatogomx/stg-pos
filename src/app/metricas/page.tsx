"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, hoyMX } from "@/lib/fmt";
import { Tarjeta, inputBase, Aviso } from "@/components/ui";
import { useSesion } from "@/lib/sesion";

type M = { usuario_id: string; nombre: string; usuario: string; nivel: string; activo: boolean; venta: number; venta_cmp: number; variacion: number | null;
  piezas: number; tickets: number; ticket_promedio: number | null; ticket_promedio_cmp: number | null; piezas_por_ticket: number | null;
  dias_trabajados: number; dias_meta: number; dias_cero: number; promedio_diario: number | null; descuento_pct: number | null;
  apartados: number; canceladas: number; clientes: number; recurrentes_pct: number | null; por_dia: { dia: string; venta: number; meta: number }[] };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dt = (s: string) => new Date(s + "T12:00:00Z");
const mas = (s: string, n: number) => { const d = dt(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const lunesDe = (s: string) => mas(s, -((dt(s).getUTCDay() + 6) % 7));
const diasEntre = (a: string, b: string) => Math.round((dt(b).getTime() - dt(a).getTime()) / 864e5);
const menosAnio = (s: string) => { const d = dt(s); d.setUTCFullYear(d.getUTCFullYear() - 1); return iso(d); };
const corto = (s: string) => dt(s).toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" });
const n1 = (x: number) => Number(x).toLocaleString("es-MX", { maximumFractionDigits: 1 });

function rango(p: string): [string, string] {
  const h = hoyMX();
  if (p === "semana") return [lunesDe(h), h];
  if (p === "semana_ant") { const l = mas(lunesDe(h), -7); return [l, mas(l, 6)]; }
  if (p === "mes") return [h.slice(0, 8) + "01", h];
  const ini = dt(h.slice(0, 8) + "01"); ini.setUTCMonth(ini.getUTCMonth() - 1); const fin = mas(h.slice(0, 8) + "01", -1);
  return [iso(ini), fin];
}

type Col = { k: keyof M; t: string; fmt: (m: M) => React.ReactNode; tip?: string };
const COLS: Col[] = [
  { k: "venta", t: "Venta", fmt: (m) => <b>{$(m.venta)}</b> },
  { k: "variacion", t: "vs comparativo", fmt: (m) => m.variacion == null ? <span className="text-stone-400">{m.venta_cmp ? "—" : "sin venta"}</span>
      : <span className={m.variacion >= 0 ? "text-emerald-700" : "text-red-700"}>{m.variacion >= 0 ? "▲" : "▼"} {Math.abs(m.variacion)}%<br /><span className="text-[11px] text-stone-500">{$(m.venta_cmp)}</span></span> },
  { k: "piezas", t: "Piezas", fmt: (m) => n1(m.piezas) },
  { k: "dias_meta", t: "Días en meta", tip: "Días con venta igual o mayor a la meta del día / días trabajados", fmt: (m) => `${m.dias_meta} / ${m.dias_trabajados}` },
  { k: "dias_cero", t: "Días en $0", fmt: (m) => <span className={m.dias_cero > 0 ? "font-semibold text-red-700" : ""}>{m.dias_cero}</span> },
  { k: "promedio_diario", t: "Promedio diario", tip: "Venta / días trabajados", fmt: (m) => m.promedio_diario == null ? "—" : $(m.promedio_diario) },
  { k: "ticket_promedio", t: "Ticket promedio", fmt: (m) => m.ticket_promedio == null ? "—" : <>{$(m.ticket_promedio)}{m.ticket_promedio_cmp ? <><br /><span className="text-[11px] text-stone-500">antes {$(m.ticket_promedio_cmp)}</span></> : null}</> },
  { k: "piezas_por_ticket", t: "Piezas por ticket", fmt: (m) => m.piezas_por_ticket ?? "—" },
  { k: "descuento_pct", t: "Descuento vs lista", tip: "Cuánto abajo del precio de lista vendió en promedio", fmt: (m) => m.descuento_pct == null ? "—" : m.descuento_pct < 0 ? <span className="text-emerald-700">+{Math.abs(m.descuento_pct)}% arriba</span> : `${m.descuento_pct}%` },
  { k: "recurrentes_pct", t: "Clientes que regresan", tip: "Clientes de este periodo que ya habían comprado antes", fmt: (m) => m.recurrentes_pct == null ? "—" : `${m.recurrentes_pct}% de ${m.clientes}` },
  { k: "canceladas", t: "Cancelaciones", fmt: (m) => m.canceladas > 0 ? <span className="text-red-700">{n1(m.canceladas)}</span> : "0" },
];

export default function Metricas() {
  const { usuario } = useSesion();
  const [preset, setPreset] = useState("semana");
  const [desde, setDesde] = useState(rango("semana")[0]); const [hasta, setHasta] = useState(rango("semana")[1]);
  const [modoCmp, setModoCmp] = useState<"anterior" | "anio">("anterior");
  const [ubic, setUbic] = useState(""); const [ubics, setUbics] = useState<{ id: number; nombre: string }[]>([]);
  const [rows, setRows] = useState<M[]>([]); const [err, setErr] = useState(""); const [cargando, setCargando] = useState(false);
  const [orden, setOrden] = useState<keyof M>("venta"); const [asc, setAsc] = useState(false); const [abierto, setAbierto] = useState<string | null>(null);

  const [dCmp, hCmp] = useMemo(() => {
    if (modoCmp === "anio") return [menosAnio(desde), menosAnio(hasta)];
    const n = diasEntre(desde, hasta) + 1; return [mas(desde, -n), mas(hasta, -n)];
  }, [desde, hasta, modoCmp]);

  useEffect(() => { supabase.from("ubicaciones").select("id,nombre").eq("activa", true).order("nombre").then(({ data }) => setUbics(data || [])); }, []);
  useEffect(() => {
    if (usuario?.rol !== "admin" && usuario?.rol !== "operaciones") return;
    setCargando(true);
    supabase.rpc("metricas_asesores", { p_desde: desde, p_hasta: hasta, p_desde_cmp: dCmp, p_hasta_cmp: hCmp, p_ubic: ubic ? Number(ubic) : null })
      .then(({ data, error }) => { setCargando(false); if (error) setErr(error.message); else { setErr(""); setRows((data as M[]) || []); } });
  }, [desde, hasta, dCmp, hCmp, ubic, usuario]);

  const vista = useMemo(() => [...rows].sort((a, b) => {
    const x = a[orden] as number | null, y = b[orden] as number | null;
    if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
    return asc ? x - y : y - x;
  }), [rows, orden, asc]);
  const tot = rows.reduce((s, r) => ({ venta: s.venta + Number(r.venta), cmp: s.cmp + Number(r.venta_cmp), tickets: s.tickets + Number(r.tickets), cero: s.cero + r.dias_cero, trab: s.trab + r.dias_trabajados, meta: s.meta + r.dias_meta }),
    { venta: 0, cmp: 0, tickets: 0, cero: 0, trab: 0, meta: 0 });

  const csv = () => {
    const enc = ["Asesor", "Usuario", "Nivel", "Venta", "Venta comparativo", "Variación %", "Piezas", "Tickets", "Días trabajados", "Días en meta", "Días en $0", "Promedio diario", "Ticket promedio", "Piezas por ticket", "Descuento vs lista %", "Clientes", "Clientes que regresan %", "Apartados", "Cancelaciones"];
    const l = vista.map((m) => [m.nombre, m.usuario, m.nivel, m.venta, m.venta_cmp, m.variacion, m.piezas, m.tickets, m.dias_trabajados, m.dias_meta, m.dias_cero, m.promedio_diario, m.ticket_promedio, m.piezas_por_ticket, m.descuento_pct, m.clientes, m.recurrentes_pct, m.apartados, m.canceladas]
      .map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(","));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + [enc.join(","), ...l].join("\n")], { type: "text/csv" })); a.download = `metricas_${desde}_${hasta}.csv`; a.click();
  };

  if (!usuario) return null;
  if (usuario.rol !== "admin" && usuario.rol !== "operaciones") return <Aviso tipo="info">Las métricas del equipo solo las ve administración. Tus números están en <b>Mi STG</b>.</Aviso>;
  const boton = (k: string, t: string) => <button key={k} onClick={() => { setPreset(k); const [a, b] = rango(k); setDesde(a); setHasta(b); }}
    className={`rounded-full px-3 py-1.5 ${preset === k ? "bg-carbon text-oro-claro" : "text-stone-600"}`}>{t}</button>;

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">Métricas de asesores</h1>
      <Tarjeta>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <div className="flex rounded-full border border-linea bg-white p-1">{[["semana", "Esta semana"], ["semana_ant", "Semana pasada"], ["mes", "Este mes"], ["mes_ant", "Mes pasado"]].map(([k, t]) => boton(k, t))}</div>
          <label className="grid gap-1"><span className="text-xs text-stone-500">Desde</span><input type="date" className={inputBase + " w-40"} value={desde} onChange={(e) => { setPreset(""); setDesde(e.target.value); }} /></label>
          <label className="grid gap-1"><span className="text-xs text-stone-500">Hasta</span><input type="date" className={inputBase + " w-40"} value={hasta} onChange={(e) => { setPreset(""); setHasta(e.target.value); }} /></label>
          <label className="grid gap-1"><span className="text-xs text-stone-500">Comparar contra</span>
            <select className={inputBase + " w-52"} value={modoCmp} onChange={(e) => setModoCmp(e.target.value as never)}>
              <option value="anterior">Periodo anterior</option><option value="anio">Mismo periodo del año pasado</option></select></label>
          <label className="grid gap-1"><span className="text-xs text-stone-500">Sucursal</span>
            <select className={inputBase + " w-44"} value={ubic} onChange={(e) => setUbic(e.target.value)}><option value="">Todas</option>{ubics.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>
          <button onClick={csv} className="rounded-lg border border-linea px-3 py-2">Descargar CSV</button>
        </div>
        <p className="mt-2 text-xs text-stone-500">Comparando {corto(desde)}–{corto(hasta)} contra {corto(dCmp)}–{corto(hCmp)}. Venta = su parte de cada ticket (ventas y apartados, sin cancelados). Meta del día = meta semanal del asesor (o la de su nivel) entre 6 días. Días trabajados = días con entrada en el checador o con alguna venta.</p>
      </Tarjeta>

      <div className="grid gap-3 sm:grid-cols-4">
        {[["Venta del equipo", $(tot.venta), tot.cmp ? `${tot.venta >= tot.cmp ? "▲" : "▼"} ${Math.abs(Math.round((tot.venta / tot.cmp - 1) * 1000) / 10)}% vs ${$(tot.cmp)}` : ""],
          ["Ticket promedio", tot.tickets ? $(tot.venta / tot.tickets) : "—", `${n1(tot.tickets)} tickets`],
          ["Días en meta", tot.trab ? `${Math.round(tot.meta * 100 / tot.trab)}%` : "—", `${tot.meta} de ${tot.trab} días trabajados`],
          ["Días en $0", String(tot.cero), tot.trab ? `${Math.round(tot.cero * 100 / tot.trab)}% de los días trabajados` : ""]].map(([t, v, s]) => (
          <div key={t} className="rounded-2xl border border-linea bg-white p-4"><div className="text-xs text-stone-500">{t}</div><div className="font-serif text-2xl">{v}</div><div className="text-xs text-stone-500">{s}</div></div>))}
      </div>

      <Tarjeta titulo="Por asesor" accion={<span className="text-xs text-stone-500">{cargando ? "Cargando…" : `${rows.length} personas · clic en un nombre para ver día por día`}</span>}>
        {err && <Aviso tipo="error">{err}</Aviso>}
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Asesor</th>
            {COLS.map((c) => <th key={c.k} title={c.tip} className="cursor-pointer select-none px-2 text-right hover:text-carbon" onClick={() => { if (orden === c.k) setAsc(!asc); else { setOrden(c.k); setAsc(false); } }}>
              {c.t}{orden === c.k ? (asc ? " ↑" : " ↓") : ""}</th>)}</tr></thead>
          <tbody>{vista.map((m) => <Fragment key={m.usuario_id}>
            <tr className="cursor-pointer border-t border-crema align-top hover:bg-crema/40" onClick={() => setAbierto(abierto === m.usuario_id ? null : m.usuario_id)}>
              <td className="py-2"><div className="font-medium">{m.nombre}</div><div className="text-[11px] text-stone-500">{m.usuario} · {m.nivel}{!m.activo ? " · inactivo" : ""}</div></td>
              {COLS.map((c) => <td key={c.k} className="px-2 text-right">{c.fmt(m)}</td>)}
            </tr>
            {abierto === m.usuario_id && <tr className="bg-crema/30"><td colSpan={COLS.length + 1} className="px-3 py-3"><PorDia d={m.por_dia} /></td></tr>}
          </Fragment>)}
          {rows.length === 0 && !cargando && !err && <tr><td colSpan={COLS.length + 1} className="py-6 text-center text-stone-500">Sin ventas en este periodo.</td></tr>}
          </tbody></table></div>
      </Tarjeta>
    </div>
  );
}

function PorDia({ d }: { d: { dia: string; venta: number; meta: number }[] }) {
  if (!d.length) return <div className="text-xs text-stone-500">Sin días trabajados en el periodo.</div>;
  const max = Math.max(...d.map((x) => Math.max(Number(x.venta), Number(x.meta))), 1);
  return (
    <div>
      <div className="flex h-36 items-stretch gap-1.5 overflow-x-auto">
        {d.map((x) => { const ok = Number(x.venta) >= Number(x.meta) && Number(x.meta) > 0; const cero = Number(x.venta) <= 0;
          return <div key={x.dia} className="flex min-w-[34px] flex-1 flex-col items-center gap-1" title={`${corto(x.dia)}: ${$(x.venta)} (meta ${$(x.meta)})`}>
            <div className="relative w-full flex-1">
              <div className="absolute bottom-0 w-full rounded-t" style={{ height: `${Math.max(2, (Number(x.venta) / max) * 100)}%`, background: cero ? "#a65d4e" : ok ? "#6b7f6a" : "#b08d57" }} />
              <div className="absolute w-full border-t-2 border-dashed border-carbon/60" style={{ bottom: `${(Number(x.meta) / max) * 100}%` }} />
            </div>
            <div className="text-[10px] text-stone-500">{dt(x.dia).toLocaleDateString("es-MX", { weekday: "narrow", day: "numeric", timeZone: "UTC" })}</div>
          </div>; })}
      </div>
      <div className="mt-2 flex gap-4 text-[11px] text-stone-500"><span><span className="mr-1 inline-block h-2 w-2 bg-[#6b7f6a]" />Cumplió meta</span><span><span className="mr-1 inline-block h-2 w-2 bg-[#b08d57]" />Abajo de la meta</span><span><span className="mr-1 inline-block h-2 w-2 bg-[#a65d4e]" />$0</span><span>- - - Meta del día</span></div>
    </div>
  );
}
