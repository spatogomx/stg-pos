"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, errorTexto, hoyMX } from "@/lib/fmt";
import { Aviso, Btn, Campo, Tarjeta, inputBase, inputCls } from "@/components/ui";
import { CIERRES, EMBUDOS, NIVELES, Persona, Plantilla, Sucursal, diaCorto, masDias } from "./comun";

const n = (x: number) => Number(x || 0).toLocaleString("es-MX");
type Msg = { t: "ok" | "error"; m: string } | null;

export function Carteras({ sucursales, equipo }: { sucursales: Sucursal[]; equipo: Persona[] }) {
  const [ubic, setUbic] = useState(""); const [filas, setFilas] = useState<{ cartera: string; nivel: number; clientes: number; disponibles: number }[]>([]);
  const [sel, setSel] = useState<{ c: string; nv: number | null } | null>(null);
  const [cuantos, setCuantos] = useState(50); const [quien, setQuien] = useState(""); const [msg, setMsg] = useState<Msg>(null); const [ocupado, setOcupado] = useState(false);
  const cargar = useCallback(async () => { const { data, error } = await supabase.rpc("crm_carteras", { p_ubic: ubic ? Number(ubic) : null }); if (error) setMsg({ t: "error", m: errorTexto(error) }); else setFilas(data || []); }, [ubic]);
  useEffect(() => { cargar(); }, [cargar]);
  const dato = (c: string, nv: number | null) => filas.filter((f) => f.cartera === c && (nv === null || f.nivel === nv)).reduce((s, f) => ({ t: s.t + f.clientes, d: s.d + f.disponibles }), { t: 0, d: 0 });
  const cargarClientes = async () => {
    if (!sel) return; setOcupado(true); setMsg(null);
    const { data, error } = await supabase.rpc("crm_cargar", { p_cartera: sel.c, p_nivel: sel.nv, p_ubic: ubic ? Number(ubic) : null, p_cuantos: cuantos, p_asignar: quien || null });
    setOcupado(false); if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: `${n(data as number)} clientes ya están en Seguimiento para hoy.` }); setSel(null); cargar();
  };
  const nombreSuc = sucursales.find((s) => String(s.id) === ubic)?.nombre;
  return (
    <Tarjeta titulo="Carteras de clientes" accion={<select aria-label="Sucursal" className={inputBase} value={ubic} onChange={(e) => { setUbic(e.target.value); setSel(null); }}><option value="">Todas las sucursales</option>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>}>
      <p className="mb-3 max-w-prose text-sm text-stone-600">Se acomodan solas según la última compra y el total comprado. Toca un número para mandar esos clientes a Seguimiento. Solo cuenta a quienes se puede contactar hoy: con teléfono válido, sin seguimiento abierto y que no pidieron ser excluidos.</p>
      {msg && <div className="mb-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
      <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
        <thead><tr className="text-left text-stone-500"><th className="py-2 font-medium">Total comprado</th>{Object.values(EMBUDOS).map((t) => <th key={t} className="px-2 text-right font-medium">{t}</th>)}</tr></thead>
        <tbody>{[null, 1, 2, 3, 4, 5].map((nv) => <tr key={String(nv)} className="border-t border-crema"><td className={`py-2 ${nv === null ? "font-semibold" : ""}`}>{nv === null ? "Todos los niveles" : NIVELES[nv - 1]}</td>
          {Object.keys(EMBUDOS).map((c) => { const d = dato(c, nv); const on = sel?.c === c && sel.nv === nv; return <td key={c} className="px-2 py-1 text-right"><button disabled={!d.d} onClick={() => { setSel({ c, nv }); setMsg(null); }} className={`whitespace-nowrap rounded-lg px-3 py-1.5 tabular-nums ${on ? "bg-carbon text-oro-claro" : "hover:bg-crema disabled:opacity-40"}`}><b>{n(d.d)}</b> <span className={on ? "" : "text-stone-500"}>de {n(d.t)}</span></button></td>; })}</tr>)}</tbody>
      </table></div>
      {sel && <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl bg-crema p-4">
        <p className="w-full text-sm"><b>{EMBUDOS[sel.c]}</b>, {sel.nv === null ? "todos los niveles" : NIVELES[sel.nv - 1]}{nombreSuc ? `, ${nombreSuc}` : ""}. Entran primero los de compra más reciente.</p>
        <Campo label="Cuántos"><input type="number" min={1} max={500} className={inputBase + " w-28"} value={cuantos} onChange={(e) => setCuantos(Number(e.target.value))} /></Campo>
        <Campo label="Los atiende"><select className={inputBase} value={quien} onChange={(e) => setQuien(e.target.value)}><option value="">Sin asignar</option>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></Campo>
        <Btn disabled={ocupado || cuantos < 1} onClick={cargarClientes}>{ocupado ? "Cargando…" : "Mandar a Seguimiento"}</Btn></div>}
    </Tarjeta>
  );
}

type Queja = { id: number; tipo: string; detalle: string | null; estatus: string; solucion: string | null; creada: string; nombre: string; telefono: string | null; reporto: string; codigo: string | null; sucursal: string | null; asesores: string | null };
const TIPOS: Record<string, string> = { faltante: "Faltante de producto", piel: "Reacción en la piel", trato: "Queja de trato", instrucciones: "No tiene instrucciones", explicacion: "No le explicaron bien", otro: "Molestia" };
const PLAZO: Record<string, number> = { faltante: 2, piel: 8, trato: 24 };
export function Quejas() {
  const [filas, setFilas] = useState<Queja[] | null>(null); const [todas, setTodas] = useState(false); const [sol, setSol] = useState<Record<number, string>>({}); const [err, setErr] = useState("");
  const cargar = useCallback(async () => { const { data, error } = await supabase.rpc("crm_ver_quejas", { p_todas: todas }); if (error) setErr(errorTexto(error)); else setFilas(data); }, [todas]);
  useEffect(() => { cargar(); }, [cargar]);
  const mover = async (q: Queja, estatus: string) => { setErr(""); const { error } = await supabase.rpc("crm_mover_queja", { p_id: q.id, p_estatus: estatus, p_solucion: sol[q.id] || "" }); if (error) setErr(errorTexto(error)); else cargar(); };
  return (
    <Tarjeta titulo="Quejas" accion={<label className="text-sm text-stone-600"><input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> Ver resueltas</label>}>
      <p className="mb-3 text-sm text-stone-600">Solo las ven la gerente de call center y administración.</p>
      {err && <Aviso tipo="error">{err}</Aviso>}
      <ul className="divide-y divide-crema">{(filas || []).map((q) => {
        const horas = (Date.now() - new Date(q.creada).getTime()) / 36e5; const tarde = q.estatus !== "resuelta" && horas > (PLAZO[q.tipo] ?? 48);
        return <li key={q.id} className="space-y-1 py-4 text-sm">
          <div className="flex flex-wrap justify-between gap-2"><b className="text-base">{TIPOS[q.tipo]}</b><span className={tarde ? "font-medium text-[#7a2e22]" : "text-stone-500"}>{q.estatus === "resuelta" ? "Resuelta" : `${q.estatus === "escalada" ? "Escalada" : "Abierta"} desde ${diaCorto(q.creada)}${tarde ? ", fuera de plazo" : ""}`}</span></div>
          <div>{q.nombre}{q.telefono && <> · <a className="underline" href={`tel:+52${q.telefono}`}>{q.telefono}</a></>}</div>
          <div className="text-stone-600">{[q.sucursal, q.asesores && `asesor(es): ${q.asesores}`, q.codigo, `reportó ${q.reporto}`].filter(Boolean).join(" · ")}</div>
          {q.detalle && <p className="max-w-prose">{q.detalle}</p>}
          {q.estatus === "resuelta" ? <p className="text-stone-600">Solución: {q.solucion}</p> : <div className="flex flex-wrap gap-2 pt-1"><input className={inputBase + " min-w-0 flex-1 basis-60"} placeholder="Qué se hizo para resolverla" value={sol[q.id] || ""} onChange={(e) => setSol({ ...sol, [q.id]: e.target.value })} />
            <Btn disabled={!sol[q.id]?.trim()} onClick={() => mover(q, "resuelta")}>Resolver</Btn>{q.estatus === "abierta" && <Btn tipo="secundario" onClick={() => mover(q, "escalada")}>Escalar</Btn>}</div>}
        </li>; })}</ul>
      {filas?.length === 0 && <p className="py-8 text-center text-sm text-stone-500">No hay quejas pendientes</p>}
    </Tarjeta>
  );
}

type Nums = { agentes: Record<string, number | string>[]; sucursales: Record<string, number | string>[]; cierres: Record<string, number>; invalidos: { nombre: string; telefono: string; sucursal: string; asesores: string | null }[] };
export function Numeros({ jefe }: { jefe: boolean }) {
  const h = hoyMX(); const [desde, setDesde] = useState(h); const [hasta, setHasta] = useState(h); const [d, setD] = useState<Nums | null>(null); const [err, setErr] = useState("");
  useEffect(() => { if (!desde || !hasta) return; supabase.rpc("crm_numeros", { p_desde: desde, p_hasta: hasta }).then(({ data, error }) => { if (error) setErr(errorTexto(error)); else { setErr(""); setD(data as Nums); } }); }, [desde, hasta]);
  const lunes = masDias(h, -((new Date(h + "T12:00:00Z").getUTCDay() + 6) % 7));
  const poner = (a: string, b: string) => { setDesde(a); setHasta(b); };
  const unDia = desde === hasta;
  const Tabla = ({ cols, filas, vacio }: { cols: [string, string][]; filas: Record<string, number | string>[]; vacio: string }) => filas.length === 0 ? <p className="py-6 text-center text-sm text-stone-500">{vacio}</p> : (
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-stone-500"><th className="py-2 text-left font-medium">Nombre</th>{cols.map(([k, t]) => <th key={k} className="px-2 text-right font-medium">{t}</th>)}</tr></thead>
      <tbody>{filas.map((f) => <tr key={String(f.nombre)} className="border-t border-crema"><td className="whitespace-nowrap py-2.5 font-medium">{f.nombre}</td>{cols.map(([k]) => <td key={k} className={`whitespace-nowrap px-2 text-right tabular-nums ${k === "sin_resultado" && Number(f[k]) > 0 ? "font-semibold text-[#7a2e22]" : ""}`}>{k === "monto" ? $(f[k]) : k === "total" && unDia ? <b>{n(Number(f[k]))} <span className="font-normal text-stone-500">de 100</span></b> : n(Number(f[k]))}</td>)}</tr>)}</tbody></table></div>);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><Btn tipo="secundario" onClick={() => poner(h, h)}>Hoy</Btn><Btn tipo="secundario" onClick={() => poner(masDias(h, -1), masDias(h, -1))}>Ayer</Btn><Btn tipo="secundario" onClick={() => poner(lunes, h)}>Esta semana</Btn><Btn tipo="secundario" onClick={() => poner(h.slice(0, 8) + "01", h)}>Este mes</Btn>
        <input aria-label="Desde" type="date" className={inputBase} value={desde} onChange={(e) => setDesde(e.target.value)} /><input aria-label="Hasta" type="date" className={inputBase} value={hasta} onChange={(e) => setHasta(e.target.value)} /></div>
      {err && <Aviso tipo="error">{err}</Aviso>}
      {d && <>
        <Tarjeta titulo={jefe ? "Por agente" : "Mis números"}>
          <Tabla vacio="Sin actividad en estas fechas" filas={d.agentes} cols={[["total", "Total llamadas"], ["agendadas", "Agendadas"], ["contactos", "Contestaron"], ["intentos", "No contestaron"], ["whatsapps", "WhatsApp"], ["citas", "Citas nuevas"], ["asistieron", "Asistieron"], ["recompras", "Compraron"], ["monto", "Venta"]]} />
          <p className="mt-3 max-w-prose text-xs text-stone-500">Total llamadas = agendadas + contestaron + no contestaron. La venta sale de la caja, no se captura a mano. Asistieron y compraron cuentan los faciales de estas fechas que agendó cada quien.</p></Tarjeta>
        {jefe && <Tarjeta titulo="Faciales por sucursal"><Tabla vacio="Sin faciales en estas fechas" filas={d.sucursales} cols={[["citas", "Faciales"], ["asistieron", "Asistieron"], ["no_asistieron", "No asistieron"], ["sin_resultado", "Sin marcar"], ["recompras", "Compraron"], ["monto", "Venta"]]} /></Tarjeta>}
        <div className="grid gap-4 lg:grid-cols-2">
          <Tarjeta titulo="Cómo terminaron los seguimientos">{Object.keys(d.cierres).length === 0 ? <p className="py-4 text-sm text-stone-500">Ninguno se cerró en estas fechas</p> : <ul className="divide-y divide-crema text-sm">{Object.entries(d.cierres).sort((a, b) => b[1] - a[1]).map(([k, v]) => <li key={k} className="flex justify-between gap-3 py-2"><span>{CIERRES[k]}</span><b>{n(v)}</b></li>)}</ul>}</Tarjeta>
          {jefe && <Tarjeta titulo="Teléfonos inválidos por corregir">{d.invalidos.length === 0 ? <p className="py-4 text-sm text-stone-500">Ninguno en estas fechas</p> : <ul className="divide-y divide-crema text-sm">{d.invalidos.map((x, i) => <li key={i} className="py-2"><b>{x.nombre}</b> {x.telefono}<div className="text-stone-500">{[x.sucursal, x.asesores].filter(Boolean).join(" · ")}</div></li>)}</ul>}</Tarjeta>}
        </div></>}
    </div>
  );
}

export function Mensajes({ plantillas, onCambio }: { plantillas: Plantilla[]; onCambio: () => void }) {
  const [ed, setEd] = useState<Record<string, string>>({}); const [msg, setMsg] = useState<Msg>(null);
  const guardar = async (p: Plantilla, c: Partial<Plantilla>) => { const { error } = await supabase.from("crm_plantillas").update(c).eq("clave", p.clave); if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: `“${p.nombre}” guardado` }); setEd((x) => { const y = { ...x }; delete y[p.clave]; return y; }); onCambio(); };
  return (
    <Tarjeta titulo="Mensajes de WhatsApp">
      <p className="mb-3 max-w-prose text-sm text-stone-600">Vienen del Manual de Guiones. Se llenan solos: {"{nombre}, {sucursal}, {sucursal_cita}, {fecha}, {hora}, {instrucciones}"}. Lo que dejes entre [corchetes] se tiene que completar antes de mandar.</p>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      <div className="mt-3 grid gap-5 lg:grid-cols-2">{plantillas.map((p) => { const v = ed[p.clave] ?? p.texto; return <div key={p.clave} className="space-y-2">
        <div className="flex items-center justify-between gap-2"><b>{p.nombre}</b><label className="text-sm text-stone-600"><input type="checkbox" checked={p.activa} onChange={(e) => guardar(p, { activa: e.target.checked })} /> En uso</label></div>
        <textarea aria-label={p.nombre} rows={6} className={inputCls + " text-sm"} value={v} onChange={(e) => setEd({ ...ed, [p.clave]: e.target.value })} />
        {v !== p.texto && <Btn disabled={!v.trim()} onClick={() => guardar(p, { texto: v })}>Guardar</Btn>}</div>; })}</div>
    </Tarjeta>
  );
}
