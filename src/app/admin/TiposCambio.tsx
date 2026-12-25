"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorTexto } from "@/lib/fmt";
import { fmtTc } from "@/lib/divisas";
import { Btn, Tarjeta, Aviso, inputBase } from "@/components/ui";

type Fila = { moneda: string; nombre: string; simbolo: string; casa: number | null; referencia: number | null; referencia_fecha: string | null;
  auto: boolean; margen: number; activa: boolean; actualizado: string | null };

export default function TiposCambio() {
  const [filas, setFilas] = useState<Fila[]>([]);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [actualizando, setActualizando] = useState(false);
  const cargar = useCallback(async () => {
    const { data } = await supabase.from("tipos_cambio").select("*").order("activa", { ascending: false }).order("moneda");
    setFilas((data as Fila[]) || []);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const actualizar = async () => {
    setActualizando(true); setMsg(null);
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch("/api/cron/tipo-cambio", { headers: { Authorization: `Bearer ${s.session?.access_token}` } });
    const j = await r.json().catch(() => ({}));
    setActualizando(false);
    if (!r.ok) return setMsg({ t: "error", m: j.error || "No se pudo actualizar" });
    setMsg({ t: "ok", m: `Tipo de cambio de referencia actualizado (${j.fecha}).` }); cargar();
  };

  return (
    <Tarjeta titulo="Tipo de cambio" accion={<Btn tipo="secundario" disabled={actualizando} onClick={actualizar}>{actualizando ? "Consultando…" : "Actualizar referencia"}</Btn>}>
      <p className="mb-3 text-sm text-stone-600">
        En Caja y Apartados se puede cobrar en efectivo con las monedas activas. Se usa el <b>tipo de cambio de la casa</b>; el de referencia
        (Banco Central Europeo) se actualiza solo cada mañana. Con “Automático”, el de la casa queda en referencia menos el margen.
        Las divisas se cuentan aparte al cerrar el día.
      </p>
      {msg && <div className="mb-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
      <div className="space-y-3">{filas.map((f) => <FilaTc key={f.moneda} f={f} onOk={(m) => { setMsg({ t: "ok", m }); cargar(); }} onError={(m) => setMsg({ t: "error", m })} />)}</div>
    </Tarjeta>
  );
}

function FilaTc({ f, onOk, onError }: { f: Fila; onOk: (m: string) => void; onError: (m: string) => void }) {
  const [casa, setCasa] = useState(f.casa != null ? String(Number(f.casa)) : "");
  const [auto, setAuto] = useState(f.auto); const [margen, setMargen] = useState(String(Number(f.margen || 0))); const [activa, setActiva] = useState(f.activa);
  useEffect(() => { setCasa(f.casa != null ? String(Number(f.casa)) : ""); setAuto(f.auto); setMargen(String(Number(f.margen || 0))); setActiva(f.activa); }, [f]);
  const ref = f.referencia != null ? Number(f.referencia) : null;
  const vistaCasa = auto && ref != null ? Math.round((ref - (Number(margen) || 0)) * 100) / 100 : Number(casa) || null;
  const guardar = async () => {
    if (!auto && activa && !(Number(casa) > 0)) return onError(`Pon el tipo de cambio de la casa para ${f.nombre}`);
    if (auto && ref == null) return onError("Primero actualiza la referencia");
    const { error } = await supabase.rpc("fijar_tipo_cambio", { p_moneda: f.moneda, p_casa: auto ? null : Number(casa) || null, p_auto: auto, p_margen: Number(margen) || 0, p_activa: activa });
    if (error) return onError(errorTexto(error));
    onOk(`${f.nombre}: guardado`);
  };
  return (
    <div className={`rounded-xl border p-3 ${activa ? "border-linea bg-white" : "border-dashed border-stone-300 bg-stone-50"}`}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-40"><div className="font-serif text-xl font-semibold">{f.simbolo} {f.moneda}</div><div className="text-xs text-stone-500">{f.nombre}</div></div>
        <div className="text-sm"><div className="text-xs uppercase tracking-wider text-stone-500">Referencia</div>
          <b>{ref != null ? fmtTc(ref) : "—"}</b>{f.referencia_fecha && <span className="ml-1 text-xs text-stone-500">({f.referencia_fecha})</span>}</div>
        <label className="text-sm"><div className="text-xs uppercase tracking-wider text-stone-500">De la casa</div>
          {auto ? <b className="inline-block py-2">{vistaCasa != null ? fmtTc(vistaCasa) : "—"}</b>
            : <input className={inputBase + " w-28"} inputMode="decimal" value={casa} placeholder="17.50" onChange={(e) => setCasa(e.target.value)} />}</label>
        <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Automático</label>
        {auto && <label className="text-sm"><div className="text-xs uppercase tracking-wider text-stone-500">Margen (pesos)</div>
          <input className={inputBase + " w-24"} inputMode="decimal" value={margen} onChange={(e) => setMargen(e.target.value)} /></label>}
        <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} /> Se cobra</label>
        <Btn tipo="secundario" onClick={guardar}>Guardar</Btn>
      </div>
      {ref != null && vistaCasa != null && <p className="mt-1 text-xs text-stone-500">Por cada {f.simbolo}100 se reciben {fmtTc(vistaCasa * 100)} ({vistaCasa < ref ? `${fmtTc((ref - vistaCasa) * 100)} menos que la referencia` : "igual o más que la referencia"}).</p>}
    </div>
  );
}
