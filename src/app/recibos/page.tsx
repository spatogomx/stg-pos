"use client";
import { useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $, fecha, hoyMX } from "@/lib/fmt";
import { Tarjeta, Aviso, inputBase } from "@/components/ui";
import DetalleVenta, { VentaRow } from "@/components/DetalleVenta";

export default function Recibos() {
  const { ubicacion, usuario } = useSesion();
  const esAsesor = usuario?.rol === "asesor";
  const [dia, setDia] = useState(hoyMX());
  const [lista, setLista] = useState<VentaRow[]>([]);
  const [sel, setSel] = useState<VentaRow | null>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!ubicacion) return;
    (async () => {
      const ini = new Date(`${dia}T00:00:00-06:00`).toISOString();
      const fin = new Date(`${dia}T23:59:59-06:00`).toISOString();
      const { data } = await supabase.from("ventas").select("id,codigo,fecha,tipo,estatus,total,pagado,cliente_nombre,comentarios,ubicaciones(nombre),venta_asesores(usuario_id)")
        .eq("ubicacion_id", ubicacion.id).gte("fecha", ini).lte("fecha", fin).order("fecha", { ascending: false });
      setLista((data as unknown as VentaRow[]) || []);
    })();
  }, [ubicacion, dia, rev]);
  const sinAsesor = lista.filter((v) => !(v as VentaRow & { venta_asesores?: unknown[] }).venta_asesores?.length);
  if (!ubicacion) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Tarjeta titulo={`Recibos · ${ubicacion.nombre}`} accion={esAsesor ? <span className="text-sm text-stone-500">Hoy</span> : <input type="date" className={inputBase + " w-44"} value={dia} onChange={(e) => setDia(e.target.value)} />}>
        {sinAsesor.length > 0 && <div className="mb-3"><Aviso tipo="error">{sinAsesor.length === 1 ? "1 venta no tiene asesor" : `${sinAsesor.length} ventas no tienen asesor`}. Ábrela y asígnalo para que cuente en comisiones.</Aviso></div>}
        <ul className="divide-y">
          {lista.map((v) => (
            <li key={v.id}><button onClick={() => setSel(v)} className={`w-full px-2 py-2 text-left hover:bg-stone-50 ${sel?.id === v.id ? "bg-crema" : ""}`}>
              <div className="flex justify-between"><span className="font-mono text-sm">{v.codigo}{sinAsesor.includes(v) && <span className="ml-2 rounded bg-[#7a2e22]/10 px-1.5 py-0.5 font-sans text-[10px] uppercase text-[#7a2e22]">Sin asesor</span>}</span><b>{$(v.total)}</b></div>
              <div className="text-xs text-stone-500">{fecha(v.fecha)} · {v.tipo === "apartado" ? `Apartado (${v.estatus})` : "Venta"} · {v.cliente_nombre || "Sin cliente"}</div>
            </button></li>
          ))}
          {lista.length === 0 && <li className="py-4 text-center text-stone-500">Sin ventas este día</li>}
        </ul>
      </Tarjeta>
      {sel && <Tarjeta titulo="Detalle"><DetalleVenta key={sel.id} venta={sel} editarAsesores onCambio={() => setRev((r) => r + 1)} /></Tarjeta>}
    </div>
  );
}
