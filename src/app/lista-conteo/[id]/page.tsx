"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Prod = { producto_id: number; cantidad: number; productos: { nombre: string; sku: string; es_paquete: boolean; activo?: boolean } };

// Ticket de 80 mm con todos los productos de la sucursal, en el mismo orden y con el mismo número que la pantalla de conteo.
// Administración decide por sucursal si trae las piezas que debe haber o si sale en blanco (conteo a ciegas).
export default function ListaConteo() {
  const { id } = useParams<{ id: string }>();
  const [prods, setProds] = useState<Prod[] | null>(null);
  const [suc, setSuc] = useState<{ nombre: string; lista_con_cantidades: boolean } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { (async () => {
    const [u, i] = await Promise.all([
      supabase.from("ubicaciones").select("nombre,lista_con_cantidades").eq("id", id).single(),
      supabase.from("inventario").select("producto_id,cantidad,productos(nombre,sku,es_paquete,activo)").eq("ubicacion_id", id),
    ]);
    if (u.error || i.error) return setError("No se pudo preparar la lista");
    setSuc(u.data as never);
    setProds(((i.data as unknown as Prod[]) || []).filter((p) => !p.productos.es_paquete && p.productos.activo !== false).sort((a, b) => a.productos.nombre.localeCompare(b.productos.nombre)));
  })(); }, [id]);
  useEffect(() => { if (prods && new URLSearchParams(window.location.search).get("imprimir") === "1") setTimeout(() => window.print(), 300); }, [prods]);

  if (error) return <p className="p-6 text-center">{error}</p>;
  if (!prods || !suc) return <p className="p-6 text-center text-stone-500">Preparando lista…</p>;
  const conCant = suc.lista_con_cantidades;
  const ahora = new Date().toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="lc">
      <style>{`
        @page { size: 80mm auto; margin: 0; }
        body { background: #e7e2d8; }
        .lc { width: 72mm; margin: 0 auto; padding: 4mm 2mm 10mm; background: #fff; color: #000; font: 11px/1.3 Arial, sans-serif; }
        .lc h1 { font: 600 16px/1.2 Arial, sans-serif; letter-spacing: .2em; text-align: center; margin: 0; }
        .lc .c { text-align: center; }
        .lc table { width: 100%; border-collapse: collapse; margin-top: 6px; }
        .lc th { font-size: 10px; text-align: left; border-bottom: 1px solid #000; padding: 2px 0; }
        .lc td { padding: 4px 0; border-bottom: 1px dotted #888; vertical-align: top; }
        .lc .n { width: 6mm; font-weight: 700; }
        .lc .q { width: 9mm; text-align: center; font-weight: 700; font-size: 13px; }
        .lc th.q { font-size: 10px; }
        .lc .b { width: 11mm; text-align: center; }
        .lc .box { display: inline-block; width: 9mm; height: 5mm; border: 1px solid #000; }
        .lc .firma { margin-top: 14mm; border-top: 1px solid #000; text-align: center; padding-top: 2px; }
        @media print { body { background: #fff; } .no-print { display: none !important; } }
      `}</style>
      <h1>SPA TO GO</h1>
      <div className="c" style={{ fontWeight: 700, marginTop: 4 }}>LISTA DE CONTEO DE INVENTARIO</div>
      <div className="c">{suc.nombre}</div>
      <div className="c">{ahora}</div>
      <p style={{ margin: "6px 0 0" }}>{conCant
        ? "Cuenta cada producto. Si cuadra con la columna DEBE, ponle palomita; si no, escribe cuántas hay."
        : "Cuenta cada producto y escribe cuántas piezas hay."} Luego captúralo en la app con el mismo número.</p>
      <table>
        <thead><tr><th>#</th><th>Producto</th>{conCant && <th className="q">DEBE</th>}<th className="b">{conCant ? "✓ / HAY" : "HAY"}</th></tr></thead>
        <tbody>{prods.map((p, k) => (
          <tr key={p.producto_id}><td className="n">{k + 1}</td><td>{p.productos.nombre}</td>{conCant && <td className="q">{p.cantidad}</td>}<td className="b"><span className="box" /></td></tr>
        ))}</tbody>
      </table>
      <div style={{ marginTop: 6 }}>{prods.length} productos{conCant ? ` · ${prods.reduce((s, p) => s + p.cantidad, 0)} piezas` : ""}</div>
      <div className="firma">Contó (nombre y firma)</div>
      <button className="no-print" onClick={() => window.print()} style={{ marginTop: 16, width: "100%", padding: "8px", background: "#1c1a17", color: "#f3e3b5", borderRadius: 12 }}>Imprimir</button>
    </div>
  );
}
