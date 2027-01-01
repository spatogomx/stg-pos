"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";

type P = { id: number; sku: string; nombre: string; proveedor: string | null; precio_minimo: number; precio_lista: number; existencia: number; imagen_url: string | null; es_paquete: boolean; es_servicio?: boolean };

// Ficha del producto en Caja: foto grande, precio, modo de uso y el mínimo escondido (se ve al tocar el precio)
export default function FichaProducto({ p, enCarrito, onAgregar, onCerrar }: { p: P; enCarrito: number; onAgregar: (cantidad: number) => void; onCerrar: () => void }) {
  const [cant, setCant] = useState(1);
  const [verMin, setVerMin] = useState(false);
  const [modo, setModo] = useState<string | null>(null);
  const [nota, setNota] = useState<string | null>(null);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setCant(1); setVerMin(false); setModo(null); setNota(null);
    supabase.from("productos").select("modo_uso,nota").eq("id", p.id).maybeSingle().then(({ data }) => { setModo((data?.modo_uso as string) || null); setNota((data?.nota as string) || null); });
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("keydown", esc); if (t.current) clearTimeout(t.current); };
  }, [p.id, onCerrar]);
  const mostrarMin = () => { setVerMin(true); if (t.current) clearTimeout(t.current); t.current = setTimeout(() => setVerMin(false), 8000); };

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-carbon/50 p-4" onClick={onCerrar}>
      <div className="max-h-[92vh] w-full max-w-md overflow-auto rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="relative bg-marfil">
          {p.imagen_url
            ? <img src={p.imagen_url} alt={p.nombre} className="mx-auto h-64 w-full object-contain p-4" />
            : <div className="flex h-48 items-center justify-center font-serif text-5xl text-oro-oscuro">{p.nombre.slice(0, 2)}</div>}
          <button onClick={onCerrar} aria-label="Cerrar" className="absolute right-3 top-3 rounded-full bg-white/90 px-3 py-1 text-lg text-stone-600 shadow">×</button>
        </div>
        <div className="space-y-3 p-5">
          <div>
            {p.proveedor && <div className="text-xs uppercase tracking-wider text-stone-500">{p.proveedor}</div>}
            <div className="font-serif text-xl font-semibold leading-tight text-carbon">{p.nombre}</div>
            <div className="text-xs text-stone-400">SKU {p.sku}</div>
          </div>
          <div className="flex items-end justify-between">
            <div>
              <div className="font-serif text-3xl font-semibold tabular-nums text-oro-oscuro">{$(p.precio_lista)}</div>
              <button type="button" onClick={() => (verMin ? setVerMin(false) : mostrarMin())}
                className="mt-1 rounded-md border border-dashed border-stone-300 px-2 py-0.5 text-[11px] tabular-nums text-stone-400 hover:border-stone-400">
                {verMin ? `ref ${Math.round(p.precio_minimo).toLocaleString("es-MX")}` : "ref ···"}
              </button>
            </div>
            <div className={`text-sm tabular-nums ${p.existencia > 0 || p.es_servicio ? "text-stone-600" : "text-[#7a2e22]"}`}>{p.es_servicio ? "Servicio" : `${p.existencia} pz en sucursal`}</div>
          </div>
          {nota && <p className="rounded-xl border border-linea bg-marfil px-3 py-2 text-sm text-carbon">{nota}</p>}
          {modo && <details className="rounded-xl border border-linea bg-marfil px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium text-carbon">Modo de uso</summary>
            <p className="mt-2 whitespace-pre-line text-stone-600">{modo}</p>
          </details>}
          {enCarrito > 0 && <p className="text-xs text-stone-500">Ya hay {enCarrito} en el carrito.</p>}
          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-xl border border-linea">
              <button className="px-4 py-3 text-lg" onClick={() => setCant(Math.max(1, cant - 1))} aria-label="Menos">−</button>
              <span className="w-8 text-center tabular-nums">{cant}</span>
              <button className="px-4 py-3 text-lg" onClick={() => setCant(cant + 1)} aria-label="Más">+</button>
            </div>
            <button onClick={() => onAgregar(cant)} className="flex-1 rounded-xl bg-carbon py-3 font-medium text-oro-claro transition hover:bg-carbon/90">Agregar al carrito</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
