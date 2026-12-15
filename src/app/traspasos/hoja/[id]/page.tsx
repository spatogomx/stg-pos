"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";

type D = { id: number; enviado: string; notas: string | null; origen: { nombre: string } | null; destino: { nombre: string } | null; envio: { nombre: string } | null;
  traspaso_items: { enviado: number; productos: { nombre: string; sku: string } | null }[] };

// Hoja que viaja con la mercancía: quien recibe cuenta y firma
export default function Hoja() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<D | null>(null);
  useEffect(() => {
    supabase.from("traspasos").select("id,enviado,notas,origen:ubicaciones!traspasos_origen_id_fkey(nombre),destino:ubicaciones!traspasos_destino_id_fkey(nombre),envio:usuarios!traspasos_enviado_por_fkey(nombre),traspaso_items(enviado,productos(nombre,sku))")
      .eq("id", id).single().then(({ data }) => setD(data as unknown as D));
  }, [id]);
  useEffect(() => { if (d && new URLSearchParams(window.location.search).get("imprimir") === "1") setTimeout(() => window.print(), 300); }, [d]);
  if (!d) return <p className="p-6 text-center text-stone-500">Cargando…</p>;
  const items = [...d.traspaso_items].sort((a, b) => (a.productos?.nombre || "").localeCompare(b.productos?.nombre || ""));
  return (
    <div style={{ background: "#fff", color: "#000", maxWidth: 720, margin: "0 auto", padding: 24, font: "12px/1.4 Inter, Arial, sans-serif" }}>
      <style>{`@page { margin: 12mm; } @media print { .no-print { display: none } }`}</style>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", borderBottom: "2px solid #000", paddingBottom: 8 }}>
        <div><div style={{ fontFamily: "Cormorant Garamond, serif", fontSize: 22, letterSpacing: "0.25em", fontWeight: 600 }}>SPA TO GO</div><div>Hoja de surtido · Traspaso</div></div>
        <div style={{ textAlign: "right" }}><div style={{ fontSize: 22, fontWeight: 700 }}>TR-{d.id}</div><div>{new Date(d.enviado).toLocaleString("es-MX")}</div></div>
      </div>
      <p style={{ margin: "10px 0" }}><b>Sale de:</b> {d.origen?.nombre} &nbsp; → &nbsp; <b>Va a:</b> {d.destino?.nombre} &nbsp;·&nbsp; <b>Envió:</b> {d.envio?.nombre}{d.notas ? ` · ${d.notas}` : ""}</p>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr style={{ borderBottom: "1px solid #000", textAlign: "left" }}><th style={{ padding: "4px 0" }}>✓</th><th>Producto</th><th>SKU</th><th style={{ textAlign: "right" }}>Piezas</th></tr></thead>
        <tbody>{items.map((i, k) => (
          <tr key={k} style={{ borderBottom: "1px solid #ddd" }}><td style={{ padding: "6px 0", width: 24 }}>☐</td><td>{i.productos?.nombre}</td><td>{i.productos?.sku}</td><td style={{ textAlign: "right", fontWeight: 700 }}>{i.enviado}</td></tr>))}
          <tr><td /><td style={{ paddingTop: 6, fontWeight: 700 }}>Total</td><td /><td style={{ textAlign: "right", fontWeight: 700, paddingTop: 6 }}>{items.reduce((s, i) => s + i.enviado, 0)}</td></tr>
        </tbody>
      </table>
      <p style={{ marginTop: 16, fontSize: 11 }}>En la sucursal se registra lo que llegó en la app (Traspasos → Por recibir), contando cada producto. Lo que no cuadre se avisa solo a administración.</p>
      <div style={{ display: "flex", gap: 40, marginTop: 50 }}>
        <div style={{ flex: 1, borderTop: "1px solid #000", paddingTop: 4, textAlign: "center" }}>Entrega (nombre y firma)</div>
        <div style={{ flex: 1, borderTop: "1px solid #000", paddingTop: 4, textAlign: "center" }}>Recibe (nombre y firma)</div>
      </div>
      <button className="no-print" onClick={() => window.print()} style={{ marginTop: 24, padding: "8px 16px", background: "#1c1a17", color: "#f3e3b5", borderRadius: 12 }}>Imprimir</button>
    </div>
  );
}
