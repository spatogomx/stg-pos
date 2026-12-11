"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, hoyMX } from "@/lib/fmt";
import { Tarjeta, Aviso, inputBase } from "@/components/ui";

const lunes = (d: string) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };

export default function Metas() {
  const [semana, setSemana] = useState(lunes(hoyMX()));
  const [us, setUs] = useState<{ id: string; nombre: string; usuario: string }[]>([]);
  const [metas, setMetas] = useState<Record<string, { meta: number; fuente: string }>>({});
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);

  const cargar = useCallback(async () => {
    const [{ data: u }, { data: m }] = await Promise.all([
      supabase.from("usuarios").select("id,nombre,usuario").eq("activo", true).neq("rol", "admin").order("nombre"),
      supabase.from("metas_semanales").select("usuario_id,meta,fuente").eq("semana", semana),
    ]);
    setUs(u || []);
    setMetas(Object.fromEntries((m || []).map((x) => [x.usuario_id, { meta: Number(x.meta), fuente: x.fuente }])));
  }, [semana]);
  useEffect(() => { cargar(); }, [cargar]);

  const guardar = async (id: string, v: string) => {
    setMsg(null);
    const n = Number(v.replace(/[^\d.]/g, ""));
    const r = v.trim() === ""
      ? await supabase.from("metas_semanales").delete().eq("usuario_id", id).eq("semana", semana)
      : await supabase.from("metas_semanales").upsert({ usuario_id: id, semana, meta: n, fuente: "manual", actualizado: new Date().toISOString() });
    if (r.error) return setMsg({ t: "error", m: r.error.message });
    cargar();
  };
  const total = Object.values(metas).reduce((s, m) => s + m.meta, 0);

  return (
    <Tarjeta titulo="Metas semanales por asesor" accion={
      <label className="text-sm">Semana del lunes <input type="date" className={inputBase + " ml-1"} value={semana} onChange={(e) => e.target.value && setSemana(lunes(e.target.value))} /></label>}>
      {msg && <div className="mb-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
      <p className="mb-3 text-sm text-stone-500">Cada asesor ve su meta y cuánto le falta en Mi STG. Más adelante se llenarán solas desde GoNovaFlow. Deja vacío para quitar la meta. Suma de metas: <b>{$(total)}</b></p>
      <div className="grid gap-x-8 sm:grid-cols-2">
        {us.map((u) => (
          <div key={u.id + semana} className="flex items-center justify-between gap-3 border-t border-crema py-1.5 text-sm">
            <span>{u.nombre} <span className="text-xs text-stone-400">{u.usuario}</span></span>
            <span className="flex items-center gap-2">
              {metas[u.id]?.fuente === "novaflow" && <span className="text-[10px] uppercase text-stone-400">NovaFlow</span>}
              <input className={inputBase + " w-32 py-1.5 text-right"} inputMode="decimal" placeholder="—" defaultValue={metas[u.id]?.meta ?? ""}
                key={`${u.id}-${semana}-${metas[u.id]?.meta ?? ""}`}
                onBlur={(e) => { const prev = metas[u.id]?.meta; const v = e.target.value; if ((v.trim() === "" && prev === undefined) || Number(v) === prev) return; guardar(u.id, v); }} />
            </span>
          </div>
        ))}
      </div>
    </Tarjeta>
  );
}
