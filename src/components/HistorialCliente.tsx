"use client";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";

type Item = { n: string; q: number; p: number };
type Hist = { venta_id: number; codigo: string; fecha: string; sucursal: string; tipo: string; estatus: string; total: number; pagado: number;
  productos: string | null; mia: boolean; asesores: string | null; comentarios: string | null; items?: Item[] };

const ESTATUS: Record<string, { txt: string; cls: string }> = {
  venta_liquidada: { txt: "Venta", cls: "bg-oro/20 text-oro-oscuro" },
  apartado_liquidada: { txt: "Apartado liquidado", cls: "bg-emerald-50 text-emerald-800" },
  apartado_abierta: { txt: "Apartado abierto", cls: "bg-amber-50 text-amber-800" },
  apartado_cancelada: { txt: "Apartado no liquidado", cls: "bg-stone-100 text-stone-500" },
  cancelada: { txt: "Cancelada", cls: "bg-[#7a2e22]/10 text-[#7a2e22]" },
  devuelta: { txt: "Devuelta", cls: "bg-[#7a2e22]/10 text-[#7a2e22]" },
};
const etiqueta = (v: Hist) => ESTATUS[`${v.tipo}_${v.estatus}`] || ESTATUS[v.estatus] || { txt: v.tipo, cls: "bg-stone-100" };
const limpiaNombre = (n: string) => n.replace(/^[A-Z]{1,4}\s?-\s?/, "");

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
  const validas = h.filter((v) => v.estatus !== "cancelada" && v.estatus !== "devuelta");
  const total = validas.reduce((s, v) => s + Number(v.total), 0);
  const pendiente = h.filter((v) => v.tipo === "apartado" && v.estatus === "abierta").reduce((s, v) => s + Number(v.total) - Number(v.pagado), 0);

  return (
    <div className="mx-3 mb-4 rounded-2xl border border-linea bg-marfil p-4">
      <div className="mb-3 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl bg-white py-2"><div className="font-serif text-2xl font-semibold">{validas.length}</div><div className="text-[11px] uppercase tracking-wider text-stone-500">Compras</div></div>
        <div className="rounded-xl bg-white py-2"><div className="font-serif text-2xl font-semibold">{$(total)}</div><div className="text-[11px] uppercase tracking-wider text-stone-500">Total comprado</div></div>
        <div className="rounded-xl bg-white py-2"><div className={`font-serif text-2xl font-semibold ${pendiente > 0 ? "text-[#7a2e22]" : ""}`}>{pendiente > 0 ? $(pendiente) : "—"}</div><div className="text-[11px] uppercase tracking-wider text-stone-500">Saldo pendiente</div></div>
      </div>

      <ol className="relative space-y-3 border-l border-oro/40 pl-5">
        {h.map((v) => {
          const e = etiqueta(v);
          const items = v.items?.length ? v.items : null;
          const debe = Number(v.total) - Number(v.pagado);
          return (
            <li key={v.venta_id} className="relative">
              <span className="absolute -left-[26px] top-4 h-3 w-3 rounded-full border-2 border-marfil bg-oro" />
              <div className={`rounded-xl bg-white p-3 shadow-sm ${v.estatus === "cancelada" ? "opacity-70" : ""}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-serif text-xl leading-tight">{new Date(v.fecha).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })}</div>
                    <div className="text-xs text-stone-500">{v.sucursal} · <span className="font-mono">{v.codigo}</span></div>
                  </div>
                  <div className="text-right">
                    <div className="font-serif text-2xl font-semibold">{$(v.total)}</div>
                    <div className="flex flex-wrap justify-end gap-1">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${e.cls}`}>{e.txt}</span>
                      {v.mia && <span className="rounded-full bg-carbon px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-oro-claro">Tuya</span>}
                    </div>
                  </div>
                </div>

                {items ? (
                  <ul className="mt-2 divide-y divide-crema rounded-lg border border-crema text-sm">
                    {items.map((it, k) => (
                      <li key={k} className="flex items-center justify-between gap-3 px-3 py-1.5">
                        <span><span className="mr-2 inline-block min-w-6 rounded bg-crema px-1.5 text-center text-xs font-semibold">{it.q}</span>{limpiaNombre(it.n)}</span>
                        <span className={Number(it.p) === 0 ? "text-xs uppercase text-oro-oscuro" : "text-stone-600"}>{Number(it.p) === 0 ? "Regalo" : $(it.p)}</span>
                      </li>
                    ))}
                  </ul>
                ) : v.productos ? <div className="mt-2 text-sm text-stone-600">{v.productos}</div> : null}

                {(v.asesores || v.comentarios || (v.tipo === "apartado" && debe > 0.009)) && (
                  <div className="mt-2 flex flex-wrap items-start gap-2 text-xs">
                    {v.asesores && <span className="rounded-full border border-linea px-2 py-0.5 text-stone-600">Asesor(es): {v.asesores}</span>}
                    {v.tipo === "apartado" && debe > 0.009 && <span className="rounded-full bg-[#7a2e22]/10 px-2 py-0.5 text-[#7a2e22]">Pagado {$(v.pagado)} · debe {$(debe)}</span>}
                    {v.comentarios && <p className="w-full rounded-lg bg-crema/60 px-3 py-2 italic text-stone-600">{v.comentarios}</p>}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {h.length === 0 && <p className="py-4 text-center text-sm text-stone-500">Sin compras registradas</p>}
    </div>
  );
}
