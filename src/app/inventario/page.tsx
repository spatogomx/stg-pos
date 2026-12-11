"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { fecha, errorTexto } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, inputCls, inputBase } from "@/components/ui";
import AbrirTester from "@/components/AbrirTester";
import { avisar } from "@/lib/avisar";

type Fila = { producto_id: number; cantidad: number; productos: { nombre: string; sku: string; proveedor: string | null; lleva_tester: boolean } };
type Tr = { id: number; enviado: string; origen: { nombre: string }; traspaso_items: { producto_id: number; enviado: number; productos: { nombre: string } }[] };

export default function Inventario() {
  const { ubicacion, ubicaciones, usuario } = useSesion();
  const [catalogo, setCatalogo] = useState<{ id: number; nombre: string }[]>([]);
  const [asignar, setAsignar] = useState("");
  const [filas, setFilas] = useState<Fila[]>([]);
  const [q, setQ] = useState("");
  const [modo, setModo] = useState<"merma" | "traspaso" | null>(null);
  const [prod, setProd] = useState("");
  const [cant, setCant] = useState("1");
  const tipoM = "merma";
  const [com, setCom] = useState("");
  const [destino, setDestino] = useState("");
  const [carrito, setCarrito] = useState<{ producto_id: number; nombre: string; cantidad: number }[]>([]);
  const [pendientes, setPendientes] = useState<Tr[]>([]);
  const [recibido, setRecibido] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);

  const cargar = useCallback(async () => {
    if (!ubicacion) return;
    const { data } = await supabase.from("inventario").select("producto_id,cantidad,productos(nombre,sku,proveedor,lleva_tester)").eq("ubicacion_id", ubicacion.id);
    setFilas(((data as unknown as Fila[]) || []).sort((a, b) => a.productos.nombre.localeCompare(b.productos.nombre)));
    const { data: tr } = await supabase.from("traspasos").select("id,enviado,origen:ubicaciones!traspasos_origen_id_fkey(nombre),traspaso_items(producto_id,enviado,productos(nombre))")
      .eq("destino_id", ubicacion.id).eq("estatus", "en_transito");
    setPendientes((tr as unknown as Tr[]) || []);
    const { data: cat } = await supabase.from("productos").select("id,nombre").eq("activo", true).order("nombre");
    setCatalogo(cat || []);
  }, [ubicacion]);
  useEffect(() => { cargar(); }, [cargar]);

  const vista = useMemo(() => filas.filter((f) => !q || f.productos.nombre.toLowerCase().includes(q.toLowerCase()) || f.productos.sku.includes(q)), [filas, q]);
  if (!ubicacion) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;
  const nombreProd = (id: string) => filas.find((f) => String(f.producto_id) === id)?.productos.nombre || "";

  const guardarMerma = async () => {
    setMsg(null);
    const { error } = await supabase.rpc("registrar_merma", { p_ubic: ubicacion.id, p_prod: Number(prod), p_cant: Number(cant), p_tipo: tipoM, p_com: com || null });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: "Registrado" }); setModo(null); setProd(""); setCant("1"); setCom(""); cargar();
  };
  const enviar = async () => {
    setMsg(null);
    const { data, error } = await supabase.rpc("enviar_traspaso", { p_origen: ubicacion.id, p_destino: Number(destino), p_items: carrito.map(({ producto_id, cantidad }) => ({ producto_id, cantidad })) });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: `Traspaso TR-${data} enviado` }); setModo(null); setCarrito([]); cargar();
  };
  const asignarProducto = async () => {
    const { error } = await supabase.from("inventario").upsert({ ubicacion_id: ubicacion.id, producto_id: Number(asignar), cantidad: 0 }, { onConflict: "ubicacion_id,producto_id", ignoreDuplicates: true });
    if (error) return setMsg({ t: "error", m: error.message });
    setMsg({ t: "ok", m: "Producto asignado a la sucursal" }); setAsignar(""); cargar();
  };
  const quitarProducto = async (f: Fila) => {
    if (f.cantidad !== 0) return setMsg({ t: "error", m: "Solo se puede quitar un producto con 0 piezas. Primero tráspasalo a otra sucursal." });
    const { error } = await supabase.from("inventario").delete().eq("ubicacion_id", ubicacion.id).eq("producto_id", f.producto_id);
    if (error) return setMsg({ t: "error", m: error.message });
    setMsg({ t: "ok", m: `${f.productos.nombre} ya no se vende en ${ubicacion.nombre}` }); cargar();
  };
  const recibir = async (t: Tr) => {
    const items = t.traspaso_items.map((i) => ({ producto_id: i.producto_id, cantidad: Number(recibido[`${t.id}-${i.producto_id}`] ?? i.enviado) }));
    const { error } = await supabase.rpc("recibir_traspaso", { p_id: t.id, p_items: items });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: `Traspaso TR-${t.id} recibido` }); avisar("traspaso", t.id); cargar();
  };

  return (
    <div className="space-y-4">
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      {pendientes.map((t) => (
        <Tarjeta key={t.id} titulo={`Traspaso por recibir · TR-${t.id} desde ${t.origen?.nombre}`}>
          <p className="mb-2 text-sm text-stone-500">Enviado {fecha(t.enviado)}. Cuenta lo que llegó y corrige si falta algo.</p>
          {t.traspaso_items.map((i) => (
            <div key={i.producto_id} className="flex items-center gap-2 py-1">
              <span className="flex-1">{i.productos.nombre}</span><span className="text-sm text-stone-500">enviado {i.enviado}</span>
              <input className="w-16 rounded border px-2 py-1" inputMode="numeric" value={recibido[`${t.id}-${i.producto_id}`] ?? String(i.enviado)}
                onChange={(e) => setRecibido({ ...recibido, [`${t.id}-${i.producto_id}`]: e.target.value.replace(/\D/g, "") })} />
            </div>
          ))}
          <Btn className="mt-2" onClick={() => recibir(t)}>Confirmar recepción</Btn>
        </Tarjeta>
      ))}
      <AbrirTester ubicacionId={ubicacion.id} onCambio={cargar}
        productos={filas.filter((f) => f.productos.lleva_tester).map((f) => ({ id: f.producto_id, nombre: f.productos.nombre, cantidad: f.cantidad }))} />
      <div className="flex gap-2">
        <Btn tipo="secundario" onClick={() => setModo(modo === "merma" ? null : "merma")}>Registrar merma</Btn>
        <Btn tipo="secundario" onClick={() => setModo(modo === "traspaso" ? null : "traspaso")}>Enviar traspaso</Btn>
      </div>
      {modo && (
        <Tarjeta titulo={modo === "merma" ? "Merma / daño" : "Nuevo traspaso"}>
          <div className="grid gap-2 sm:grid-cols-[1fr_100px]">
            <select className={inputCls} value={prod} onChange={(e) => setProd(e.target.value)}>
              <option value="">Producto…</option>
              {filas.map((f) => <option key={f.producto_id} value={f.producto_id}>{f.productos.nombre} ({f.cantidad})</option>)}
            </select>
            <input className={inputCls} inputMode="numeric" value={cant} onChange={(e) => setCant(e.target.value.replace(/\D/g, ""))} />
          </div>
          {modo === "merma" ? (
            <div className="mt-2 space-y-2">
              
              <input className={inputCls} placeholder="Comentario" value={com} onChange={(e) => setCom(e.target.value)} />
              <Btn onClick={guardarMerma} disabled={!prod || !(Number(cant) > 0)}>Guardar</Btn>
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              <Btn tipo="secundario" disabled={!prod || !(Number(cant) > 0)} onClick={() => { setCarrito([...carrito.filter((c) => c.producto_id !== Number(prod)), { producto_id: Number(prod), nombre: nombreProd(prod), cantidad: Number(cant) }]); setProd(""); setCant("1"); }}>Agregar</Btn>
              {carrito.map((c) => <div key={c.producto_id} className="flex justify-between text-sm"><span>{c.cantidad} × {c.nombre}</span><button className="text-red-600" onClick={() => setCarrito(carrito.filter((x) => x.producto_id !== c.producto_id))}>✕</button></div>)}
              <select className={inputCls} value={destino} onChange={(e) => setDestino(e.target.value)}>
                <option value="">Enviar a…</option>
                {ubicaciones.filter((u) => u.id !== ubicacion.id).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
              </select>
              <Btn onClick={enviar} disabled={!destino || carrito.length === 0}>Enviar traspaso</Btn>
            </div>
          )}
        </Tarjeta>
      )}
      {usuario?.rol === "admin" && (
        <Tarjeta titulo="Mercancía de esta sucursal">
          <p className="mb-2 text-sm text-stone-500">En Vender solo aparecen los productos asignados a {ubicacion.nombre}.</p>
          <div className="flex gap-2">
            <select className={inputCls} value={asignar} onChange={(e) => setAsignar(e.target.value)}>
              <option value="">Asignar un producto…</option>
              {catalogo.filter((c) => !filas.some((f) => f.producto_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            <Btn onClick={asignarProducto} disabled={!asignar}>Asignar</Btn>
          </div>
        </Tarjeta>
      )}
      <Tarjeta titulo={`Existencias · ${ubicacion.nombre}`} accion={<input className={inputBase + " w-56"} placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />}>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-stone-500"><th>Producto</th><th>SKU</th><th>Marca</th><th className="text-right">Piezas</th></tr></thead>
          <tbody>{vista.map((f) => (
            <tr key={f.producto_id} className="border-t"><td className="py-1">{f.productos.nombre}</td><td>{f.productos.sku}</td><td>{f.productos.proveedor}</td>
              <td className={`text-right font-medium ${f.cantidad < 0 ? "text-[#7a2e22]" : ""}`}>{f.cantidad}</td>
              {usuario?.rol === "admin" && <td className="text-right"><button className="text-xs text-stone-400 hover:text-[#7a2e22]" onClick={() => quitarProducto(f)}>Quitar</button></td>}</tr>
          ))}</tbody>
        </table>
      </Tarjeta>
    </div>
  );
}
