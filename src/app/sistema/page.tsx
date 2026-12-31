"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion, type Funciones } from "@/lib/sesion";
import { Aviso, Btn, Tarjeta } from "@/components/ui";
import { errorTexto, fecha } from "@/lib/fmt";
import Duraciones from "./Duraciones";

type F = keyof Funciones;
const ETAPAS: { titulo: string; cuando: string; fs: [F, string, string][] }[] = [
  { titulo: "Etapa 1 · Que nunca falle", cuando: "Sugerido: segunda quincena de enero", fs: [
    ["sin_internet", "Vender sin internet", "Si se cae la red, la Caja sigue cobrando y sube las ventas sola al regresar."],
    ["cambios", "Cambios y devoluciones", "En Recibos aparece «Cambio o devolución de producto». Cobra solo la diferencia."]] },
  { titulo: "Etapa 2 · Control del dinero", cuando: "Sugerido: enero, solo lo ves tú", fs: [
    ["resumen", "Resumen de ayer", "Te llega cada mañana con lo más urgente por atender."],
    ["conciliacion", "Conciliación diaria", "Compara la caja contra lo que depositaron las terminales y los sobres."],
    ["alertas", "Por revisar", "Cancelaciones, descuentos, faltantes y mermas fuera de lo normal."]] },
  { titulo: "Etapa 3 · Vender más", cuando: "Sugerido: febrero", fs: [
    ["sugerencias", "Sugerencias en Caja", "Qué producto combina y qué compró antes la clienta."],
    ["rescate", "Rescate de demos", "Lista para call center de quien hizo demo y no compró."],
    ["recompra", "Recompra", "Lista para call center de quien está por acabarse su producto."]] },
];
type E = { id: number; mensaje: string; pantalla: string | null; detalle: string | null; veces: number; ultima: string; quien: string | null; sucursal: string | null };
type R = { id: number; inicio: string; estatus: string; archivo: string | null; bytes: number | null; tablas: number | null; renglones: number | null; error: string | null };
type S = { funciones: Funciones; politica_cambios: { dias: number; reembolso: boolean } | null; errores: E[]; respaldos: R[]; base_mb: number };

export default function Sistema() {
  const { cambiarFunciones } = useSesion();
  const [s, setS] = useState<S | null>(null);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [dias, setDias] = useState(""); const [reemb, setReemb] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const cargar = useCallback(async () => {
    const { data, error } = await supabase.rpc("estado_sistema");
    if (error) return setMsg({ t: "error", m: error.code === "PGRST202" ? "Falta instalar la actualización de la base de datos (migraciones 70 a 74)." : errorTexto(error) });
    const x = data as S; setS(x); setDias(String(x.politica_cambios?.dias ?? 1)); setReemb(!!x.politica_cambios?.reembolso);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const prender = async (f: F, v: boolean) => {
    const { data, error } = await supabase.rpc("prender_funcion", { p_funcion: f, p_activa: v });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setS((x) => x && { ...x, funciones: data as Funciones }); cambiarFunciones(data as Funciones);
    setMsg({ t: "ok", m: v ? "Prendida. Cada computadora la verá al volver a abrir la app." : "Apagada." });
  };
  const respaldo = async (id?: number) => {
    setOcupado(true); setMsg(null);
    const { data } = await supabase.auth.getSession();
    const r = await fetch("/api/respaldo", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify({ id }) }).then((x) => x.json()).catch(() => ({ error: "No se pudo. Intenta de nuevo." }));
    setOcupado(false);
    if (r.url) window.location.href = r.url; else setMsg(r.error ? { t: "error", m: r.error } : { t: "ok", m: "Respaldo hecho y comprobado." });
    cargar();
  };
  const ult = s?.respaldos.find((r) => r.estatus === "comprobado"), viejo = !ult || Date.now() - new Date(ult.inicio).getTime() > 30 * 3600e3;
  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">Sistema</h1>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      {s && <>
        <div className="grid gap-4 lg:grid-cols-3">{ETAPAS.map((e) => (
          <Tarjeta key={e.titulo} titulo={e.titulo}><p className="mb-3 text-xs text-stone-500">{e.cuando}</p>
            <div className="space-y-3">{e.fs.map(([f, t, d]) => { const on = !!s.funciones[f]; return (
              <div key={f} className="flex items-start gap-3">
                <button role="switch" aria-checked={on} aria-label={t} onClick={() => prender(f, !on)} className={`mt-0.5 h-6 w-11 shrink-0 rounded-full p-0.5 transition ${on ? "bg-oro" : "bg-stone-300"}`}><span className={`block h-5 w-5 rounded-full bg-white transition ${on ? "translate-x-5" : ""}`} /></button>
                <div><b className="text-sm">{t}</b><p className="text-xs text-stone-600">{d}</p></div></div>); })}</div></Tarjeta>))}</div>
        <Tarjeta titulo="Regla de cambios">
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label>Días para hacer un cambio <input className="ml-1 w-16 rounded border px-2 py-1 text-center" inputMode="numeric" value={dias} onChange={(e) => setDias(e.target.value.replace(/\D/g, ""))} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={reemb} onChange={(e) => setReemb(e.target.checked)} /> Los gerentes pueden regresar dinero</label>
            <Btn tipo="secundario" onClick={async () => { const { error } = await supabase.rpc("fijar_politica_cambios", { p_dias: Number(dias), p_reembolso: reemb }); setMsg(error ? { t: "error", m: errorTexto(error) } : { t: "ok", m: "Regla guardada." }); }}>Guardar</Btn></div>
          <p className="mt-2 text-xs text-stone-500">Tu recibo impreso dice 24 horas, solo defectos de fábrica y sin devolución de dinero. Si cambias la regla aquí, hay que cambiar también ese texto. Administración siempre puede autorizar una excepción.</p>
        </Tarjeta>
        <Tarjeta titulo="Respaldos" accion={<Btn tipo="secundario" disabled={ocupado} onClick={() => respaldo()}>{ocupado ? "Trabajando…" : "Hacer uno ahora"}</Btn>}>
          <p className={`mb-3 text-sm ${viejo ? "text-[#7a2e22]" : "text-stone-600"}`}>{ult ? `Último comprobado: ${fecha(ult.inicio)}.` : "Todavía no hay ningún respaldo comprobado."} La base mide {s.base_mb} MB. Descarga uno cada semana y guárdalo fuera de aquí: trae datos de clientas, trátalo como confidencial. No incluye contraseñas ni fotos.</p>
          <div className="divide-y text-sm">{s.respaldos.map((r) => <div key={r.id} className="flex flex-wrap justify-between gap-2 py-1.5"><span>{fecha(r.inicio)} · {r.estatus === "comprobado" ? <span className="text-emerald-700">Comprobado</span> : r.estatus === "fallo" ? <span className="text-[#7a2e22]">Falló: {r.error}</span> : "Sin terminar"}</span>
            {r.renglones != null && <span className="text-stone-500">{r.renglones.toLocaleString("es-MX")} registros · {((r.bytes || 0) / 1048576).toFixed(1)} MB {r.archivo && <button className="ml-2 text-oro-oscuro underline" disabled={ocupado} onClick={() => respaldo(r.id)}>Descargar</button>}</span>}</div>)}</div>
        </Tarjeta>
        <Tarjeta titulo={`Errores sin resolver (${s.errores.length})`}>
          {s.errores.length === 0 && <p className="py-3 text-center text-sm text-stone-500">Ninguno en los últimos 14 días.</p>}
          <div className="divide-y text-sm">{s.errores.map((e) => <details key={e.id} className="py-2"><summary className="cursor-pointer"><b>{e.mensaje}</b> <span className="text-stone-500">· {e.pantalla} · {e.veces} {e.veces === 1 ? "vez" : "veces"} · {e.sucursal || "sin sucursal"} · {fecha(e.ultima)}</span></summary>
            <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-crema p-2 text-xs">{e.quien}{"\n"}{e.detalle}</pre>
            <button className="mt-1 text-xs underline" onClick={async () => { await supabase.rpc("resolver_error", { p_id: e.id }); cargar(); }}>Marcar como resuelto</button></details>)}</div>
        </Tarjeta>
        <Duraciones />
      </>}
    </div>
  );
}
