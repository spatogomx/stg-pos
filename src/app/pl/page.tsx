"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { $, errorTexto, hoyMX, TERMINALES } from "@/lib/fmt";
import { Aviso, Btn, Tarjeta, inputBase } from "@/components/ui";

type Fila = { id: number; nombre: string; venta: number; iva: number; efectivo: number; mercancia: number; reposicion?: number; banco: number; comisiones: number;
  renta: number; sueldos_suc: number; gastos_suc: number; sueldos_corp: number; gastos_corp: number; utilidad: number };
type Res = { dias: number; sucursales_activas: number; tasa_sin_detalle: number; sin_detalle: number; filas: Fila[] };
type Fijo = { id: number; ubicacion_id: number | null; categoria: string; concepto: string; monto: number; activo: boolean; hasta: string | null };
type Gasto = { id: number; fecha: string; ubicacion_id: number | null; categoria: string; concepto: string; monto: number };
type Tasa = { terminal: string; msi: number; tasa: number };
const CATS: Record<string, string> = { renta: "Renta", sueldos: "Sueldos", servicios: "Servicios", otros: "Otros gastos" };

const m0 = (n: number) => (Math.round(n) || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
const primeroMes = (d = hoyMX()) => d.slice(0, 8) + "01";
const finMes = (d: string) => { const x = new Date(d.slice(0, 8) + "01T12:00:00"); x.setMonth(x.getMonth() + 1); x.setDate(0); return x.toLocaleDateString("en-CA"); };
const mesPasado = () => { const x = new Date(primeroMes() + "T12:00:00"); x.setDate(0); return x.toLocaleDateString("en-CA"); };

export default function PL() {
  const { usuario } = useSesion();
  const [desde, setDesde] = useState(primeroMes());
  const [hasta, setHasta] = useState(hoyMX());
  const [res, setRes] = useState<Res | null>(null);
  const [err, setErr] = useState("");
  const [ubics, setUbics] = useState<{ id: number; nombre: string }[]>([]);
  const [ver, setVer] = useState(0);

  useEffect(() => { supabase.from("ubicaciones").select("id,nombre").neq("tipo", "bodega").eq("activa", true).order("nombre").then(({ data }) => setUbics(data || [])); }, []);
  useEffect(() => { (async () => {
    setErr(""); const { data, error } = await supabase.rpc("pl", { p_desde: desde, p_hasta: hasta });
    if (error) return setErr(errorTexto(error)); setRes(data as Res);
  })(); }, [desde, hasta, ver]);

  if (!usuario?.ve_pl) return <Aviso tipo="info">El estado de resultados solo lo ve dirección.</Aviso>;
  const nom = (id: number | null) => (id == null ? "Corporativo (se reparte)" : ubics.find((u) => u.id === id)?.nombre || "—");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-serif text-4xl">Estado de resultados</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button className="rounded-full border border-linea bg-white px-3 py-1.5" onClick={() => { setDesde(primeroMes()); setHasta(hoyMX()); }}>Este mes</button>
          <button className="rounded-full border border-linea bg-white px-3 py-1.5" onClick={() => { const f = mesPasado(); setDesde(primeroMes(f)); setHasta(f); }}>Mes pasado</button>
          <input type="date" className={inputBase + " py-1.5"} value={desde} onChange={(e) => setDesde(e.target.value)} />
          <span>a</span>
          <input type="date" className={inputBase + " py-1.5"} value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </div>
      </div>
      {err && <Aviso tipo="error">{err}</Aviso>}
      {res && <Tabla res={res} />}
      <GastosPeriodo ubics={ubics} desde={desde} hasta={hasta} nom={nom} onCambio={() => setVer(ver + 1)} />
      <GastosFijos ubics={ubics} nom={nom} onCambio={() => setVer(ver + 1)} />
      <Tasas onCambio={() => setVer(ver + 1)} />
    </div>
  );
}

function Tabla({ res }: { res: Res }) {
  const f = res.filas;
  const tot = useMemo(() => {
    const t: Record<string, number> = {};
    for (const r of f) for (const [k, v] of Object.entries(r)) if (typeof v === "number" && k !== "id") t[k] = (t[k] || 0) + Number(v);
    return t as unknown as Fila;
  }, [f]);
  const cols = [...f, { ...tot, id: -1, nombre: "Total" }];
  const filas: [string, (r: Fila) => number, string?][] = [
    ["Venta cobrada (con IVA)", (r) => r.venta, "b"],
    ["− IVA", (r) => -r.iva],
    ["Venta sin IVA", (r) => r.venta - r.iva, "b"],
    ["− Mercancía vendida (costo)", (r) => -r.mercancia],
    ["− Reposiciones y garantías (costo)", (r) => -(r.reposicion || 0)],
    ["− Comisiones bancarias", (r) => -r.banco],
    ["− Comisiones de vendedores", (r) => -r.comisiones],
    ["− Renta", (r) => -r.renta],
    ["− Sueldos de la sucursal", (r) => -r.sueldos_suc],
    ["− Gastos de la sucursal", (r) => -r.gastos_suc],
    ["− Sueldos de oficina (su parte)", (r) => -r.sueldos_corp],
    ["− Gastos corporativos (su parte)", (r) => -r.gastos_corp],
    ["Utilidad", (r) => r.utilidad, "u"],
  ];
  return (
    <Tarjeta titulo={`${res.dias} días · ${res.sucursales_activas} sucursales activas`}>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead><tr className="border-b border-linea text-left text-xs text-stone-500"><th className="py-2 pr-3">Concepto</th>
            {cols.map((c) => <th key={c.id} className={`px-2 py-2 text-right ${c.id === -1 ? "text-carbon" : ""}`}>{c.nombre}</th>)}</tr></thead>
          <tbody>
            {filas.map(([t, fn, est]) => (
              <tr key={t} className={`border-b border-linea/60 ${est === "u" ? "bg-crema font-semibold" : est === "b" ? "font-medium" : ""}`}>
                <td className="whitespace-nowrap py-1.5 pr-3">{t}</td>
                {cols.map((c) => { const v = fn(c); return <td key={c.id} className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${est === "u" ? (v < 0 ? "text-[#a65d4e]" : "text-emerald-700") : ""} ${c.id === -1 ? "border-l border-linea bg-marfil font-semibold" : ""}`}>{m0(v)}</td>; })}
              </tr>))}
            <tr className="text-xs text-stone-500"><td className="py-1.5 pr-3">Margen sobre venta sin IVA</td>
              {cols.map((c) => <td key={c.id} className="px-2 text-right">{c.venta - c.iva > 0 ? `${Math.round((c.utilidad / (c.venta - c.iva)) * 1000) / 10}%` : "—"}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-stone-500">
        Comisiones de vendedores con el factor de nómina. La renta y los gastos fijos se cuentan por los días del periodo; lo corporativo se reparte en partes iguales entre las sucursales activas.
        {res.sin_detalle > 0 && <> {$(res.sin_detalle)} se cobraron sin saber la terminal (vienen de MasterPOS o no se eligió); a eso se le aplicó un {Math.round(res.tasa_sin_detalle * 1000) / 10}% estimado.</>}
      </p>
    </Tarjeta>
  );
}

function SelUbic({ ubics, value, onChange }: { ubics: { id: number; nombre: string }[]; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <select className={inputBase + " py-1.5"} value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">Corporativo (se reparte)</option>
      {ubics.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
    </select>
  );
}

function GastosPeriodo({ ubics, desde, hasta, nom, onCambio }: { ubics: { id: number; nombre: string }[]; desde: string; hasta: string; nom: (id: number | null) => string; onCambio: () => void }) {
  const [lista, setLista] = useState<Gasto[]>([]);
  const [n, setN] = useState<{ fecha: string; ubicacion_id: number | null; categoria: string; concepto: string; monto: string }>({ fecha: hoyMX(), ubicacion_id: null, categoria: "otros", concepto: "", monto: "" });
  const [msg, setMsg] = useState("");
  const cargar = useCallback(async () => {
    const { data } = await supabase.from("pl_gastos").select("id,fecha,ubicacion_id,categoria,concepto,monto").gte("fecha", desde).lte("fecha", hasta).order("fecha", { ascending: false });
    setLista((data as Gasto[]) || []);
  }, [desde, hasta]);
  useEffect(() => { cargar(); }, [cargar]);
  const agregar = async () => {
    if (!n.concepto.trim() || !(Number(n.monto) > 0)) return setMsg("Pon concepto y monto");
    const { error } = await supabase.from("pl_gastos").insert({ ...n, concepto: n.concepto.trim(), monto: Number(n.monto) });
    if (error) return setMsg(errorTexto(error));
    setMsg(""); setN({ ...n, concepto: "", monto: "" }); cargar(); onCambio();
  };
  const borrar = async (id: number) => { await supabase.from("pl_gastos").delete().eq("id", id); cargar(); onCambio(); };
  return (
    <Tarjeta titulo="Gastos del periodo (caja chica, compras, reparaciones…)">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input type="date" className={inputBase + " py-1.5"} value={n.fecha} onChange={(e) => setN({ ...n, fecha: e.target.value })} />
        <SelUbic ubics={ubics} value={n.ubicacion_id} onChange={(v) => setN({ ...n, ubicacion_id: v })} />
        <select className={inputBase + " py-1.5"} value={n.categoria} onChange={(e) => setN({ ...n, categoria: e.target.value })}>{Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input className={inputBase + " flex-1 py-1.5"} placeholder="Concepto" value={n.concepto} onChange={(e) => setN({ ...n, concepto: e.target.value })} />
        <input className={inputBase + " w-28 py-1.5 text-right"} placeholder="Monto" inputMode="decimal" value={n.monto} onChange={(e) => setN({ ...n, monto: e.target.value })} />
        <Btn onClick={agregar}>Agregar</Btn>
      </div>
      {msg && <p className="mt-1 text-xs text-[#a65d4e]">{msg}</p>}
      <ul className="mt-3 divide-y divide-linea text-sm">
        {lista.map((g) => <li key={g.id} className="flex items-center justify-between gap-2 py-1.5"><span>{g.fecha} · {nom(g.ubicacion_id)} · {CATS[g.categoria]} · {g.concepto}</span>
          <span className="flex items-center gap-3"><b>{$(g.monto)}</b><button className="text-xs text-stone-400 hover:text-[#a65d4e]" onClick={() => borrar(g.id)}>Quitar</button></span></li>)}
        {lista.length === 0 && <li className="py-3 text-center text-stone-500">Sin gastos capturados en estas fechas.</li>}
      </ul>
    </Tarjeta>
  );
}

function GastosFijos({ ubics, nom, onCambio }: { ubics: { id: number; nombre: string }[]; nom: (id: number | null) => string; onCambio: () => void }) {
  const [lista, setLista] = useState<Fijo[]>([]);
  const [n, setN] = useState<{ ubicacion_id: number | null; categoria: string; concepto: string; monto: string }>({ ubicacion_id: null, categoria: "renta", concepto: "", monto: "" });
  const cargar = useCallback(async () => {
    const { data } = await supabase.from("pl_gastos_fijos").select("id,ubicacion_id,categoria,concepto,monto,activo,hasta").order("categoria").order("concepto");
    setLista((data as Fijo[]) || []);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const cambiar = async (f: Fijo, c: Partial<Fijo>) => { await supabase.from("pl_gastos_fijos").update(c).eq("id", f.id); cargar(); onCambio(); };
  const agregar = async () => {
    if (!n.concepto.trim() || !(Number(n.monto) > 0)) return;
    await supabase.from("pl_gastos_fijos").insert({ ...n, concepto: n.concepto.trim(), monto: Number(n.monto), desde: hoyMX().slice(0, 8) + "01" });
    setN({ ...n, concepto: "", monto: "" }); cargar(); onCambio();
  };
  const grupos = [...new Set(lista.map((f) => f.ubicacion_id ?? 0))].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : nom(a).localeCompare(nom(b))));
  return (
    <Tarjeta titulo="Gastos fijos mensuales">
      <p className="mb-3 text-xs text-stone-500">Montos por mes. Los sueldos de oficina ya incluyen el 4% de nómina y 32% de IMSS (dirección sin IMSS), como en el machote. Desactiva lo que ya no aplique (ej. Scarlett, MasterPOS desde enero).</p>
      <div className="grid gap-4 md:grid-cols-2">
        {grupos.map((g) => { const fs = lista.filter((f) => (f.ubicacion_id ?? 0) === g); return (
          <div key={g} className="rounded-xl border border-linea p-3">
            <div className="mb-1 flex justify-between font-medium"><span>{nom(g === 0 ? null : g)}</span><span>{$(fs.filter((f) => f.activo).reduce((s, f) => s + Number(f.monto), 0))}</span></div>
            {fs.map((f) => (
              <div key={f.id} className={`flex items-center gap-2 py-0.5 text-sm ${f.activo ? "" : "opacity-40"}`}>
                <input type="checkbox" checked={f.activo} onChange={(e) => cambiar(f, { activo: e.target.checked })} />
                <span className="flex-1">{CATS[f.categoria]} · {f.concepto}{f.hasta ? ` (hasta ${f.hasta})` : ""}</span>
                <input className="w-28 rounded border border-linea px-2 py-0.5 text-right" defaultValue={f.monto} inputMode="decimal"
                  onBlur={(e) => { const v = Number(e.target.value); if (v >= 0 && v !== Number(f.monto)) cambiar(f, { monto: v }); }} />
              </div>))}
          </div>); })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <SelUbic ubics={ubics} value={n.ubicacion_id} onChange={(v) => setN({ ...n, ubicacion_id: v })} />
        <select className={inputBase + " py-1.5"} value={n.categoria} onChange={(e) => setN({ ...n, categoria: e.target.value })}>{Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input className={inputBase + " flex-1 py-1.5"} placeholder="Concepto (ej. Renta, Sueldo Joseph, Luz)" value={n.concepto} onChange={(e) => setN({ ...n, concepto: e.target.value })} />
        <input className={inputBase + " w-28 py-1.5 text-right"} placeholder="Mensual" inputMode="decimal" value={n.monto} onChange={(e) => setN({ ...n, monto: e.target.value })} />
        <Btn onClick={agregar}>Agregar fijo</Btn>
      </div>
    </Tarjeta>
  );
}

function Tasas({ onCambio }: { onCambio: () => void }) {
  const [t, setT] = useState<Tasa[]>([]);
  const cargar = useCallback(async () => { const { data } = await supabase.from("pl_tasas").select("*"); setT((data as Tasa[]) || []); }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const plazos = [-1, 0, 3, 6, 9, 12, 18, 24];
  const guardar = async (terminal: string, msi: number, v: number) => {
    await supabase.from("pl_tasas").upsert({ terminal, msi, tasa: v / 100 }); cargar(); onCambio();
  };
  return (
    <Tarjeta titulo="Comisiones de las terminales (%)">
      <table className="text-sm"><thead><tr className="text-xs text-stone-500"><th className="pr-4 text-left">Terminal</th>{plazos.map((p) => <th key={p} className="px-2">{p === -1 ? "Débito" : p === 0 ? "Crédito contado" : `${p} MSI`}</th>)}</tr></thead>
        <tbody>{Object.entries(TERMINALES).map(([k, v]) => <tr key={k}><td className="pr-4">{v}</td>{plazos.map((p) => { const x = t.find((r) => r.terminal === k && r.msi === p); return (
          <td key={p} className="px-1 py-0.5"><input className="w-16 rounded border border-linea px-1 text-right" key={x?.tasa ?? "n"} defaultValue={x ? Math.round(Number(x.tasa) * 10000) / 100 : ""} placeholder="—"
            onBlur={(e) => { const n = Number(e.target.value); if (e.target.value !== "" && n >= 0 && (!x || n / 100 !== Number(x.tasa))) guardar(k, p, n); }} /></td>); })}</tr>)}</tbody></table>
      <p className="mt-2 text-xs text-stone-500">Con IVA incluido. Mercado Pago: tasas Point de diciembre 2026 (cobro al instante + costo de ofrecer MSI). Zettle: del machote de noviembre. Si una terminal no tiene tasa de débito se usa la de contado.</p>
    </Tarjeta>
  );
}
