"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { piezasApartadas } from "@/lib/apartadas";
import { errorTexto } from "@/lib/fmt";
import Link from "next/link";
import { Btn, Tarjeta, Aviso, inputCls, inputBase } from "@/components/ui";
import AbrirTester from "@/components/AbrirTester";
import DiferenciasConteo from "@/components/DiferenciasConteo";

type Mov = { fecha: string; tipo: string; cambio: number; antes: number; despues: number; referencia: string | null; comentario: string | null; usuarios: { nombre: string } | null };
const TIPO_MOV: Record<string, string> = { venta: "Venta", devolucion: "Devolución", cancelacion: "Cancelación", traspaso_salida: "Traspaso enviado", traspaso_entrada: "Traspaso recibido",
  pedido_entrada: "Pedido recibido", merma: "Merma", tester: "Tester abierto", conteo_ajuste: "Ajuste por conteo", ajuste_manual: "Ajuste manual" };
type Fila = { producto_id: number; cantidad: number; productos: { nombre: string; sku: string; proveedor: string | null; lleva_tester: boolean } };

export default function Inventario() {
  const { ubicacion, usuario } = useSesion();
  const [catalogo, setCatalogo] = useState<{ id: number; nombre: string }[]>([]);
  const [asignar, setAsignar] = useState("");
  const [filas, setFilas] = useState<Fila[]>([]);
  const [q, setQ] = useState("");
  const [apart, setApart] = useState<Record<number, number>>({}); // siguen en la tienda, pero ya no se pueden vender
  const puedeAsignar = !!usuario?.asigna_mercancia;
  const [pendientes, setPendientes] = useState(0);
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);
  // Mermas y daños: producto roto, caducado o perdido (como "Demos/Daños" de MasterPOS)
  const puedeMerma = ["admin", "gerente", "operaciones", "logistica"].includes(usuario?.rol || "");
  const [merma, setMerma] = useState<{ id: number; n: string; motivo: string; nota: string } | null>(null);
  // Historial del producto (como el "Tracker" de MasterPOS): cada movimiento con antes → después y quién lo hizo
  const [hist, setHist] = useState<{ id: number; filas: Mov[] | null } | null>(null);
  const verHistorial = async (prod: number) => {
    if (hist?.id === prod) return setHist(null);
    setHist({ id: prod, filas: null });
    const { data } = await supabase.from("movimientos_inventario").select("fecha,tipo,cambio,antes,despues,referencia,comentario,usuarios(nombre)")
      .eq("ubicacion_id", ubicacion!.id).eq("producto_id", prod).order("fecha", { ascending: false }).limit(40);
    setHist({ id: prod, filas: (data as unknown as Mov[]) || [] });
  };

  const cargar = useCallback(async () => {
    if (!ubicacion) return;
    const { data } = await supabase.from("inventario").select("producto_id,cantidad,productos(nombre,sku,proveedor,lleva_tester)").eq("ubicacion_id", ubicacion.id);
    setFilas(((data as unknown as Fila[]) || []).filter((f) => f.productos).sort((a, b) => a.productos.nombre.localeCompare(b.productos.nombre)));
    setApart(await piezasApartadas(ubicacion.id));
    const { count } = await supabase.from("traspasos").select("id", { count: "exact", head: true }).eq("destino_id", ubicacion.id).eq("estatus", "en_transito");
    setPendientes(count || 0);
    const { data: cat } = await supabase.from("productos").select("id,nombre").eq("activo", true).order("nombre");
    setCatalogo(cat || []);
  }, [ubicacion]);
  useEffect(() => { cargar(); }, [cargar]);

  const vista = useMemo(() => filas.filter((f) => !q || f.productos.nombre.toLowerCase().includes(q.toLowerCase()) || f.productos.sku.includes(q)), [filas, q]);
  if (!ubicacion) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;

  const asignarProducto = async () => {
    const { error } = await supabase.rpc("asignar_producto", { p_ubic: ubicacion.id, p_prod: Number(asignar) });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: "Producto asignado a la sucursal" }); setAsignar(""); cargar();
  };
  const quitarProducto = async (f: Fila) => {
    if (f.cantidad !== 0) return setMsg({ t: "error", m: "Solo se puede quitar un producto con 0 piezas. Primero tráspasalo a otra sucursal." });
    const { error } = await supabase.rpc("quitar_producto", { p_ubic: ubicacion.id, p_prod: f.producto_id });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: `${f.productos.nombre} ya no se vende en ${ubicacion.nombre}` }); cargar();
  };
  const guardarMerma = async (f: Fila) => {
    if (!merma) return;
    const n = Number(merma.n);
    if (!n || n < 1) return setMsg({ t: "error", m: "Escribe cuántas piezas." });
    if (n > f.cantidad) return setMsg({ t: "error", m: `Solo hay ${f.cantidad} piezas de ${f.productos.nombre}.` });
    if (!merma.motivo) return setMsg({ t: "error", m: "Elige el motivo." });
    if (merma.nota.trim().length < 5) return setMsg({ t: "error", m: "Explica brevemente qué pasó (para que quede en la bitácora)." });
    const { error } = await supabase.rpc("registrar_merma", { p_ubic: ubicacion.id, p_prod: f.producto_id, p_cant: n, p_tipo: "merma", p_com: `${merma.motivo}: ${merma.nota.trim()}` });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: `Merma registrada: ${n} de ${f.productos.nombre}. Ya se descontó del inventario.` }); setMerma(null); cargar();
  };
  // Los asesores solo ven testers
  if (usuario?.rol === "asesor") return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">Testers · {ubicacion.nombre}</h1>
      <AbrirTester ubicacionId={ubicacion.id} onCambio={cargar}
        productos={filas.filter((f) => f.productos.lleva_tester).map((f) => ({ id: f.producto_id, nombre: f.productos.nombre, cantidad: f.cantidad }))} />
    </div>
  );

  return (
    <div className="space-y-4">
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      <Tarjeta titulo="Traspasos">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{pendientes > 0 ? <b className="text-[#7a2e22]">{pendientes === 1 ? "Hay 1 traspaso por recibir" : `Hay ${pendientes} traspasos por recibir`}</b> : "No hay traspasos por recibir."}</span>
          <Link href="/traspasos" className="rounded-xl bg-carbon px-4 py-2 text-oro-claro">Ir a traspasos</Link>
        </div>
      </Tarjeta>
      {puedeAsignar && <DiferenciasConteo ubicacionId={ubicacion.id} onCambio={cargar} />}
      <AbrirTester ubicacionId={ubicacion.id} onCambio={cargar}
        productos={filas.filter((f) => f.productos.lleva_tester).map((f) => ({ id: f.producto_id, nombre: f.productos.nombre, cantidad: f.cantidad }))} />
      {puedeAsignar && (
        <Tarjeta titulo="Mercancía de esta sucursal">
          <p className="mb-2 text-sm text-stone-500">En Vender solo aparecen los productos asignados a {ubicacion.nombre}. Solo Tom, Yuval y Gustavo asignan mercancía.</p>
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
          <tbody>{vista.map((f) => (<Fragment key={f.producto_id}>
            <tr className="border-t"><td className="py-1">{puedeMerma ? <button className="text-left underline decoration-linea underline-offset-2 hover:decoration-oro" title="Ver historial de movimientos" onClick={() => verHistorial(f.producto_id)}>{f.productos.nombre}</button> : f.productos.nombre}</td><td>{f.productos.sku}</td><td>{f.productos.proveedor}</td>
              <td className={`text-right font-medium ${f.cantidad < 0 ? "text-[#7a2e22]" : ""}`}>{f.cantidad}{apart[f.producto_id] ? <span className="block text-[11px] font-normal text-stone-500">+ {apart[f.producto_id]} en apartado</span> : null}</td>
              {puedeMerma && <td className="text-right"><button className="text-xs text-stone-500 underline" onClick={() => setMerma(merma?.id === f.producto_id ? null : { id: f.producto_id, n: "1", motivo: "", nota: "" })}>Merma</button></td>}
              {puedeAsignar && <td className="text-right"><button className="text-xs text-stone-400 hover:text-[#7a2e22]" onClick={() => quitarProducto(f)}>Quitar</button></td>}</tr>
            {hist?.id === f.producto_id && <tr><td colSpan={6} className="bg-marfil p-3">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-stone-500">Últimos movimientos en {ubicacion.nombre}</div>
              {!hist.filas ? <p className="text-sm text-stone-500">Cargando…</p> : hist.filas.length === 0 ? <p className="text-sm text-stone-500">Sin movimientos registrados.</p> :
                <table className="w-full text-xs"><thead><tr className="text-left text-stone-500"><th>Fecha</th><th>Movimiento</th><th className="text-right">Cambio</th><th className="text-right">Antes → después</th><th>Quién</th><th>Referencia / comentario</th></tr></thead>
                  <tbody>{hist.filas.map((m, i) => <tr key={i} className="border-t border-crema">
                    <td className="py-1 whitespace-nowrap">{new Date(m.fecha).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td>
                    <td>{TIPO_MOV[m.tipo] || m.tipo}</td><td className={`text-right font-medium ${m.cambio < 0 ? "text-[#7a2e22]" : "text-[#1f7a4d]"}`}>{m.cambio > 0 ? "+" : ""}{m.cambio}</td>
                    <td className="text-right tabular-nums">{m.antes} → {m.despues}</td><td>{m.usuarios?.nombre || "Sistema"}</td><td className="text-stone-600">{[m.referencia, m.comentario].filter(Boolean).join(" · ")}</td></tr>)}</tbody></table>}
            </td></tr>}
            {merma?.id === f.producto_id && <tr><td colSpan={6} className="bg-crema p-3">
              <div className="grid gap-2 sm:grid-cols-[6rem_12rem_1fr_auto] sm:items-end">
                <label className="text-xs text-stone-500">Piezas<input className={inputCls} inputMode="numeric" value={merma.n} onChange={(e) => setMerma({ ...merma, n: e.target.value.replace(/\D/g, "") })} /></label>
                <label className="text-xs text-stone-500">Motivo<select className={inputCls} value={merma.motivo} onChange={(e) => setMerma({ ...merma, motivo: e.target.value })}>
                  <option value="">Elige…</option>{["Dañado / roto", "Caducado", "Defecto de fábrica", "Se usó para demostración", "Faltante / extravío", "Otro"].map((m) => <option key={m}>{m}</option>)}</select></label>
                <label className="text-xs text-stone-500">¿Qué pasó?<input className={inputCls} value={merma.nota} onChange={(e) => setMerma({ ...merma, nota: e.target.value })} placeholder="Ej. se cayó y se rompió el frasco" /></label>
                <div className="flex gap-2"><Btn onClick={() => guardarMerma(f)}>Registrar</Btn><Btn tipo="secundario" onClick={() => setMerma(null)}>Cancelar</Btn></div>
              </div>
              <p className="mt-1 text-xs text-stone-500">Se descuenta del inventario y queda en la bitácora con tu nombre. Tom y Yuval la ven en el Tablero de Operaciones.</p>
            </td></tr>}
          </Fragment>))}</tbody>
        </table>
      </Tarjeta>
    </div>
  );
}
