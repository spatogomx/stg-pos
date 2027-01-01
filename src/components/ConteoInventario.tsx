"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { inputBase } from "./ui";
import { imprimirListaConteo } from "@/lib/impresora";
import { piezasApartadas } from "@/lib/apartadas";

export type ConteoLinea = { producto_id: number; contado: string; comentario: string };
type Prod = { producto_id: number; cantidad: number; apartadas?: number; productos: { nombre: string; imagen_url: string | null; es_paquete: boolean; activo?: boolean; es_servicio?: boolean } };

// Conteo a ciegas: el asesor no ve lo que dice el sistema. Si cuenta menos, la tarjeta se pinta de rojo y debe explicar.
export default function ConteoInventario({ ubicacionId, onCambio }: { ubicacionId: number; onCambio: (lineas: ConteoLinea[], completo: boolean, faltantes: number) => void }) {
  const [prods, setProds] = useState<Prod[]>([]);
  const [c, setC] = useState<Record<number, { contado: string; comentario: string }>>({});
  const [q, setQ] = useState("");
  const [tel, setTel] = useState("");
  useEffect(() => { (async () => {
    const { data } = await supabase.from("config").select("valor").eq("clave", "telefono_corporativo").maybeSingle();
    if (data?.valor) setTel(String(data.valor));
  })(); }, []);

  useEffect(() => {
    (async () => {
      const [{ data }, ap] = await Promise.all([supabase.from("inventario").select("producto_id,cantidad,productos(nombre,imagen_url,es_paquete,activo,es_servicio)").eq("ubicacion_id", ubicacionId), piezasApartadas(ubicacionId)]);
      setProds(((data as unknown as Prod[]) || []).map((p) => ({ ...p, apartadas: ap[p.producto_id] || 0, cantidad: p.cantidad + (ap[p.producto_id] || 0) })).filter((p) => !p.productos.es_paquete && !p.productos.es_servicio && p.productos.activo !== false).sort((a, b) => a.productos.nombre.localeCompare(b.productos.nombre)));
    })();
  }, [ubicacionId]);

  const estado = (p: Prod) => {
    const v = c[p.producto_id]?.contado;
    if (v === undefined || v === "") return "vacio";
    const n = Number(v);
    return n < p.cantidad ? "falta" : n > p.cantidad ? "sobra" : "ok";
  };
  const contados = prods.filter((p) => estado(p) !== "vacio").length;
  const faltantes = prods.filter((p) => estado(p) === "falta");
  const completo = prods.length > 0 && contados === prods.length;

  useEffect(() => {
    onCambio(prods.map((p) => ({ producto_id: p.producto_id, contado: c[p.producto_id]?.contado ?? "", comentario: c[p.producto_id]?.comentario ?? "" })), completo, faltantes.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, prods, completo]);

  const num = useMemo(() => Object.fromEntries(prods.map((p, k) => [p.producto_id, k + 1])), [prods]);
  const vista = useMemo(() => prods.filter((p) => !q || p.productos.nombre.toLowerCase().includes(q.toLowerCase())), [prods, q]);
  const poner = (id: number, k: "contado" | "comentario", v: string) => setC((x) => ({ ...x, [id]: { contado: x[id]?.contado ?? "", comentario: x[id]?.comentario ?? "", [k]: v } }));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-stone-600">Cuenta cada producto físicamente y escribe las piezas. <b>{contados} de {prods.length}</b> contados
          {faltantes.length > 0 && <span className="text-[#7a2e22]"> · {faltantes.length} con faltante</span>}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => imprimirListaConteo(ubicacionId)} className="rounded-xl border border-oro/60 bg-white px-3 py-1.5 text-sm font-medium hover:bg-crema">🖨 Imprimir lista para contar</button>
          <input className={inputBase + " w-56 py-1.5"} placeholder="Buscar producto" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {vista.map((p) => {
          const e = estado(p);
          return (
            <div key={p.producto_id} className={`rounded-xl border p-2 transition ${e === "falta" ? "border-[#7a2e22] bg-[#7a2e22]/10" : e === "sobra" ? "border-amber-400 bg-amber-50" : e === "ok" ? "border-oro/60 bg-white" : "border-linea bg-marfil"}`}>
              <div className="relative">
                {p.productos.imagen_url
                  ? <img src={p.productos.imagen_url} alt="" className={`h-20 w-full rounded-lg bg-white object-contain ${e === "falta" ? "opacity-60" : ""}`} />
                  : <div className="flex h-20 w-full items-center justify-center rounded-lg bg-crema text-xs text-stone-400">Sin foto</div>}
                {e === "falta" && <div className="absolute inset-0 rounded-lg bg-[#b3261e]/45 mix-blend-multiply" />}
              </div>
              <div className="mt-1.5 line-clamp-2 min-h-[2.5rem] text-xs font-medium leading-snug"><span className="mr-1 font-bold text-oro-oscuro">{num[p.producto_id]}.</span>{p.productos.nombre}</div>
              {!!p.apartadas && <div className="mt-1 rounded-lg bg-crema px-2 py-1 text-[11px] font-medium text-oro-oscuro">Cuenta también {p.apartadas === 1 ? "la pieza apartada" : `las ${p.apartadas} apartadas`}</div>}
              <input className={`mt-1 w-full rounded-lg border px-2 py-1.5 text-center text-lg font-semibold ${e === "falta" ? "border-[#7a2e22]" : "border-linea"}`} inputMode="numeric" placeholder="Piezas"
                value={c[p.producto_id]?.contado ?? ""} onChange={(ev) => poner(p.producto_id, "contado", ev.target.value.replace(/\D/g, ""))} />
              {e === "falta" && (
                <div className="mt-1 rounded-lg bg-white px-2 py-1.5 text-[11px] leading-snug text-[#7a2e22]">
                  Revisa con tu gerente{tel ? <> o llama a corporativo: <a className="font-semibold underline" href={`tel:${tel.replace(/\D/g, "")}`}>{tel}</a></> : " o con corporativo"}.
                  <input className="mt-1 w-full rounded border border-[#7a2e22]/40 px-1.5 py-1 text-[11px] text-carbon" placeholder="Nota (opcional)"
                    value={c[p.producto_id]?.comentario ?? ""} onChange={(ev) => poner(p.producto_id, "comentario", ev.target.value)} />
                </div>
              )}
              {e === "sobra" && <div className="mt-1 text-[11px] text-amber-700">Hay más piezas que en sistema</div>}
            </div>
          );
        })}
      </div>
      {prods.length === 0 && <p className="py-4 text-center text-sm text-stone-500">Esta sucursal no tiene productos asignados.</p>}
    </div>
  );
}
