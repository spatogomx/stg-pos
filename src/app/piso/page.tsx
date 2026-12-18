"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { errorTexto, hoyMX } from "@/lib/fmt";
import { Aviso, Btn, Campo, Tarjeta, inputBase, inputCls } from "@/components/ui";

type Pend = { id: number; fecha: string; nombre: string | null; telefono: string; interes: string | null; motivo: string | null };
type Mio = { demos: number; ventas: number; metas: { demos: number; ventas: number }; checador: number | null; caja: number[]; pendientes: Pend[] };
type Equipo = { asesores: { nombre: string; demos: number; ventas: number; telefonos: number; seguidas: number; vencidos: number; motivo: string | null }[]; sucursales: { nombre: string; demos: number; ventas: number }[]; motivos: { motivo: string; n: number }[] };
// Los motivos de siempre, separados en lo que dijo el cliente y lo que faltó de nuestra parte
const DEL_CLIENTE = ["Precio", "No tenía tiempo", "No mostró interés", "Solo estaba viendo", "No quiso escuchar otra opción"];
const DE_MI_PARTE = ["No insistí lo suficiente", "No generé confianza", "No vi oportunidad", "Se me olvidó ofrecer"];
const masDias = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export default function Piso() {
  const { usuario, ubicacion, ubicaciones } = useSesion();
  const [mio, setMio] = useState<Mio | null>(null); const [ubic, setUbic] = useState(0); const [cambiaSuc, setCambiaSuc] = useState(false);
  const [paso, setPaso] = useState<"inicio" | "motivo" | "listo">("inicio"); const [ultima, setUltima] = useState<{ id: number; txt: string } | null>(null);
  const [contacto, setContacto] = useState(false); const [d, setD] = useState({ nombre: "", telefono: "", interes: "", seguimiento: "" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [ocupado, setOcupado] = useState(false); const [vuelta, setVuelta] = useState(0);

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.rpc("crm_mi_piso"); if (error) return setErr(errorTexto(error));
    const m = data as Mio; setMio(m); setVuelta((v) => v + 1);
    setUbic((u) => u || m.checador || ubicacion?.id || 0);
  }, [ubicacion]);
  useEffect(() => { cargar(); }, [cargar]);

  const guardar = async (compro: boolean, motivo = "") => {
    if (!ubic) { setCambiaSuc(true); return setErr("Elige en qué sucursal estás"); }
    if (ocupado) return; setOcupado(true); setErr(""); setOk("");
    const { data, error } = await supabase.rpc("crm_guardar_demo", { p: { ubicacion_id: ubic, compro, motivo } });
    setOcupado(false); if (error) return setErr(errorTexto(error));
    setUltima({ id: data as number, txt: compro ? "Compró" : motivo }); setContacto(false); setD({ nombre: "", telefono: "", interes: "", seguimiento: "" }); setPaso("listo"); cargar();
  };
  const deshacer = async () => { if (!ultima) return; const { error } = await supabase.rpc("crm_demo_borrar", { p_id: ultima.id }); if (error) return setErr(errorTexto(error)); setPaso("inicio"); setUltima(null); setOk("Se borró la demo"); cargar(); };
  const guardarContacto = async () => { if (!ultima) return; setErr(""); const { error } = await supabase.rpc("crm_demo_contacto", { p: { id: ultima.id, ...d } }); if (error) return setErr(errorTexto(error)); setPaso("inicio"); setOk(d.seguimiento ? "Listo, te recordaremos escribirle" : "Contacto guardado"); cargar(); };
  const seguido = async (x: Pend) => { const { error } = await supabase.rpc("crm_demo_seguida", { p_id: x.id }); if (error) setErr(errorTexto(error)); else cargar(); };

  const h = hoyMX(); const suc = ubicaciones.find((u) => u.id === ubic); const enCaja = !!mio?.caja.includes(ubic);
  const Meta = ({ t, v, m }: { t: string; v: number; m: number }) => (
    <div><div className="flex items-baseline justify-between"><span className="text-sm text-stone-600">{t}</span><span className="text-sm"><b className="text-lg">{v}</b> de {m}</span></div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-crema" role="progressbar" aria-label={t} aria-valuenow={v} aria-valuemax={m}><div className={`h-full rounded-full ${v >= m ? "bg-emerald-700" : "bg-oro"}`} style={{ width: `${Math.min(100, (v / m) * 100)}%` }} /></div></div>);
  const Motivos = ({ t, l }: { t: string; l: string[] }) => (
    <div><h3 className="mb-2 text-sm text-stone-600">{t}</h3><div className="grid grid-cols-2 gap-2">{l.map((m) => <button key={m} disabled={ocupado} onClick={() => guardar(false, m)} className="min-h-14 rounded-xl border border-linea bg-white px-3 py-2 text-left font-medium hover:border-oro active:bg-crema disabled:opacity-40">{m}</button>)}</div></div>);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h1 className="font-serif text-4xl">Piso</h1>
        {cambiaSuc || !suc ? <select aria-label="Sucursal" className={inputBase} value={ubic} onChange={(e) => { setUbic(Number(e.target.value)); setCambiaSuc(false); setErr(""); }}><option value={0}>Elige sucursal</option>{ubicaciones.filter((u) => u.tipo !== "bodega").map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
          : <span>{suc.nombre} <button className="py-2 text-sm text-oro-oscuro underline" onClick={() => setCambiaSuc(true)}>Cambiar</button></span>}</div>
      {err && <Aviso tipo="error">{err}</Aviso>}{ok && paso === "inicio" && <Aviso tipo="ok">{ok}</Aviso>}
      {mio && <div className="grid gap-4 rounded-2xl border border-linea bg-white p-4 sm:grid-cols-2"><Meta t="Demos de hoy" v={mio.demos} m={mio.metas.demos} /><Meta t="Ventas de hoy" v={mio.ventas} m={mio.metas.ventas} /></div>}

      {paso === "inicio" && (enCaja
        ? <div className="space-y-2"><button onClick={() => { setPaso("motivo"); setErr(""); setOk(""); }} className="w-full rounded-2xl bg-carbon py-8 font-serif text-3xl text-oro-claro">No compró</button><p className="text-center text-sm text-stone-600">Si compró no registres nada: la venta se cuenta sola al cobrarla.</p></div>
        : <div className="grid grid-cols-2 gap-3"><button onClick={() => { setPaso("motivo"); setErr(""); setOk(""); }} className="rounded-2xl bg-carbon py-8 font-serif text-3xl text-oro-claro">No compró</button><button disabled={ocupado} onClick={() => guardar(true)} className="rounded-2xl border border-oro bg-white py-8 font-serif text-3xl disabled:opacity-40">Compró</button></div>)}
      {paso === "motivo" && <div className="space-y-4"><div className="flex items-baseline justify-between"><h2 className="text-2xl font-semibold">¿Por qué no compró?</h2><button className="py-2 text-sm underline" onClick={() => setPaso("inicio")}>Regresar</button></div>
        <Motivos t="Del cliente" l={DEL_CLIENTE} /><Motivos t="De mi parte" l={DE_MI_PARTE} /><button disabled={ocupado} onClick={() => guardar(false, "Otro")} className="w-full rounded-xl border border-linea bg-white py-3 font-medium">Otro</button></div>}
      {paso === "listo" && ultima && <Tarjeta><div className="space-y-4">
        <div className="flex items-baseline justify-between gap-3"><p><b>Demo registrada.</b> {ultima.txt}</p><button className="shrink-0 py-2 text-sm text-[#7a2e22] underline" onClick={deshacer}>Deshacer</button></div>
        {!contacto ? <div className="grid gap-2 sm:grid-cols-2"><Btn className="py-4" onClick={() => setPaso("inicio")}>Siguiente demo</Btn>{ultima.txt !== "Compró" && <Btn className="py-4" tipo="secundario" onClick={() => setContacto(true)}>Me dejó su teléfono</Btn>}</div>
          : <div className="space-y-3"><div className="grid gap-3 sm:grid-cols-2">
              <Campo label="Teléfono"><input autoFocus className={inputCls} inputMode="tel" placeholder="10 dígitos" value={d.telefono} onChange={(e) => setD({ ...d, telefono: e.target.value })} /></Campo>
              <Campo label="Nombre"><input className={inputCls} value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
              <Campo label="Qué le interesó"><input className={inputCls} value={d.interes} onChange={(e) => setD({ ...d, interes: e.target.value })} /></Campo>
              <Campo label="Recordarme escribirle"><select className={inputCls} value={d.seguimiento} onChange={(e) => setD({ ...d, seguimiento: e.target.value })}><option value="">No</option><option value={masDias(h, 1)}>Mañana</option><option value={masDias(h, 3)}>En 3 días</option><option value={masDias(h, 7)}>En una semana</option><option value={masDias(h, 15)}>En 15 días</option></select></Campo></div>
            <div className="flex gap-2"><Btn onClick={guardarContacto}>Guardar</Btn><Btn tipo="secundario" onClick={() => setPaso("inicio")}>Omitir</Btn></div></div>}</div></Tarjeta>}

      {!!mio?.pendientes.length && paso === "inicio" && <Tarjeta titulo="Te toca escribirles"><ul className="divide-y divide-crema">{mio.pendientes.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
        <div><b>{x.nombre || x.telefono}</b><div className="text-stone-500">{[x.interes, x.motivo, new Date(x.fecha).toLocaleDateString("es-MX", { day: "numeric", month: "short" })].filter(Boolean).join(" · ")}</div></div>
        <div className="flex gap-2"><a className="rounded-xl bg-carbon px-4 py-2.5 text-oro-claro" target="_blank" rel="noreferrer" href={`https://wa.me/52${x.telefono}?text=${encodeURIComponent(`Hola${x.nombre ? " " + x.nombre.split(" ")[0] : ""}, soy ${usuario?.nombre} de Spa To Go. `)}`}>WhatsApp</a><Btn tipo="secundario" onClick={() => seguido(x)}>Hecho</Btn></div></li>)}</ul></Tarjeta>}
      {usuario && usuario.rol !== "asesor" && <EquipoPiso vuelta={vuelta} />}
      {usuario?.rol === "admin" && mio && <Tarjeta titulo="Sucursales que ya venden en esta caja"><p className="mb-2 max-w-prose text-sm text-stone-600">Al activarla, desde ese día las ventas se cuentan solas y el botón “Compró” desaparece. Déjala apagada mientras la sucursal venda en MasterPOS.</p>
        <ul className="grid gap-1 sm:grid-cols-2">{ubicaciones.filter((u) => u.tipo !== "bodega").map((u) => <li key={u.id}><label className="flex items-center gap-3 py-2"><input type="checkbox" className="h-5 w-5" checked={mio.caja.includes(u.id)} onChange={async (e) => { const { error } = await supabase.rpc("crm_caja_sucursal", { p_ubic: u.id, p_activa: e.target.checked }); if (error) setErr(errorTexto(error)); else cargar(); }} />{u.nombre}</label></li>)}</ul></Tarjeta>}
    </div>
  );
}

function EquipoPiso({ vuelta }: { vuelta: number }) {
  const h = hoyMX(); const [desde, setDesde] = useState(h); const [hasta, setHasta] = useState(h); const [e, setE] = useState<Equipo | null>(null); const [err, setErr] = useState("");
  useEffect(() => { supabase.rpc("crm_piso_equipo", { p_desde: desde, p_hasta: hasta }).then(({ data, error }) => { if (error) setErr(errorTexto(error)); else { setErr(""); setE(data as Equipo); } }); }, [desde, hasta, vuelta]);
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—"); const max = e?.motivos[0]?.n || 1;
  return (
    <Tarjeta titulo="Equipo" accion={<div className="flex flex-wrap gap-2"><input aria-label="Desde" type="date" className={inputBase} value={desde} onChange={(x) => x.target.value && setDesde(x.target.value)} /><input aria-label="Hasta" type="date" className={inputBase} value={hasta} onChange={(x) => x.target.value && setHasta(x.target.value)} /></div>}>
      {err && <Aviso tipo="error">{err}</Aviso>}
      {e && e.asesores.length === 0 ? <p className="py-4 text-center text-sm text-stone-500">Sin demos en estas fechas</p> : e && <div className="space-y-5">
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-right text-stone-500"><th className="py-2 text-left font-medium">Asesor</th>{["Demos", "Ventas", "Cierre", "Teléfonos", "Sin escribirles", "Seguidas"].map((t) => <th key={t} className="px-2 font-medium">{t}</th>)}<th className="pl-3 text-left font-medium">Motivo más común</th></tr></thead>
          <tbody>{e.asesores.map((r) => <tr key={r.nombre} className="border-t border-crema text-right tabular-nums"><td className="whitespace-nowrap py-2 text-left font-medium">{r.nombre}</td><td className="px-2">{r.demos}</td><td className="px-2">{r.ventas}</td><td className="px-2">{pct(r.ventas, r.demos)}</td><td className="px-2">{r.telefonos}</td><td className="px-2">{r.vencidos}</td><td className={`px-2 ${r.seguidas ? "font-semibold text-[#7a2e22]" : ""}`}>{r.seguidas}</td><td className="whitespace-nowrap pl-3 text-left">{r.motivo || "—"}</td></tr>)}</tbody></table>
          <p className="mt-2 text-xs text-stone-500">Seguidas: demos registradas a menos de un minuto de la anterior. Pueden ser capturas hechas al final y no en el momento.</p></div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div><h3 className="mb-2 font-semibold">Por qué no compran</h3><ul className="space-y-2 text-sm">{e.motivos.map((m) => <li key={m.motivo}><div className="flex justify-between"><span>{m.motivo}</span><span>{m.n}</span></div><div className="mt-1 h-1.5 rounded-full bg-oro" style={{ width: `${(m.n / max) * 100}%` }} /></li>)}</ul></div>
          <div><h3 className="mb-2 font-semibold">Por sucursal</h3><ul className="divide-y divide-crema text-sm">{e.sucursales.map((s) => <li key={s.nombre} className="flex justify-between py-1.5"><span>{s.nombre}</span><span>{s.demos} demos, {pct(s.ventas, s.demos)} cierre</span></li>)}</ul></div></div></div>}
    </Tarjeta>
  );
}
