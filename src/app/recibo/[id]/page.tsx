"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import { supabase } from "@/lib/supabase";

type Datos = {
  venta: { codigo: string; fecha: string; tipo: string; estatus: string; total: number; pagado: number; cliente_nombre: string | null; comentarios: string | null; cliente_id: number | null;
    ubicaciones: { nombre: string; direccion: string | null; redes: string | null; correo: string | null; telefono_sc: string | null } | null };
  items: { cantidad: number; precio_unitario: number; productos: { nombre: string } | null }[];
  pagos: { metodo: string; monto: number; ultimos4: string | null }[];
  asesores: { porcentaje: number; usuarios: { nombre: string } | null }[];
  cliente: { nombre: string; telefono: string | null } | null;
  terminos: string;
  logo: string;
};

const m = (n: number) => Number(n).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const METODO: Record<string, string> = { efectivo: "Efectivo", tarjeta_credito: "Tarjeta de crédito", tarjeta_debito: "Tarjeta de débito", transferencia: "Transferencia", migracion: "MasterPOS" };

export default function Recibo() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Datos | null>(null);
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data: venta, error } = await supabase.from("ventas")
        .select("codigo,fecha,tipo,estatus,total,pagado,cliente_nombre,comentarios,cliente_id,ubicaciones(nombre,direccion,redes,correo,telefono_sc)").eq("id", id).single();
      if (error || !venta) return setError("No se encontró el ticket");
      const [it, pg, as, cl, cf] = await Promise.all([
        supabase.from("venta_items").select("cantidad,precio_unitario,productos(nombre)").eq("venta_id", id).order("id"),
        supabase.from("pagos").select("metodo,monto,ultimos4").eq("venta_id", id).order("fecha"),
        supabase.from("venta_asesores").select("porcentaje,usuarios(nombre)").eq("venta_id", id),
        venta.cliente_id ? supabase.from("clientes").select("nombre,telefono").eq("id", venta.cliente_id).single() : Promise.resolve({ data: null }),
        supabase.from("config").select("clave,valor").in("clave", ["url_terminos", "logo_recibo"]),
      ]);
      const cfg = Object.fromEntries((cf.data || []).map((c) => [c.clave, String(c.valor ?? "")]));
      const terminos = cfg.url_terminos || "https://spatogomex.com";
      setD({ venta: venta as never, items: (it.data as never) || [], pagos: (pg.data as never) || [], asesores: (as.data as never) || [],
        cliente: (cl.data as never) || null, terminos, logo: cfg.logo_recibo || "" });
      setQr(await QRCode.toDataURL(terminos, { width: 220, margin: 0 }));
    })();
  }, [id]);

  useEffect(() => { if (d && qr && new URLSearchParams(window.location.search).get("imprimir") === "1") setTimeout(() => window.print(), 400); }, [d, qr]);

  if (error) return <p className="p-6 text-center">{error}</p>;
  if (!d) return <p className="p-6 text-center text-stone-500">Preparando recibo…</p>;
  const v = d.venta, u = v.ubicaciones;
  const total = Number(v.total), sub = total / 1.16, iva = total - sub;
  const fechaTxt = new Date(v.fecha).toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const asesores = d.asesores.map((a) => a.usuarios?.nombre).filter(Boolean);
  const cliente = d.cliente?.nombre || v.cliente_nombre;
  const saldo = total - Number(v.pagado);

  return (
    <div className="recibo-pantalla">
      <style>{`
        @page { size: 80mm auto; margin: 0; }
        .recibo-pantalla { background: #e7e2d8; min-height: 100vh; padding: 24px 0; }
        .ticket { width: 76mm; margin: 0 auto; background: #fff; color: #000; padding: 4mm 3mm 6mm; font: 11.5px/1.35 Inter, Arial, sans-serif; }
        .ticket .c { text-align: center; } .ticket .b { font-weight: 700; }
        .ticket hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
        .ticket table { width: 100%; border-collapse: collapse; }
        .ticket td { vertical-align: top; padding: 1px 0; }
        .ticket .r { text-align: right; white-space: nowrap; }
        .ticket .chico { font-size: 9.5px; line-height: 1.3; }
        .ticket h3 { font-size: 11px; font-weight: 700; margin: 4px 0 2px; text-transform: uppercase; }
        .acciones { width: 76mm; margin: 12px auto 0; display: flex; gap: 8px; }
        @media print {
          .recibo-pantalla { background: none; padding: 0; } .acciones { display: none; }
          .ticket { width: 72mm; margin: 0; padding: 0 2mm 4mm; }
          header, nav { display: none !important; }
        }
      `}</style>
      <div className="ticket">
        <div className="c">
          {d.logo ? <img src={d.logo} alt="Spa To Go" style={{ maxWidth: "46mm", maxHeight: "22mm", margin: "0 auto 4px" }} />
            : <div style={{ fontFamily: "Cormorant Garamond, serif", fontSize: 24, letterSpacing: "0.28em", fontWeight: 600 }}>SPA TO GO<div style={{ fontSize: 10, letterSpacing: "0.5em" }}>MÉXICO</div></div>}
          <div className="b" style={{ marginTop: 4 }}>{u?.nombre}</div>
          {u?.direccion && <div className="chico">{u.direccion}</div>}
          {u?.redes && <div className="chico">{u.redes}</div>}
          <div className="chico">{u?.correo || "hola@spatogomx.com"} · Servicio a clientes: {u?.telefono_sc || "55-3245-1147"}</div>
        </div>
        <hr />
        <table><tbody>
          <tr><td>Ticket</td><td className="r b">{v.codigo}</td></tr>
          <tr><td>Fecha y hora</td><td className="r">{fechaTxt}</td></tr>
          <tr><td>{asesores.length > 1 ? "Te atendieron" : "Te atendió"}</td><td className="r">{asesores.join(", ") || "—"}</td></tr>
          {v.tipo === "apartado" && <tr><td>Tipo</td><td className="r b">APARTADO{v.estatus === "liquidada" ? " (liquidado)" : ""}</td></tr>}
          {v.estatus === "cancelada" && <tr><td colSpan={2} className="c b">*** CANCELADO ***</td></tr>}
        </tbody></table>
        <hr />
        <table>
          <thead><tr><td className="b">Producto</td><td className="r b">Importe</td></tr></thead>
          <tbody>{d.items.map((i, k) => (
            <tr key={k}><td>{i.productos?.nombre}{Number(i.precio_unitario) === 0 && <span className="chico"> (regalo)</span>}
                <div className="chico">{i.cantidad} pza × ${m(i.precio_unitario)}</div></td>
              <td className="r">${m(i.cantidad * i.precio_unitario)}</td></tr>))}
          </tbody>
        </table>
        <hr />
        <table><tbody>
          <tr><td>Subtotal (sin IVA)</td><td className="r">${m(sub)}</td></tr>
          <tr><td>IVA 16%</td><td className="r">${m(iva)}</td></tr>
          <tr><td className="b" style={{ fontSize: 13 }}>TOTAL (IVA incluido)</td><td className="r b" style={{ fontSize: 13 }}>${m(total)}</td></tr>
        </tbody></table>
        <hr />
        <h3>Método de pago</h3>
        <table><tbody>
          {d.pagos.map((p, k) => <tr key={k}><td>{METODO[p.metodo] || p.metodo}{p.ultimos4 ? ` ****${p.ultimos4}` : ""}</td><td className="r">${m(p.monto)}</td></tr>)}
          <tr><td className="b">Pagado</td><td className="r b">${m(v.pagado)}</td></tr>
          {saldo > 0.009 && v.estatus !== "cancelada" && <tr><td className="b">Saldo pendiente</td><td className="r b">${m(saldo)}</td></tr>}
        </tbody></table>
        <hr />
        <h3>Cliente</h3>
        <div>{cliente || "Público en general"}</div>
        {d.cliente?.telefono && <div>Tel. {d.cliente.telefono}</div>}
        {v.comentarios && <><h3 style={{ marginTop: 8 }}>Notas</h3><div style={{ whiteSpace: "pre-wrap" }}>{v.comentarios}</div></>}
        <hr />
        <div className="chico">
          <div className="c b" style={{ fontSize: 10.5 }}>ACUSE DE ACEPTACIÓN Y NO DEVOLUCIÓN</div>
          <div className="c">(Expediente PROFECO: PFC.B.E.7/007209-2024)</div>
          <div style={{ marginTop: 4 }}>Empresa: Spa To Go México S.A. de C.V.<br />Contacto: hola@spatogomx.com | PROFECO: 55 68 87 22</div>
          <div className="b" style={{ marginTop: 4 }}>DECLARACIÓN DEL CLIENTE. Yo acepto que:</div>
          <div>1. Recibí y comprendí el Contrato de Adhesión (disponible en tiendas y en spatogomex.com).</div>
          <div>2. Verifiqué al recibir: empaque sellado, fecha de caducidad y coincidencia con la descripción del catálogo.</div>
          <div>3. No hay derecho a retracto por la naturaleza higiénica de los productos ni en descuentos o promociones.</div>
          <div>4. Los defectos deben reportarse en 24 horas por correo electrónico.</div>
          <div className="b" style={{ marginTop: 4 }}>PARA RECLAMAR:</div>
          <div>Presentar este documento + identificación oficial en un máximo de 24 horas. Exclusivo para defectos de fábrica (Art. 82 LFPC).</div>
          <div style={{ marginTop: 4 }}>Precios con IVA incluido. Las comisiones bancarias no son reembolsables.</div>
          <div style={{ marginTop: 14 }}>Nombre y firma de conformidad:</div>
          <div style={{ borderBottom: "1px solid #000", height: 26 }} />
          <div className="c" style={{ marginTop: 2 }}>{cliente || ""}</div>
        </div>
        <hr />
        <div className="c">
          {qr && <img src={qr} alt="Términos y condiciones" style={{ width: "26mm", height: "26mm", margin: "4px auto" }} />}
          <div className="chico">Escanea para ver nuestros términos y condiciones</div>
          <div className="b" style={{ marginTop: 6 }}>¡Gracias por tu compra!</div>
        </div>
      </div>
      <div className="acciones">
        <button onClick={() => window.print()} className="flex-1 rounded-xl bg-carbon px-4 py-2 text-oro-claro">Imprimir</button>
        <button onClick={() => window.close()} className="rounded-xl border border-linea bg-white px-4 py-2">Cerrar</button>
      </div>
    </div>
  );
}
