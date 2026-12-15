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
  const asesores = d.asesores.map((a) => a.usuarios?.nombre).filter(Boolean);
  const cliente = d.cliente?.nombre || v.cliente_nombre;
  const saldo = total - Number(v.pagado);

  const fechaCorta = new Date(v.fecha).toLocaleDateString("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "long", year: "numeric" });
  const horaTxt = new Date(v.fecha).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit" });
  const Titulo = ({ children }: { children: React.ReactNode }) => <div className="sec"><span>{children}</span></div>;

  return (
    <div className="recibo-pantalla">
      <style>{`
        @page { size: 80mm auto; margin: 0; }
        .recibo-pantalla { background: #e7e2d8; min-height: 100vh; padding: 24px 0; }
        .ticket { width: 76mm; margin: 0 auto; background: #fff; color: #111; padding: 6mm 4mm 7mm; font: 11px/1.4 Inter, Arial, sans-serif; box-shadow: 0 6px 24px rgba(0,0,0,.12); }
        .ticket .c { text-align: center; } .ticket .b { font-weight: 700; }
        .ticket .marca { font-family: "Cormorant Garamond", Georgia, serif; font-weight: 600; font-size: 27px; letter-spacing: .3em; line-height: 1; margin-right: -.3em; }
        .ticket .sub-marca { font-size: 8px; letter-spacing: .55em; margin-top: 3px; margin-right: -.55em; }
        .ticket .orn { display: flex; align-items: center; gap: 6px; margin: 7px 10mm; font-size: 8px; }
        .ticket .orn::before, .ticket .orn::after { content: ""; flex: 1; border-top: 1px solid #111; }
        .ticket .suc { font-family: "Cormorant Garamond", Georgia, serif; font-size: 16px; font-weight: 700; letter-spacing: .04em; }
        .ticket .chico { font-size: 9px; line-height: 1.35; color: #333; }
        .ticket .sec { display: flex; align-items: center; gap: 6px; margin: 10px 0 5px; font-size: 8.5px; font-weight: 700; letter-spacing: .22em; text-transform: uppercase; }
        .ticket .sec::before, .ticket .sec::after { content: ""; flex: 1; border-top: 1px solid #111; }
        .ticket .fila { display: flex; justify-content: space-between; gap: 8px; padding: 1.5px 0; }
        .ticket .lbl { color: #555; }
        .ticket .folio { font-size: 15px; font-weight: 800; letter-spacing: .06em; }
        .ticket .prod { padding: 4px 0; border-bottom: 1px dotted #bbb; }
        .ticket .prod:last-child { border-bottom: 0; }
        .ticket .total { margin-top: 6px; border: 1.5px solid #111; border-radius: 6px; padding: 6px 8px; display: flex; justify-content: space-between; align-items: baseline; }
        .ticket .total .n { font-family: "Cormorant Garamond", Georgia, serif; font-size: 22px; font-weight: 700; }
        .ticket .acuse { text-align: center; font-size: 8.8px; line-height: 1.45; color: #222; }
        .ticket .acuse p { margin: 0 0 4px; }
        .ticket .acuse .t { font-size: 10px; font-weight: 800; letter-spacing: .08em; }
        .ticket .firma { margin: 18px 8mm 2px; border-top: 1px solid #111; padding-top: 3px; text-align: center; font-size: 9px; }
        .ticket .gracias { font-family: "Cormorant Garamond", Georgia, serif; font-style: italic; font-size: 18px; }
        .acciones { width: 76mm; margin: 12px auto 0; display: flex; gap: 8px; }
        @media print {
          .recibo-pantalla { background: none; padding: 0; } .acciones { display: none; }
          .ticket { width: 72mm; margin: 0; padding: 0 2mm 5mm; box-shadow: none; }
        }
      `}</style>
      <div className="ticket">
        <div className="c">
          {d.logo ? <img src={d.logo} alt="Spa To Go" style={{ maxWidth: "48mm", maxHeight: "24mm", margin: "0 auto" }} />
            : <><div className="marca">SPA TO GO</div><div className="sub-marca">MÉXICO</div></>}
          <div className="orn">✦</div>
          <div className="suc">{u?.nombre}</div>
          {u?.direccion && <div className="chico" style={{ marginTop: 2 }}>{u.direccion}</div>}
          {u?.redes && <div className="chico" style={{ marginTop: 3 }}>{u.redes}</div>}
          <div className="chico">{u?.correo || "hola@spatogomx.com"}</div>
          <div className="chico">Servicio a clientes: <b>{u?.telefono_sc || "55-3245-1147"}</b></div>
        </div>

        <Titulo>{v.tipo === "apartado" ? (v.estatus === "liquidada" ? "Apartado liquidado" : "Apartado") : "Nota de venta"}</Titulo>
        <div className="c folio">{v.codigo}</div>
        <div className="c chico" style={{ marginBottom: 4 }}>{fechaCorta} · {horaTxt}</div>
        <div className="fila"><span className="lbl">{asesores.length > 1 ? "Te atendieron" : "Te atendió"}</span><span className="b" style={{ textAlign: "right" }}>{asesores.join(", ") || "—"}</span></div>
        {v.estatus === "cancelada" && <div className="c b" style={{ marginTop: 4, fontSize: 13 }}>*** CANCELADO ***</div>}

        <Titulo>Productos</Titulo>
        {d.items.map((i, k) => (
          <div key={k} className="prod">
            <div className="fila" style={{ padding: 0 }}><span className="b">{i.productos?.nombre}</span><span className="b">${m(i.cantidad * i.precio_unitario)}</span></div>
            <div className="chico">{i.cantidad} {i.cantidad === 1 ? "pieza" : "piezas"} × ${m(i.precio_unitario)}{Number(i.precio_unitario) === 0 && " · cortesía"}</div>
          </div>))}

        <div style={{ marginTop: 8 }}>
          <div className="fila"><span className="lbl">Subtotal</span><span>${m(sub)}</span></div>
          <div className="fila"><span className="lbl">IVA 16%</span><span>${m(iva)}</span></div>
          <div className="total"><span className="b" style={{ letterSpacing: ".12em", fontSize: 10 }}>TOTAL</span><span className="n">${m(total)}</span></div>
          <div className="c chico" style={{ marginTop: 2 }}>IVA incluido</div>
        </div>

        <Titulo>Forma de pago</Titulo>
        {d.pagos.map((p, k) => <div key={k} className="fila"><span>{METODO[p.metodo] || p.metodo}{p.ultimos4 ? ` ···· ${p.ultimos4}` : ""}</span><span>${m(p.monto)}</span></div>)}
        <div className="fila b"><span>Pagado</span><span>${m(v.pagado)}</span></div>
        {saldo > 0.009 && v.estatus !== "cancelada" && <div className="fila b"><span>Saldo pendiente</span><span>${m(saldo)}</span></div>}

        <Titulo>Cliente</Titulo>
        <div className="c b" style={{ fontSize: 12 }}>{cliente || "Público en general"}</div>
        {d.cliente?.telefono && <div className="c chico">Tel. {d.cliente.telefono}</div>}

        {v.comentarios && <><Titulo>Notas</Titulo><div className="c" style={{ whiteSpace: "pre-wrap" }}>{v.comentarios}</div></>}

        <Titulo>Acuse</Titulo>
        <div className="acuse">
          <p className="t">ACUSE DE ACEPTACIÓN Y NO DEVOLUCIÓN</p>
          <p>Expediente PROFECO: PFC.B.E.7/007209-2024</p>
          <p>Spa To Go México S.A. de C.V.<br />hola@spatogomx.com · PROFECO: 55 68 87 22</p>
          <p className="b" style={{ marginTop: 6 }}>Declaración del cliente</p>
          <p>Recibí y comprendí el Contrato de Adhesión, disponible en tiendas y en spatogomex.com.</p>
          <p>Verifiqué al recibir: empaque sellado, fecha de caducidad y coincidencia con la descripción del catálogo.</p>
          <p>No hay derecho a retracto por la naturaleza higiénica de los productos ni en descuentos o promociones.</p>
          <p>Los defectos deben reportarse en 24 horas por correo electrónico.</p>
          <p className="b" style={{ marginTop: 6 }}>Para reclamar</p>
          <p>Presentar este documento e identificación oficial en un máximo de 24 horas. Exclusivo para defectos de fábrica (Art. 82 LFPC).</p>
          <p style={{ marginTop: 6 }}>Precios con IVA incluido. Las comisiones bancarias no son reembolsables.</p>
        </div>
        <div className="firma">{cliente ? `${cliente} · ` : ""}Nombre y firma de conformidad</div>

        <div className="orn" style={{ marginTop: 12 }}>✦</div>
        <div className="c">
          {qr && <img src={qr} alt="Términos y condiciones" style={{ width: "24mm", height: "24mm", margin: "2px auto" }} />}
          <div className="chico">Escanea para ver términos y condiciones</div>
          <div className="gracias" style={{ marginTop: 8 }}>Gracias por tu compra</div>
          <div className="chico" style={{ letterSpacing: ".15em" }}>SPATOGOMEX.COM</div>
        </div>
      </div>
      <div className="acciones">
        <button onClick={() => window.print()} className="flex-1 rounded-xl bg-carbon px-4 py-2 text-oro-claro">Imprimir</button>
        <button onClick={() => window.close()} className="rounded-xl border border-linea bg-white px-4 py-2">Cerrar</button>
      </div>
    </div>
  );
}
