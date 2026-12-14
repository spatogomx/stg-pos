"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fecha, errorTexto } from "@/lib/fmt";
import { Tarjeta, Aviso } from "./ui";

type D = { id: number; momento: string; sistema: number; contado: number; diferencia: number; comentario: string | null; creado: string;
  productos: { nombre: string }; usuarios: { nombre: string } | null };

// Diferencias de conteo que Tom, Yuval o Gustavo deben revisar: ajustar el inventario o descartar
export default function DiferenciasConteo({ ubicacionId, onCambio }: { ubicacionId: number; onCambio: () => void }) {
  const [ds, setDs] = useState<D[]>([]);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const cargar = useCallback(async () => {
    const { data } = await supabase.from("conteos_inventario").select("id,momento,sistema,contado,diferencia,comentario,creado,productos(nombre),usuarios!conteos_inventario_usuario_id_fkey(nombre)")
      .eq("ubicacion_id", ubicacionId).eq("estatus", "pendiente").order("creado", { ascending: false });
    // Solo la más reciente por producto
    const vistos = new Set<string>();
    setDs(((data as unknown as D[]) || []).filter((d) => { const k = d.productos.nombre; if (vistos.has(k)) return false; vistos.add(k); return true; }));
  }, [ubicacionId]);
  useEffect(() => { cargar(); }, [cargar]);

  const resolver = async (d: D, ajustar: boolean) => {
    setMsg(null);
    const { error } = await supabase.rpc("resolver_conteo", { p_id: d.id, p_ajustar: ajustar });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: ajustar ? `Inventario de ${d.productos.nombre} ajustado ${d.diferencia > 0 ? "+" : ""}${d.diferencia}` : "Diferencia descartada" });
    cargar(); onCambio();
  };
  if (ds.length === 0 && !msg) return null;
  return (
    <Tarjeta titulo={`Diferencias de conteo por revisar (${ds.length})`}>
      {msg && <div className="mb-2"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
      <table className="w-full text-sm">
        <thead><tr className="text-left text-stone-500"><th>Producto</th><th>Conteo</th><th className="text-right">Sistema</th><th className="text-right">Contado</th><th className="text-right">Dif.</th><th>Explicación</th><th /></tr></thead>
        <tbody>{ds.map((d) => (
          <tr key={d.id} className="border-t border-crema align-top">
            <td className="py-1.5">{d.productos.nombre}</td>
            <td className="text-xs text-stone-500">{d.momento} · {fecha(d.creado)}<br />{d.usuarios?.nombre}</td>
            <td className="text-right">{d.sistema}</td><td className="text-right">{d.contado}</td>
            <td className={`text-right font-semibold ${d.diferencia < 0 ? "text-[#7a2e22]" : "text-amber-700"}`}>{d.diferencia > 0 ? "+" : ""}{d.diferencia}</td>
            <td className="max-w-[16rem] text-xs">{d.comentario || "—"}</td>
            <td className="whitespace-nowrap text-right">
              <button className="text-xs text-oro-oscuro underline" onClick={() => resolver(d, true)}>Ajustar inventario</button>
              <button className="ml-2 text-xs text-stone-400 underline" onClick={() => resolver(d, false)}>Descartar</button>
            </td>
          </tr>
        ))}</tbody>
      </table>
    </Tarjeta>
  );
}
