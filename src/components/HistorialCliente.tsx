"use client";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";

type Hist = { venta_id: number; codigo: string; fecha: string; sucursal: string; tipo: string; estatus: string; total: number; pagado: number;
  productos: string | null; mia: boolean; asesores: string | null; comentarios: string | null };

export default function HistorialCliente({ sb, clienteId }: { sb?: SupabaseClient; clienteId: number }) {
  const cli = sb || supabase;
  const [h, setH] = useState<Hist[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { (async () => {
    const { data, error } = await cli.rpc("historial_cliente", { p_cliente: clienteId });
    if (error) setErr(error.message); else setH((data as Hist[]) || []);
  })(); }, [cli, clienteId]);
  if (err) return <p className="px-3 pb-3 text-sm text-[#7a2e22]">{err}</p>;
  if (!h) return <p className="px-3 pb-3 text-sm text-stone-500">Cargando historial…</p>;
  const total = h.filter((v) => v.estatus !== "cancelada" && v.estatus !== "devuelta").reduce((s, v) => s + Number(v.total), 0);
  return (
    <div className="mx-3 mb-3 rounded-xl border border-linea bg-marfil p-3">
      <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs uppercase tracking-wider text-stone-500">
        <span>Historial de compras · {h.length} {h.length === 1 ? "compra" : "compras"}</span><span>Total comprado: <b className="text-carbon">{$(total)}</b></span>
      </div>
      <ul className="space-y-2 text-sm">{h.map((v) => (
        <li key={v.venta_id} className="rounded-lg bg-white px-3 py-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span><b>{new Date(v.fecha).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" })}</b> · {v.sucursal} · <span className="font-mono text-xs">{v.codigo}</span>
              {v.tipo === "apartado" && <span className="ml-2 rounded bg-crema px-1.5 py-0.5 text-[10px] uppercase">Apartado {v.estatus === "abierta" ? "abierto" : v.estatus}</span>}
              {(v.estatus === "cancelada" || v.estatus === "devuelta") && <span className="ml-2 rounded bg-[#7a2e22]/10 px-1.5 py-0.5 text-[10px] uppercase text-[#7a2e22]">{v.estatus}</span>}
              {v.mia && <span className="ml-2 rounded bg-oro/20 px-1.5 py-0.5 text-[10px] uppercase text-oro-oscuro">Tuya</span>}</span>
            <b>{$(v.total)}</b>
          </div>
          <div className="mt-0.5 text-xs text-stone-600">{v.productos || "—"}</div>
          {v.asesores && <div className="text-xs text-stone-500">Asesor(es): {v.asesores}</div>}
          {v.comentarios && <div className="text-xs italic text-stone-500">“{v.comentarios}”</div>}
          {Number(v.total) - Number(v.pagado) > 0.009 && <div className="text-xs text-[#7a2e22]">Pendiente {$(Number(v.total) - Number(v.pagado))}</div>}
        </li>
      ))}</ul>
    </div>
  );
}
