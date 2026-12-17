"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import SolicitarFactura from "./SolicitarFactura";

// Estado de facturación de un ticket + formulario para pedirla desde la caja
export default function FacturaDeVenta({ ventaId }: { ventaId: number }) {
  const [f, setF] = useState<{ estatus: string; uuid_sat: string | null; datos_fiscales: { rfc: string } | null } | null | undefined>(undefined);
  useEffect(() => {
    supabase.from("facturas").select("estatus,uuid_sat,datos_fiscales(rfc)").eq("venta_id", ventaId).in("estatus", ["solicitada", "emitida"]).maybeSingle()
      .then(({ data }) => setF((data as never) ?? null));
  }, [ventaId]);
  if (f === undefined) return null;
  if (f) return <div className="rounded-2xl border border-linea bg-white p-3 text-sm">Factura {f.estatus === "emitida" ? "emitida" : "solicitada"}{f.datos_fiscales?.rfc ? ` · RFC ${f.datos_fiscales.rfc}` : ""}{f.uuid_sat ? ` · ${f.uuid_sat}` : ""}</div>;
  return <SolicitarFactura enviar={async (d) => {
    const { error } = await supabase.rpc("solicitar_factura", { p_venta: ventaId, p_datos: d });
    return error ? error.message : null;
  }} />;
}
