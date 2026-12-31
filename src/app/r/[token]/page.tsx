import { admin } from "@/lib/server/supabaseAdmin";
import ReciboVista, { Datos } from "@/components/ReciboVista";
import FacturaCliente from "@/components/FacturaCliente";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tu recibo · Spa To Go", robots: { index: false } };

// Liga pública del recibo que recibe el cliente. Solo abre con el token único de la venta.
export default async function ReciboPublico({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const noHay = <p style={{ padding: 32, textAlign: "center" }}>Este recibo no existe o la liga está incompleta.</p>;
  if (!/^[0-9a-f-]{36}$/i.test(token)) return noHay;
  const sb = admin();
  const { data: venta } = await sb.from("ventas")
    .select("*,ubicaciones(nombre,direccion,redes,correo,telefono_sc)").eq("token", token).maybeSingle();
  if (!venta) return noHay;
  const [it, pg, as, cl, cf, fa] = await Promise.all([
    sb.from("venta_items").select("cantidad,precio_unitario,productos(nombre)").eq("venta_id", venta.id).order("id"),
    sb.from("pagos").select("metodo,monto,ultimos4,moneda,monto_moneda,tipo_cambio").eq("venta_id", venta.id).order("fecha"),
    sb.from("venta_asesores").select("porcentaje,usuarios(nombre)").eq("venta_id", venta.id),
    venta.cliente_id ? sb.from("clientes").select("nombre,telefono").eq("id", venta.cliente_id).single() : Promise.resolve({ data: null }),
    sb.from("config").select("clave,valor").in("clave", ["url_terminos", "logo_recibo"]),
    sb.from("facturas").select("estatus").eq("venta_id", venta.id).in("estatus", ["solicitada", "emitida"]).maybeSingle(),
  ]);
  const cfg = Object.fromEntries((cf.data || []).map((c) => [c.clave, String(c.valor ?? "")]));
  // La liga la puede abrir cualquiera que la tenga: del teléfono solo se muestran los últimos 4 dígitos
  const tel = String(cl.data?.telefono || "").replace(/\D/g, "").slice(-4);
  // Al cliente solo le llegan los datos del ticket (nada de costos ni ids internos)
  const v = venta as Record<string, unknown>;
  const publica = Object.fromEntries(["codigo", "fecha", "tipo", "estatus", "total", "pagado", "cliente_nombre", "comentarios", "cliente_id", "fecha_limite", "ubicaciones"].map((k) => [k, v[k] ?? null]));
  publica.cambio_de = v.cambio_de ? 1 : null;   // solo si es un cambio, sin el id
  const d: Datos = { venta: publica as never, items: (it.data as never) || [], pagos: (pg.data as never) || [], asesores: (as.data as never) || [],
    cliente: cl.data ? { nombre: cl.data.nombre, telefono: tel ? `•••••• ${tel}` : null } : null, terminos: cfg.url_terminos || "https://spatogomex.com", logo: cfg.logo_recibo || "" };
  const puede = venta.estatus !== "cancelada" && new Date(venta.fecha).getMonth() === new Date().getMonth() && new Date(venta.fecha).getFullYear() === new Date().getFullYear();
  return <><ReciboVista d={d} publico />{(puede || fa.data) && <div className="pb-10"><FacturaCliente token={token} estado={fa.data?.estatus ?? null} /></div>}</>;
}
