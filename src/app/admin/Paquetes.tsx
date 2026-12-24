"use client";
import { useCallback, useEffect, useState } from "react";
import { costosProductos } from "@/lib/costos";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, inputCls, inputBase, Campo } from "@/components/ui";

type Prod = { id: number; sku: string; nombre: string; costo: number; precio_minimo: number; precio_lista: number; es_paquete: boolean; activo: boolean };
type Comp = { paquete_id: number; producto_id: number; cantidad: number };

export default function Paquetes() {
  const [ps, setPs] = useState<Prod[]>([]);
  const [comps, setComps] = useState<Comp[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [nuevo, setNuevo] = useState({ nombre: "", sku: "", precio_lista: "", precio_minimo: "" });
  const [agregar, setAgregar] = useState({ producto: "", cantidad: "1" });
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);

  const cargar = useCallback(async () => {
    const { data } = await supabase.from("productos").select("id,sku,nombre,precio_minimo,precio_lista,es_paquete,activo").order("nombre");
    const costos = await costosProductos();
    setPs(((data as unknown as Prod[]) || []).map((p) => ({ ...p, costo: costos.get(p.id) ?? 0 })));
    const { data: c } = await supabase.from("paquete_componentes").select("*");
    setComps((c as Comp[]) || []);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const paquetes = ps.filter((p) => p.es_paquete);
  const productos = ps.filter((p) => !p.es_paquete && p.activo);
  const paquete = paquetes.find((p) => p.id === sel);
  const mios = comps.filter((c) => c.paquete_id === sel);
  const costo = mios.reduce((s, c) => s + c.cantidad * Number(ps.find((p) => p.id === c.producto_id)?.costo || 0), 0);
  const listaSuelta = mios.reduce((s, c) => s + c.cantidad * Number(ps.find((p) => p.id === c.producto_id)?.precio_lista || 0), 0);

  const crear = async () => {
    setMsg(null);
    const sku = nuevo.sku.trim() || `PAQ-${Date.now().toString().slice(-6)}`;
    const { data, error } = await supabase.from("productos").insert({ nombre: nuevo.nombre.trim(), sku, es_paquete: true, lleva_tester: false,
      precio_lista: Number(nuevo.precio_lista), precio_minimo: Number(nuevo.precio_minimo), costo: 0 }).select("id").single();
    if (error) return setMsg({ t: "error", m: error.message });
    setNuevo({ nombre: "", sku: "", precio_lista: "", precio_minimo: "" }); await cargar(); setSel(data.id);
    setMsg({ t: "ok", m: "Paquete creado. Ahora agrégale sus productos." });
  };
  const agregarComp = async () => {
    const { error } = await supabase.from("paquete_componentes").upsert({ paquete_id: sel, producto_id: Number(agregar.producto), cantidad: Math.max(1, Number(agregar.cantidad) || 1) });
    if (error) return setMsg({ t: "error", m: error.message });
    setAgregar({ producto: "", cantidad: "1" }); cargar();
  };
  const quitarComp = async (pid: number) => { await supabase.from("paquete_componentes").delete().eq("paquete_id", sel).eq("producto_id", pid); cargar(); };
  const guardarPrecio = async (campo: "precio_lista" | "precio_minimo", v: string) => {
    const { error } = await supabase.from("productos").update({ [campo]: Number(v) }).eq("id", sel);
    setMsg(error ? { t: "error", m: error.message } : { t: "ok", m: "Precio guardado" }); cargar();
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <Tarjeta titulo="Paquetes">
        <ul className="mb-4 divide-y divide-crema">
          {paquetes.map((p) => (
            <li key={p.id}><button onClick={() => setSel(p.id)} className={`w-full px-2 py-2 text-left ${sel === p.id ? "bg-crema" : ""}`}>
              <div className="font-medium">{p.nombre}</div>
              <div className="text-xs text-stone-500">{comps.filter((c) => c.paquete_id === p.id).length} productos · lista {$(p.precio_lista)}</div>
            </button></li>))}
          {paquetes.length === 0 && <li className="py-3 text-sm text-stone-500">Aún no hay paquetes.</li>}
        </ul>
        <div className="space-y-2 border-t border-crema pt-3">
          <div className="text-xs font-medium uppercase tracking-wider text-stone-500">Nuevo paquete</div>
          <input className={inputCls} placeholder="Nombre (ej. Kit Rosa Negra)" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          <input className={inputCls} placeholder="SKU (opcional)" value={nuevo.sku} onChange={(e) => setNuevo({ ...nuevo, sku: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <input className={inputCls} placeholder="Precio lista" inputMode="decimal" value={nuevo.precio_lista} onChange={(e) => setNuevo({ ...nuevo, precio_lista: e.target.value })} />
            <input className={inputCls} placeholder="Precio mínimo" inputMode="decimal" value={nuevo.precio_minimo} onChange={(e) => setNuevo({ ...nuevo, precio_minimo: e.target.value })} />
          </div>
          <Btn className="w-full" onClick={crear} disabled={!nuevo.nombre || !(Number(nuevo.precio_lista) > 0) || !(Number(nuevo.precio_minimo) > 0)}>Crear paquete</Btn>
        </div>
      </Tarjeta>

      {paquete ? (
        <Tarjeta titulo={paquete.nombre}>
          {msg && <div className="mb-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            <Campo label="Precio de lista"><input key={`l${paquete.id}`} className={inputCls} defaultValue={paquete.precio_lista} onBlur={(e) => Number(e.target.value) !== Number(paquete.precio_lista) && guardarPrecio("precio_lista", e.target.value)} /></Campo>
            <Campo label="Precio mínimo"><input key={`m${paquete.id}`} className={inputCls} defaultValue={paquete.precio_minimo} onBlur={(e) => Number(e.target.value) !== Number(paquete.precio_minimo) && guardarPrecio("precio_minimo", e.target.value)} /></Campo>
            <div className="text-sm"><div className="text-xs uppercase tracking-wider text-stone-500">Costo del paquete</div><div className="mt-2 font-semibold">{$(costo)}</div></div>
            <div className="text-sm"><div className="text-xs uppercase tracking-wider text-stone-500">Por separado (lista)</div><div className="mt-2 font-semibold">{$(listaSuelta)}</div></div>
          </div>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-stone-500"><th>Producto incluido</th><th className="text-right">Cantidad</th><th className="text-right">Costo</th><th /></tr></thead>
            <tbody>{mios.map((c) => { const p = ps.find((x) => x.id === c.producto_id); return (
              <tr key={c.producto_id} className="border-t border-crema"><td className="py-1.5">{p?.nombre}</td><td className="text-right">{c.cantidad}</td>
                <td className="text-right">{$(c.cantidad * Number(p?.costo || 0))}</td>
                <td className="text-right"><button className="text-[#7a2e22]" onClick={() => quitarComp(c.producto_id)}>Quitar</button></td></tr>); })}
              {mios.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-stone-500">Agrega los productos que lleva este paquete</td></tr>}
            </tbody>
          </table>
          <div className="mt-3 flex gap-2">
            <select className={inputCls} value={agregar.producto} onChange={(e) => setAgregar({ ...agregar, producto: e.target.value })}>
              <option value="">Agregar producto…</option>{productos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
            <input className={inputBase + " w-24"} inputMode="numeric" value={agregar.cantidad} onChange={(e) => setAgregar({ ...agregar, cantidad: e.target.value.replace(/\D/g, "") })} />
            <Btn onClick={agregarComp} disabled={!agregar.producto}>Agregar</Btn>
          </div>
          <p className="mt-3 text-xs text-stone-500">Al venderse, el paquete descuenta del inventario de la sucursal cada producto incluido, por la cantidad indicada.</p>
        </Tarjeta>
      ) : <Tarjeta><p className="text-stone-500">Elige un paquete o crea uno nuevo.</p></Tarjeta>}
    </div>
  );
}
