"use client";
import { useEffect, useState } from "react";
import { supabase as sbCaja } from "@/lib/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";
import { $, fecha, METODOS } from "@/lib/fmt";

export type VentaRow = { id: number; codigo: string; fecha: string; tipo: string; estatus: string; total: number; pagado: number;
  cliente_nombre: string | null; comentarios: string | null; ubicaciones?: { nombre: string } | null };

export default function DetalleVenta({ venta, version = 0, cliente }: { venta: VentaRow; version?: number; cliente?: SupabaseClient }) {
  const supabase = cliente || sbCaja;
  const [items, setItems] = useState<{ cantidad: number; precio_unitario: number; productos: { nombre: string } }[]>([]);
  const [pagos, setPagos] = useState<{ fecha: string; metodo: string; monto: number; ultimos4: string | null }[]>([]);
  const [asesores, setAsesores] = useState<{ porcentaje: number; usuarios: { nombre: string } }[]>([]);
  useEffect(() => {
    (async () => {
      const [a, b, c] = await Promise.all([
        supabase.from("venta_items").select("cantidad,precio_unitario,productos(nombre)").eq("venta_id", venta.id),
        supabase.from("pagos").select("fecha,metodo,monto,ultimos4").eq("venta_id", venta.id).order("fecha"),
        supabase.from("venta_asesores").select("porcentaje,usuarios(nombre)").eq("venta_id", venta.id),
      ]);
      setItems((a.data as never) || []); setPagos((b.data as never) || []); setAsesores((c.data as never) || []);
    })();
  }, [venta.id, version, supabase]);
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
      {items.length > 0 && <div><div className="font-medium">Productos</div>{items.map((i, k) => <div key={k}>{i.cantidad} × {i.productos?.nombre} · {$(i.precio_unitario)}</div>)}</div>}
      {asesores.length > 0 && <div><div className="font-medium">Asesores</div>{asesores.map((a, k) => <div key={k}>{a.usuarios?.nombre} · {a.porcentaje}%</div>)}</div>}
      <div><div className="font-medium">Pagos</div>{pagos.map((p, k) => <div key={k}>{fecha(p.fecha)} · {METODOS[p.metodo]} {p.ultimos4 ? `(${p.ultimos4})` : ""} · <b>{$(p.monto)}</b></div>)}</div>
      {venta.comentarios && <div className="text-stone-500">{venta.comentarios}</div>}
    </div>
  );
}
