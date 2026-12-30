"use client";
import { useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $, fecha, hoyMX } from "@/lib/fmt";
import { Tarjeta, Aviso, inputBase } from "@/components/ui";
import DetalleVenta, { VentaRow } from "@/components/DetalleVenta";

export default function Recibos() {
  const { ubicacion, usuario, ubicaciones } = useSesion();
  const esAsesor = usuario?.rol === "asesor";
  // Tom, Yuval y Joseph (y administración/operaciones) ven los recibos de todas las sucursales sin cambiar de sucursal
  const global = !!usuario && (["admin", "operaciones"].includes(usuario.rol) || !!usuario.vende_sin_turno);
  const [filtro, setFiltro] = useState<string>("todas");
  const [q, setQ] = useState("");
  const [dia, setDia] = useState(hoyMX());
  const [lista, setLista] = useState<VentaRow[]>([]);
  const [sel, setSel] = useState<VentaRow | null>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!ubicacion && !global) return;
    (async () => {
      const ini = new Date(`${dia}T00:00:00-06:00`).toISOString();
      const fin = new Date(`${dia}T23:59:59-06:00`).toISOString();
      let qy = supabase.from("ventas").select("id,codigo,fecha,tipo,estatus,total,pagado,cliente_nombre,comentarios,ubicaciones(nombre),venta_asesores(usuario_id)")
        .gte("fecha", ini).lte("fecha", fin).order("fecha", { ascending: false });
      const ub = global ? (filtro === "todas" ? null : Number(filtro)) : ubicacion!.id;
      if (ub) qy = qy.eq("ubicacion_id", ub);
      const { data } = await qy;
      setLista((data as unknown as VentaRow[]) || []);
    })();
  }, [ubicacion, dia, rev, global, filtro]);
  const qq = q.trim().toLowerCase();
  const vista = qq ? lista.filter((v) => v.codigo.toLowerCase().includes(qq) || (v.cliente_nombre || "").toLowerCase().includes(qq)) : lista;
  const sinAsesor = lista.filter((v) => !(v as VentaRow & { venta_asesores?: unknown[] }).venta_asesores?.length);
  if (!ubicacion && !global) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;
  const nombreSuc = (v: VentaRow) => (v as VentaRow & { ubicaciones?: { nombre: string } | null }).ubicaciones?.nombre;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Tarjeta titulo={global ? "Recibos" : `Recibos · ${ubicacion!.nombre}`} accion={esAsesor ? <span className="text-sm text-stone-500">Hoy</span> : <input type="date" className={inputBase + " w-44"} value={dia} onChange={(e) => setDia(e.target.value)} />}>
        {global && <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <select className={inputBase} value={filtro} onChange={(e) => { setFiltro(e.target.value); setSel(null); }}>
            <option value="todas">Todas las sucursales</option>
            {ubicaciones.filter((u) => u.tipo !== "bodega").map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
          <input className={inputBase} placeholder="Buscar código o cliente" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>}
        {sinAsesor.length > 0 && <div className="mb-3"><Aviso tipo="error">{sinAsesor.length === 1 ? "1 venta no tiene asesor" : `${sinAsesor.length} ventas no tienen asesor`}. Ábrela y asígnalo para que cuente en comisiones.</Aviso></div>}
        <ul className="divide-y">
          {vista.map((v) => (
            <li key={v.id}><button onClick={() => setSel(v)} className={`w-full px-2 py-2 text-left hover:bg-stone-50 ${sel?.id === v.id ? "bg-crema" : ""}`}>
              <div className="flex justify-between"><span className="font-mono text-sm">{v.codigo}{sinAsesor.includes(v) && <span className="ml-2 rounded bg-[#7a2e22]/10 px-1.5 py-0.5 font-sans text-[10px] uppercase text-[#7a2e22]">Sin asesor</span>}</span><b>{$(v.total)}</b></div>
              <div className="text-xs text-stone-500">{global && filtro === "todas" && <b className="font-medium text-stone-700">{nombreSuc(v)} · </b>}{fecha(v.fecha)} · {v.tipo === "apartado" ? `Apartado (${v.estatus})` : "Venta"} · {v.cliente_nombre || "Sin cliente"}</div>
            </button></li>
          ))}
          {vista.length === 0 && <li className="py-4 text-center text-stone-500">Sin ventas este día</li>}
        </ul>
      </Tarjeta>
      {sel && <Tarjeta titulo="Detalle"><DetalleVenta key={sel.id} venta={sel} editarAsesores onCambio={() => setRev((r) => r + 1)} /></Tarjeta>}
    </div>
  );
}
