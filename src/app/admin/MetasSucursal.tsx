"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, hoyMX } from "@/lib/fmt";
import { Tarjeta, Btn } from "@/components/ui";

// Meta mensual por sucursal: la app la reparte por día según lo que normalmente vende cada día de la semana
export default function MetasSucursal() {
  const [mes, setMes] = useState(hoyMX().slice(0, 7));
  const [ubs, setUbs] = useState<{ id: number; nombre: string }[]>([]);
  const [metas, setMetas] = useState<Record<number, string>>({});
  const [alerta, setAlerta] = useState("35");
  const [msg, setMsg] = useState("");
  const cargar = useCallback(async () => {
    const [{ data: u }, { data: m }, { data: c }] = await Promise.all([
      supabase.from("ubicaciones").select("id,nombre").eq("activa", true).neq("tipo", "bodega").order("codigo_ticket", { nullsFirst: false }),
      supabase.from("metas_sucursal").select("ubicacion_id,meta").eq("mes", `${mes}-01`),
      supabase.from("config").select("valor").eq("clave", "alerta_meta_pct").maybeSingle(),
    ]);
    setUbs(u || []); setMetas(Object.fromEntries((m || []).map((x) => [x.ubicacion_id, String(Number(x.meta))])));
    if (c) setAlerta(String(c.valor));
  }, [mes]);
  useEffect(() => { cargar(); }, [cargar]);
  const guardar = async (id: number) => {
    const v = (metas[id] || "").replace(/[^\d.]/g, "");
    const r = v === "" ? await supabase.from("metas_sucursal").delete().eq("ubicacion_id", id).eq("mes", `${mes}-01`)
      : await supabase.from("metas_sucursal").upsert({ ubicacion_id: id, mes: `${mes}-01`, meta: Number(v), actualizado: new Date().toISOString() });
    const nombre = ubs.find((u) => u.id === id)?.nombre;
    setMsg(r.error ? `No se guardó ${nombre}: ${r.error.message}` : `${nombre} guardada`);
  };
  const total = Object.values(metas).reduce((s, v) => s + (Number(v) || 0), 0);
  return (
    <Tarjeta titulo="Metas mensuales por sucursal" accion={<input type="month" className="rounded-lg border border-linea px-2 py-1 text-sm" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />}>
      <p className="mb-3 text-sm text-stone-500">La meta del día se calcula sola: la del mes repartida según cuánto vende normalmente cada día de la semana (por eso un sábado pide más que un martes). Se ve en Inicio de cada caja y en la pantalla “Meta”. Total del mes: <b>{$(total)}</b></p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{ubs.map((u) => (
        <label key={u.id} className="flex items-center gap-2 rounded-xl border border-linea px-3 py-2 text-sm">
          <span className="flex-1">{u.nombre}</span>
          <input className="w-32 rounded border px-2 py-1 text-right" inputMode="decimal" value={metas[u.id] ?? ""} placeholder="$" onChange={(e) => setMetas({ ...metas, [u.id]: e.target.value })} onBlur={() => guardar(u.id)} />
        </label>))}</div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">A las 2 pm avisar si una sucursal lleva menos de
        <input className="w-16 rounded border px-2 py-1 text-right" value={alerta} onChange={(e) => setAlerta(e.target.value.replace(/\D/g, ""))} />% de su meta del día
        <Btn tipo="secundario" onClick={async () => { const { error } = await supabase.from("config").upsert({ clave: "alerta_meta_pct", valor: Number(alerta) }); setMsg(error ? error.message : "Alerta guardada"); }}>Guardar</Btn></div>
      {msg && <p className={`mt-2 text-sm ${msg.startsWith("No se guardó") ? "text-[#7a2e22]" : "text-oro-oscuro"}`}>{msg}</p>}
    </Tarjeta>
  );
}
