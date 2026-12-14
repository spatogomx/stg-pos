"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorTexto } from "@/lib/fmt";
import { Btn, Aviso } from "./ui";

type Asesor = { id: string; nombre: string };

// Reparte una venta entre asesores después de cobrarla (para no capturarlo frente al cliente)
export default function AsignarAsesores({ ventaId, onListo, compacto = false }: { ventaId: number; onListo?: () => void; compacto?: boolean }) {
  const [asesores, setAsesores] = useState<Asesor[]>([]);
  const [reparto, setReparto] = useState<{ id: string; pct: string }[]>([]);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    (async () => {
      const [{ data: us }, { data: va }] = await Promise.all([
        supabase.from("usuarios").select("id,nombre").eq("activo", true).order("nombre"),
        supabase.from("venta_asesores").select("usuario_id,porcentaje").eq("venta_id", ventaId),
      ]);
      setAsesores((us as Asesor[]) || []);
      setReparto((va || []).map((a) => ({ id: a.usuario_id, pct: String(Number(a.porcentaje)) })));
    })();
  }, [ventaId]);

  const repartirIgual = (ids: string[]) => {
    if (!ids.length) return setReparto([]);
    const base = Math.floor(10000 / ids.length) / 100;
    const resto = Math.round((100 - base * ids.length) * 100) / 100;
    setReparto(ids.map((id, i) => ({ id, pct: String(i === 0 ? base + resto : base) })));
  };
  const suma = reparto.reduce((s, r) => s + (Number(r.pct) || 0), 0);

  const guardar = async () => {
    setMsg(null); setGuardando(true);
    const { error } = await supabase.rpc("asignar_asesores", { p_venta: ventaId, p_asesores: reparto.map((r) => ({ usuario_id: r.id, porcentaje: Number(r.pct) })) });
    setGuardando(false);
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: "Asesores guardados" }); onListo?.();
  };

  return (
    <div className={compacto ? "space-y-2" : "space-y-2 rounded-xl border border-linea bg-marfil p-3"}>
      <select className="w-full rounded-lg border border-linea bg-white px-2 py-2 text-sm" value="" onChange={(e) => e.target.value && repartirIgual([...reparto.map((r) => r.id), e.target.value])}>
        <option value="">+ Agregar asesor</option>
        {asesores.filter((a) => !reparto.some((r) => r.id === a.id)).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
      </select>
      {reparto.map((r, i) => (
        <div key={r.id} className="flex items-center gap-2 text-sm">
          <span className="flex-1">{asesores.find((a) => a.id === r.id)?.nombre}</span>
          <input className="w-20 rounded border px-2 py-1 text-right" inputMode="decimal" value={r.pct}
            onChange={(e) => setReparto(reparto.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} /> %
          <button className="text-red-600" onClick={() => repartirIgual(reparto.filter((_, j) => j !== i).map((x) => x.id))}>✕</button>
        </div>
      ))}
      {reparto.length > 0 && Math.round(suma * 100) !== 10000 && <p className="text-sm text-red-700">El reparto suma {suma}%; debe sumar 100%.</p>}
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      <Btn className="w-full" onClick={guardar} disabled={guardando || reparto.length === 0 || Math.round(suma * 100) !== 10000}>{guardando ? "Guardando…" : "Guardar asesores"}</Btn>
    </div>
  );
}
