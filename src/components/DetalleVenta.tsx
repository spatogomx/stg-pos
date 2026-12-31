"use client";
import { useEffect, useState } from "react";
import { textoDivisa } from "@/lib/divisas";
import { supabase as sbCaja } from "@/lib/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";
import AsignarAsesores from "./AsignarAsesores";
import CancelarVenta from "./CancelarVenta";
import CambioProducto from "./CambioProducto";
import { EnviarReciboDeVenta } from "./EnviarRecibo";
import FacturaDeVenta from "./FacturaDeVenta";
import ComisionVenta from "./ComisionVenta";
import { $, fecha, METODOS } from "@/lib/fmt";

export type VentaRow = { id: number; codigo: string; fecha: string; tipo: string; estatus: string; total: number; pagado: number;
  cliente_nombre: string | null; comentarios: string | null; ubicaciones?: { nombre: string } | null };

export default function DetalleVenta({ venta, version = 0, cliente, editarAsesores = false, onCambio }: { venta: VentaRow; version?: number; cliente?: SupabaseClient; editarAsesores?: boolean; onCambio?: () => void }) {
  const [rev, setRev] = useState(0);
  const [editando, setEditando] = useState(false);
  const [enviar, setEnviar] = useState(false);
  const [facturar, setFacturar] = useState(false);
  const supabase = cliente || sbCaja;
  const [items, setItems] = useState<{ cantidad: number; precio_unitario: number; productos: { nombre: string } }[]>([]);
  const [pagos, setPagos] = useState<{ fecha: string; metodo: string; monto: number; ultimos4: string | null; moneda?: string | null; monto_moneda?: number | null; tipo_cambio?: number | null }[]>([]);
  const [asesores, setAsesores] = useState<{ porcentaje: number; usuarios: { nombre: string } }[]>([]);
  useEffect(() => {
    (async () => {
      const [a, b, c] = await Promise.all([
        supabase.from("venta_items").select("cantidad,precio_unitario,productos(nombre)").eq("venta_id", venta.id),
        supabase.from("pagos").select("fecha,metodo,monto,ultimos4,moneda,monto_moneda,tipo_cambio").eq("venta_id", venta.id).order("fecha"),
        supabase.from("venta_asesores").select("porcentaje,usuarios(nombre)").eq("venta_id", venta.id),
      ]);
      setItems((a.data as never) || []); setPagos((b.data as never) || []); setAsesores((c.data as never) || []);
    })();
  }, [venta.id, version, supabase, rev]);
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-1">
        <span className="text-stone-500">Código</span><b className="font-mono">{venta.codigo}</b>
        <span className="text-stone-500">Fecha</span><span>{fecha(venta.fecha)}</span>
        <span className="text-stone-500">Sucursal</span><span>{venta.ubicaciones?.nombre}</span>
        <span className="text-stone-500">Cliente</span><span>{venta.cliente_nombre || "—"}</span>
        <span className="text-stone-500">Total</span><b>{$(venta.total)}</b>
        <span className="text-stone-500">Pagado</span><b>{$(venta.pagado)}</b>
        <span className="text-stone-500">Pendiente</span><b className={venta.total - venta.pagado > 0 ? "text-red-700" : ""}>{$(venta.total - venta.pagado)}</b>
      </div>
      <div className="flex gap-2">
        <a href={`/recibo/${venta.id}`} target="_blank" rel="noreferrer" className="rounded-lg border border-linea px-3 py-1.5 text-xs hover:border-oro">Ver recibo</a>
        <a href={`/recibo/${venta.id}?imprimir=1`} target="_blank" rel="noreferrer" className="rounded-lg border border-linea px-3 py-1.5 text-xs hover:border-oro">Imprimir recibo</a>
        <button onClick={() => setEnviar((x) => !x)} className="rounded-lg border border-linea px-3 py-1.5 text-xs hover:border-oro">Enviar por WhatsApp / SMS</button>
        {venta.estatus !== "cancelada" && <button onClick={() => setFacturar((x) => !x)} className="rounded-lg border border-linea px-3 py-1.5 text-xs hover:border-oro">Factura</button>}
      </div>
      {enviar && <EnviarReciboDeVenta ventaId={venta.id} cliente={cliente} />}
      {facturar && <FacturaDeVenta ventaId={venta.id} />}
      {items.length > 0 && <div><div className="font-medium">Productos</div>{items.map((i, k) => <div key={k}>{i.cantidad < 0 ? "Regresa " : ""}{Math.abs(i.cantidad)} × {i.productos?.nombre} · {$(i.precio_unitario)}</div>)}</div>}
      <div>
        <div className="flex items-center justify-between font-medium">Asesores
          {editarAsesores && asesores.length > 0 && !editando && <button className="text-xs font-normal text-stone-500 underline" onClick={() => setEditando(true)}>Cambiar</button>}</div>
        {asesores.map((a, k) => <div key={k}>{a.usuarios?.nombre} · {a.porcentaje}%</div>)}
        {asesores.length === 0 && <div className="text-[#7a2e22]">Sin asesor asignado</div>}
        {editarAsesores && (asesores.length === 0 || editando) && (
          <div className="mt-2"><AsignarAsesores ventaId={venta.id} onListo={() => { setEditando(false); setRev((r) => r + 1); onCambio?.(); }} /></div>
        )}
      </div>
      <ComisionVenta key={`c${venta.id}-${rev}-${version}`} ventaId={venta.id} supabase={supabase} />
      <div><div className="font-medium">Pagos</div>{pagos.map((p, k) => <div key={k}>{fecha(p.fecha)} · {METODOS[p.metodo]} {p.ultimos4 ? `(${p.ultimos4})` : ""}{textoDivisa(p) ? ` · ${textoDivisa(p)}` : ""} · <b>{$(p.monto)}</b></div>)}</div>
      {venta.comentarios && <div className="text-stone-500">{venta.comentarios}</div>}
      {editarAsesores && <CambioProducto key={`x${venta.id}-${rev}`} ventaId={venta.id} onHecho={() => { setRev((r) => r + 1); onCambio?.(); }} />}
      {editarAsesores && <CancelarVenta ventaId={venta.id} codigo={venta.codigo} total={venta.total} onHecho={() => { setRev((r) => r + 1); onCambio?.(); }} />}
    </div>
  );
}
