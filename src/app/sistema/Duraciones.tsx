"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Tarjeta, inputCls } from "@/components/ui";
import { errorTexto } from "@/lib/fmt";

type D = { id: number; nombre: string; marca: string | null; duracion: number | null; sugerida: number | null; recompras: number; piezas: number };
// Para Recompra: en cuántos días se acaba cada producto
export default function Duraciones() {
  const [ds, setDs] = useState<D[]>([]); const [q, setQ] = useState(""); const [msg, setMsg] = useState("");
  const cargar = useCallback(() => { supabase.rpc("duraciones").then(({ data }) => setDs((data as D[]) || [])); }, []);
  useEffect(cargar, [cargar]);
  const guardar = async (d: D, v: string) => {
    const n = v ? Number(v) : null; if (n === d.duracion) return;
    const { error } = await supabase.rpc("fijar_duracion", { p_producto: d.id, p_dias: n });
    setMsg(error ? errorTexto(error) : `${d.nombre}: ${n ? n + " días" : "sin aviso"}`); if (!error) cargar();
  };
  const vis = ds.filter((d) => d.nombre.toLowerCase().includes(q.toLowerCase())).slice(0, q ? 60 : 25);
  return (
    <Tarjeta titulo="¿Cuánto dura cada producto?">
      <p className="mb-2 text-sm text-stone-600">Solo se avisa recompra de los productos que tengan días. Primero salen los que más vendes. «Sugerida» sale de cada cuánto vuelven a comprarlo tus clientas (con 5 recompras o más).</p>
      <input className={inputCls} placeholder="Busca un producto" value={q} onChange={(e) => setQ(e.target.value)} />
      {msg && <p className="mt-2 text-sm text-oro-oscuro">{msg}</p>}
      <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-stone-500"><th>Producto</th><th className="w-28">Sugerida</th><th className="w-28">Días</th></tr></thead>
        <tbody>{vis.map((d) => <tr key={d.id} className="border-t"><td className="py-1.5">{d.nombre}</td>
          <td>{d.sugerida ? <button className="text-oro-oscuro underline" onClick={() => guardar(d, String(d.sugerida))}>Usar {d.sugerida}</button> : "—"}</td>
          <td><input key={`${d.id}-${d.duracion}`} aria-label={`Días que dura ${d.nombre}`} className="w-20 rounded border px-2 py-1" inputMode="numeric" defaultValue={d.duracion ?? ""} onBlur={(e) => guardar(d, e.target.value.replace(/\D/g, ""))} /></td></tr>)}</tbody></table>
    </Tarjeta>
  );
}
