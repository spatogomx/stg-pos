"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { diaLargo, errorTexto, hoyMX } from "@/lib/fmt";
import { Btn, Tarjeta } from "@/components/ui";

export type CortesiaPend = { id: number; cliente_id: number; cliente: string; telefono: string | null; codigo: string; cantidad: number; faltan: number; doble: boolean; fecha_tentativa: string | null; asesores: string | null };

// Faciales de cortesía que se dieron en la caja y todavía no tienen hora
export default function Cortesias({ ubicId, ver, elegida, onAgendar, onError }: { ubicId: number; ver: number; elegida: number | null; onAgendar: (c: CortesiaPend) => void; onError: (m: string) => void }) {
  const [lista, setLista] = useState<CortesiaPend[]>([]);
  const [n, setN] = useState(0);
  useEffect(() => { supabase.rpc("cortesias_por_agendar", { p_ubic: ubicId }).then(({ data }) => setLista((data as CortesiaPend[]) || [])); }, [ubicId, ver, n]);
  if (!lista.length) return null;
  const quitar = async (c: CortesiaPend) => {
    if (!window.confirm(`¿Quitar de la lista la cortesía de ${c.cliente}? Hazlo solo si ya se dio o si el cliente no la quiso.`)) return;
    const { error } = await supabase.rpc("cerrar_cortesia", { p_id: c.id });
    if (error) onError(errorTexto(error)); else setN(n + 1);
  };
  return (
    <Tarjeta titulo={`Cortesías por agendar (${lista.length})`}>
      <ul className="max-h-96 divide-y divide-crema overflow-auto">{lista.map((c) => (
        <li key={c.id} className={`py-2 text-sm ${elegida === c.id ? "rounded-lg bg-crema px-2" : ""}`}>
          <div className="flex items-start justify-between gap-2">
            <span><b>{c.cliente}</b>{c.telefono && <span className="text-stone-500"> · {c.telefono}</span>}
              <span className="block text-xs text-stone-500">{c.faltan === c.cantidad ? c.faltan : `Faltan ${c.faltan} de ${c.cantidad}`} {c.cantidad === 1 ? "facial" : "faciales"}{c.doble ? " · doble" : ""} · venta {c.codigo}{c.asesores ? ` · ${c.asesores}` : ""}</span>
              <span className={`block text-xs ${c.fecha_tentativa && c.fecha_tentativa < hoyMX() ? "font-medium text-[#7a2e22]" : "text-oro-oscuro"}`}>{c.fecha_tentativa ? `Tentativa: ${diaLargo(c.fecha_tentativa)}` : "Sin fecha"}</span></span>
            <span className="flex shrink-0 flex-col items-end gap-1"><Btn onClick={() => onAgendar(c)}>Agendar</Btn><button className="text-xs text-stone-400 underline" onClick={() => quitar(c)}>Quitar</button></span>
          </div>
        </li>))}</ul>
    </Tarjeta>
  );
}
