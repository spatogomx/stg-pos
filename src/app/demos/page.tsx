"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { errorTexto, fecha, hoyMX } from "@/lib/fmt";
import { Aviso, Btn, Campo, Tarjeta, inputBase, inputCls } from "@/components/ui";

type Demo = { id: number; fecha: string; compro: boolean; nombre: string | null; telefono: string | null; interes: string | null; motivo: string | null; nota: string | null; seguimiento: string | null };
type Res = { nombre: string; demos: number; compraron: number; con_telefono: number; seguimientos_vencidos: number };
const MOTIVOS = ["Precio", "Lo va a pensar", "No traía dinero", "Tenía prisa", "Ya usa otra marca", "Solo quería probar", "Otro"];
const LIMPIO = { nombre: "", telefono: "", interes: "", motivo: "", nota: "", seguimiento: "" };
const masDias = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export default function Demos() {
  const { usuario, ubicacion, ubicaciones } = useSesion();
  const [ubic, setUbic] = useState(0); const [d, setD] = useState(LIMPIO); const [detalle, setDetalle] = useState(false);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null); const [ocupado, setOcupado] = useState(false);
  const [pend, setPend] = useState<Demo[]>([]); const [res, setRes] = useState<Res[]>([]);
  const h = hoyMX(); const [desde, setDesde] = useState(h); const [hasta, setHasta] = useState(h);
  useEffect(() => { if (ubicacion) setUbic(ubicacion.id); }, [ubicacion]);
  const cargar = useCallback(async () => {
    if (!usuario) return;
    const { data } = await supabase.from("crm_demos").select("*").eq("usuario_id", usuario.id).lte("seguimiento", hoyMX()).is("seguimiento_hecho", null).order("seguimiento").limit(50); setPend((data as Demo[]) || []);
    const { data: r, error } = await supabase.rpc("crm_demos_resumen", { p_desde: desde, p_hasta: hasta }); if (error) setMsg({ t: "error", m: errorTexto(error) }); else setRes((r as Res[]) || []);
  }, [usuario, desde, hasta]);
  useEffect(() => { cargar(); }, [cargar]);

  const guardar = async (compro: boolean) => {
    if (!ubic) return setMsg({ t: "error", m: "Elige la sucursal" });
    setOcupado(true); setMsg(null);
    const { error } = await supabase.rpc("crm_guardar_demo", { p: { ...d, ubicacion_id: ubic, compro } });
    setOcupado(false); if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: compro ? "Demo con compra registrada" : "Demo registrada" }); setD(LIMPIO); setDetalle(false); cargar();
  };
  const seguido = async (x: Demo) => { const { error } = await supabase.rpc("crm_demo_seguida", { p_id: x.id }); if (error) setMsg({ t: "error", m: errorTexto(error) }); else cargar(); };
  const ger = usuario?.rol !== "asesor"; const mio = res.find((r) => r.nombre === usuario?.nombre);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="font-serif text-4xl">Demos</h1>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      <Tarjeta titulo="Registrar demo" accion={<select aria-label="Sucursal" className={inputBase} value={ubic} onChange={(e) => setUbic(Number(e.target.value))}><option value={0}>Elige sucursal</option>{ubicaciones.filter((u) => u.tipo !== "bodega").map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>}>
        {!detalle ? <div className="grid grid-cols-2 gap-3"><Btn className="py-5 text-lg" disabled={ocupado} onClick={() => guardar(true)}>Compró</Btn><Btn className="py-5 text-lg" tipo="secundario" disabled={ocupado} onClick={() => setDetalle(true)}>No compró</Btn></div> : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">{MOTIVOS.map((m) => <button key={m} aria-pressed={d.motivo === m} onClick={() => setD({ ...d, motivo: d.motivo === m ? "" : m })} className={`rounded-full border px-3.5 py-2 text-sm ${d.motivo === m ? "border-carbon bg-carbon text-oro-claro" : "border-linea"}`}>{m}</button>)}</div>
            <div className="grid gap-3 sm:grid-cols-2"><Campo label="Nombre"><input className={inputCls} value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
              <Campo label="Teléfono"><input className={inputCls} inputMode="tel" placeholder="10 dígitos" value={d.telefono} onChange={(e) => setD({ ...d, telefono: e.target.value })} /></Campo>
              <Campo label="Qué le interesó"><input className={inputCls} value={d.interes} onChange={(e) => setD({ ...d, interes: e.target.value })} /></Campo>
              <Campo label="Escribirle el"><input type="date" min={h} max={masDias(h, 60)} className={inputCls} value={d.seguimiento} onChange={(e) => setD({ ...d, seguimiento: e.target.value })} /></Campo></div>
            <div className="flex gap-2"><Btn disabled={ocupado} onClick={() => guardar(false)}>Guardar demo</Btn><Btn tipo="secundario" onClick={() => { setDetalle(false); setD(LIMPIO); }}>Regresar</Btn></div>
            <p className="text-xs text-stone-500">Nombre y teléfono son opcionales. Para programar un seguimiento sí hace falta el teléfono.</p>
          </div>)}
        {mio && desde === h && hasta === h && <p className="mt-4 text-sm">Hoy llevas <b>{mio.demos} {mio.demos === 1 ? "demo" : "demos"}</b> y {mio.compraron} con compra.</p>}
      </Tarjeta>
      {pend.length > 0 && <Tarjeta titulo="Te toca escribirles"><ul className="divide-y divide-crema">{pend.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
        <div><b>{x.nombre || "Sin nombre"}</b><div className="text-stone-500">{[x.interes, x.motivo, `demo del ${fecha(x.fecha)}`].filter(Boolean).join(" · ")}</div></div>
        <div className="flex gap-2"><a className="rounded-xl bg-carbon px-4 py-2.5 text-oro-claro" target="_blank" rel="noreferrer" href={`https://wa.me/52${x.telefono}?text=${encodeURIComponent(`Hola${x.nombre ? " " + x.nombre.split(" ")[0] : ""}, soy ${usuario?.nombre} de Spa To Go. `)}`}>WhatsApp</a><Btn tipo="secundario" onClick={() => seguido(x)}>Hecho</Btn></div></li>)}</ul></Tarjeta>}
      <Tarjeta titulo={ger ? "Demos del equipo" : "Mis demos"} accion={<div className="flex flex-wrap gap-2"><input aria-label="Desde" type="date" className={inputBase} value={desde} onChange={(e) => e.target.value && setDesde(e.target.value)} /><input aria-label="Hasta" type="date" className={inputBase} value={hasta} onChange={(e) => e.target.value && setHasta(e.target.value)} /></div>}>
        {res.length === 0 ? <p className="py-4 text-center text-sm text-stone-500">Sin demos en estas fechas</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-right text-stone-500"><th className="py-2 text-left font-medium">Asesor</th><th className="px-2 font-medium">Demos</th><th className="px-2 font-medium">Compraron</th><th className="px-2 font-medium">Conversión</th><th className="px-2 font-medium">Con teléfono</th><th className="px-2 font-medium">Sin seguimiento</th></tr></thead>
          <tbody>{res.map((r) => <tr key={r.nombre} className="border-t border-crema text-right tabular-nums"><td className="py-2 text-left font-medium">{r.nombre}</td><td className="px-2">{r.demos}</td><td className="px-2">{r.compraron}</td><td className="px-2">{Math.round((r.compraron / r.demos) * 100)}%</td><td className="px-2">{r.con_telefono}</td><td className={`px-2 ${r.seguimientos_vencidos ? "font-semibold text-[#7a2e22]" : ""}`}>{r.seguimientos_vencidos}</td></tr>)}</tbody></table></div>}
      </Tarjeta>
    </div>
  );
}
