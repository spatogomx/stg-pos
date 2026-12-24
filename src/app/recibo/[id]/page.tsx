"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import ReciboVista, { Datos } from "@/components/ReciboVista";
import EnviarRecibo from "@/components/EnviarRecibo";

export default function Recibo() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Datos | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data: venta, error } = await supabase.from("ventas")
        .select("codigo,fecha,tipo,estatus,total,pagado,cliente_nombre,comentarios,cliente_id,fecha_limite,token,ubicaciones(nombre,direccion,redes,correo,telefono_sc)").eq("id", id).single();
      if (error || !venta) return setError("No se encontró el ticket");
      const [it, pg, as, cl, cf] = await Promise.all([
        supabase.from("venta_items").select("cantidad,precio_unitario,productos(nombre)").eq("venta_id", id).order("id"),
        supabase.from("pagos").select("metodo,monto,ultimos4").eq("venta_id", id).order("fecha"),
        supabase.from("venta_asesores").select("porcentaje,usuarios(nombre)").eq("venta_id", id),
        venta.cliente_id ? supabase.from("clientes").select("nombre,telefono").eq("id", venta.cliente_id).single() : Promise.resolve({ data: null }),
        supabase.from("config").select("clave,valor").in("clave", ["url_terminos", "logo_recibo"]),
      ]);
      const cfg = Object.fromEntries((cf.data || []).map((c) => [c.clave, String(c.valor ?? "")]));
      setToken((venta as { token?: string }).token || null);
      setD({ venta: venta as never, items: (it.data as never) || [], pagos: (pg.data as never) || [], asesores: (as.data as never) || [],
        cliente: (cl.data as never) || null, terminos: cfg.url_terminos || "https://spatogomex.com", logo: cfg.logo_recibo || "" });
    })();
  }, [id]);

  if (error) return <p className="p-6 text-center">{error}</p>;
  if (!d) return <p className="p-6 text-center text-stone-500">Preparando recibo…</p>;
  return (
    <>
      <ReciboVista d={d} />
      {token && <div className="pb-10 print:hidden" style={{ background: "#e7e2d8" }}><div className="mx-auto w-[76mm]">
        <EnviarRecibo token={token} codigo={d.venta.codigo} telefono={d.cliente?.telefono || ""} nombre={d.cliente?.nombre || d.venta.cliente_nombre || ""} />
      </div></div>}
    </>
  );
}
