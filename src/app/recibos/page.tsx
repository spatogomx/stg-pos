"use client";
import { useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $, fecha, hoyMX } from "@/lib/fmt";
import { Tarjeta, Aviso, inputBase } from "@/components/ui";
import DetalleVenta, { VentaRow } from "@/components/DetalleVenta";

export default function Recibos() {
  const { ubicacion } = useSesion();
  const [dia, setDia] = useState(hoyMX());
  const [lista, setLista] = useState<VentaRow[]>([]);
  const [sel, setSel] = useState<VentaRow | null>(null);
  useEffect(() => {
    if (!ubicacion) return;
    (async () => {
      const ini = new Date(`${dia}T00:00:00-06:00`).toISOString();
      const fin = new Date(`${dia}T23:59:59-06:00`).toISOString();
      const { data } = await supabase.from("ventas").select("id,codigo,fecha,tipo,estatus,total,pagado,cliente_nombre,comentarios,ubicaciones(nombre)")
        .eq("ubicacion_id", ubicacion.id).gte("fecha", ini).lte("fecha", fin).order("fecha", { ascending: false });
      setLista((data as unknown as VentaRow[]) || []); setSel(null);
    })();
  }, [ubicacion, dia]);
  if (!ubicacion) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Tarjeta titulo={`Recibos · ${ubicacion.nombre}`} accion={<input type="date" className={inputBase + " w-44"} value={dia} onChange={(e) => setDia(e.target.value)} />}>
        <ul className="divide-y">
          {lista.map((v) => (
            <li key={v.id}><button onClick={() => setSel(v)} className={`w-full px-2 py-2 text-left hover:bg-stone-50 ${sel?.id === v.id ? "bg-crema" : ""}`}>
              <div className="flex justify-between"><span className="font-mono text-sm">{v.codigo}</span><b>{$(v.total)}</b></div>
              <div className="text-xs text-stone-500">{fecha(v.fecha)} · {v.tipo === "apartado" ? `Apartado (${v.estatus})` : "Venta"} · {v.cliente_nombre || "Sin cliente"}</div>
            </button></li>
          ))}
          {lista.length === 0 && <li className="py-4 text-center text-stone-500">Sin ventas este día</li>}
        </ul>
      </Tarjeta>
      {sel && <Tarjeta titulo="Detalle"><DetalleVenta venta={sel} /></Tarjeta>}
    </div>
  );
}
