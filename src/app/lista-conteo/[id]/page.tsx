"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { piezasApartadas } from "@/lib/apartadas";

type Prod = { producto_id: number; cantidad: number; productos: { nombre: string; sku: string; es_paquete: boolean; activo?: boolean; es_servicio?: boolean } };

// Ticket de 80 mm con todos los productos de la sucursal, en el mismo orden y con el mismo número que la pantalla de conteo.
// Administración decide por sucursal si trae las piezas que debe haber o si sale en blanco (conteo a ciegas).
export default function ListaConteo() {
  const { id } = useParams<{ id: string }>();
  const [prods, setProds] = useState<Prod[] | null>(null);
  const [suc, setSuc] = useState<{ nombre: string; lista_con_cantidades: boolean } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { (async () => {
    const [u, i, ap] = await Promise.all([
      supabase.from("ubicaciones").select("nombre,lista_con_cantidades").eq("id", id).single(),
      supabase.from("inventario").select("producto_id,cantidad,productos(nombre,sku,es_paquete,activo,es_servicio)").eq("ubicacion_id", id),
      piezasApartadas(id),
    ]);
    if (u.error || i.error) return setError("No se pudo preparar la lista");
    setSuc(u.data as never);
    setProds(((i.data as unknown as Prod[]) || []).map((p) => ({ ...p, cantidad: p.cantidad + (ap[p.producto_id] || 0) })).filter((p) => !p.productos.es_paquete && !p.productos.es_servicio && p.productos.activo !== false).sort((a, b) => a.productos.nombre.localeCompare(b.productos.nombre)));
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
        .lc { width: 72mm; margin: 0 auto; padding: 2mm 2mm 4mm; background: #fff; color: #000; font: 9.5px/1.15 Arial, sans-serif; }
        .lc .h { text-align: center; font-weight: 700; font-size: 11px; letter-spacing: .08em; }
        .lc .c { text-align: center; }
        .lc table { width: 100%; border-collapse: collapse; margin-top: 3px; table-layout: fixed; }
        .lc th { font-size: 8.5px; text-align: left; border-bottom: 1px solid #000; padding: 1px 0; }
        .lc td { padding: 1.5px 0; border-bottom: 1px dotted #999; vertical-align: middle; }
        .lc .nm { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .lc .n { width: 5mm; font-weight: 700; }
        .lc .q { width: 7mm; text-align: center; font-weight: 700; font-size: 11px; }
        .lc th.q { font-size: 8.5px; }
        .lc .b { width: 9mm; text-align: center; }
        .lc .box { display: inline-block; width: 7mm; height: 3.5mm; border: 1px solid #000; vertical-align: middle; }
        @media print { body { background: #fff; } .no-print { display: none !important; } }
      `}</style>
      <div className="h">SPA TO GO · CONTEO DE INVENTARIO</div>
      <div className="c">{suc.nombre} · {ahora}</div>
      <div className="c" style={{ marginTop: 2 }}>{conCant ? "✓ si cuadra con DEBE; si no, escribe cuántas hay." : "Escribe cuántas piezas hay."} Incluye lo apartado. Captura en la app con el mismo número.</div>
      <table>
        <thead><tr><th className="n">#</th><th>Producto</th>{conCant && <th className="q">DEBE</th>}<th className="b">{conCant ? "✓/HAY" : "HAY"}</th></tr></thead>
        <tbody>{prods.map((p, k) => (
          <tr key={p.producto_id}><td className="n">{k + 1}</td><td className="nm">{p.productos.nombre}</td>{conCant && <td className="q">{p.cantidad}</td>}<td className="b"><span className="box" /></td></tr>
        ))}</tbody>
      </table>
      <div style={{ marginTop: 3 }}>{prods.length} productos{conCant ? ` · ${prods.reduce((s, p) => s + p.cantidad, 0)} piezas` : ""}</div>
      <button className="no-print" onClick={() => window.print()} style={{ marginTop: 12, width: "100%", padding: "8px", background: "#1c1a17", color: "#f3e3b5", borderRadius: 12 }}>Imprimir</button>
    </div>
  );
}
