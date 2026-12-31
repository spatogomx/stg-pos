"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { $, METODOS, errorTexto, nuevaClave, terminalGuardada } from "@/lib/fmt";
import { Btn, inputCls } from "./ui";
import TarjetaCobro from "./TarjetaCobro";
import { useAutorizacion, EstadoAutorizacion } from "./PedirAutorizacion";

type Info = { codigo: string; estatus: string; activa: boolean; a_tiempo: boolean; politica: { dias: number; reembolso: boolean }; cambio_de: string | null;
  cambios: { id: number; codigo: string; total: number }[]; items: { id: number; nombre: string; precio: number; disponible: number }[] };
type Prod = { id: number; nombre: string; precio_lista: number };
const FORMAS = ["efectivo", "tarjeta_credito", "tarjeta_debito", "transferencia"];
const plazo = (d: number) => (d === 1 ? "24 horas" : `${d} días`);

// Cambio de producto o devolución de una parte: qué regresa → qué se lleva → se cobra solo la diferencia
export default function CambioProducto({ ventaId, onHecho }: { ventaId: number; onHecho: () => void }) {
  const { usuario, ubicacion } = useSesion();
  const [info, setInfo] = useState<Info | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [reg, setReg] = useState<Record<number, { cantidad: number; estado: string }>>({});
  const [prods, setProds] = useState<Prod[]>([]);
  const [q, setQ] = useState("");
  const [nuevos, setNuevos] = useState<{ p: Prod; cantidad: number; precio: string }[]>([]);
  const [motivo, setMotivo] = useState("");
  const [pago, setPago] = useState({ metodo: "tarjeta_credito", ultimos4: "", terminal: terminalGuardada(), msi: 0 });
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState<{ id: number; codigo: string; total: number } | null>(null);
  const clave = useRef("");
  const { aut, pedir, limpiar } = useAutorizacion();
  useEffect(() => { supabase.rpc("cambio_info", { p_venta: ventaId }).then(({ data }) => setInfo(data as Info)); }, [ventaId]);
  useEffect(() => {
    if (!abierto || !ubicacion) return;
    (async () => {
      const [{ data: ps }, { data: inv }] = await Promise.all([supabase.from("productos").select("id,nombre,precio_lista").eq("activo", true).eq("es_paquete", false).order("nombre"),
        supabase.from("inventario").select("producto_id").eq("ubicacion_id", ubicacion.id)]);
      const aqui = new Set((inv || []).map((i) => i.producto_id)); setProds(((ps as Prod[]) || []).filter((p) => aqui.has(p.id)));
    })();
  }, [abierto, ubicacion]);
  const hallados = useMemo(() => { const s = q.trim().toLowerCase(); return s.length < 2 ? [] : prods.filter((p) => p.nombre.toLowerCase().includes(s)).slice(0, 6); }, [q, prods]);

  if (!info) return null;
  const historial = (info.cambio_de || info.cambios.length > 0) && (
    <div className="rounded-lg bg-crema px-3 py-2 text-xs">{info.cambio_de ? <>Es el cambio de la venta <b className="font-mono">{info.cambio_de}</b></> : <>Con cambio: {info.cambios.map((c) => <span key={c.id} className="mr-2"><b className="font-mono">{c.codigo}</b> ({$(c.total)})</span>)}</>}</div>);
  if (listo) return (
    <div className="space-y-2 rounded-xl border border-oro bg-crema/60 p-3">
      <b>Cambio registrado: <span className="font-mono">{listo.codigo}</span></b>
      <div>{listo.total > 0 ? `Se cobró ${$(listo.total)} de diferencia.` : listo.total < 0 ? `Entrega ${$(-listo.total)} a la clienta.` : "Sin diferencia por cobrar."}</div>
      <div className="flex gap-2"><a className="rounded-lg border border-linea bg-white px-3 py-1.5 text-xs" href={`/recibo/${listo.id}?imprimir=1`} target="_blank" rel="noreferrer">Imprimir recibo del cambio</a>
        <button className="rounded-lg border border-linea bg-white px-3 py-1.5 text-xs" onClick={onHecho}>Terminar</button></div>
    </div>);
  if (!info.activa || info.estatus !== "liquidada" || !info.items.some((i) => i.disponible > 0)) return historial || null;
  const esAdmin = usuario?.rol === "admin", directo = esAdmin || usuario?.rol === "gerente" || usuario?.rol === "operaciones";
  if (!abierto) return <div className="space-y-2">{historial}<button className="text-xs text-oro-oscuro underline" onClick={() => setAbierto(true)}>Cambio o devolución de producto</button></div>;

  const devueltos = Object.entries(reg).filter(([, r]) => r.cantidad > 0).map(([id, r]) => ({ item_id: Number(id), cantidad: r.cantidad, estado: r.estado }));
  const items = nuevos.map((n) => ({ producto_id: n.p.id, cantidad: n.cantidad, precio_unitario: Number(n.precio) || 0 }));
  const regresa = devueltos.reduce((s, d) => s + d.cantidad * Number(info.items.find((i) => i.id === d.item_id)!.precio), 0);
  const dif = Math.round((items.reduce((s, i) => s + i.cantidad * i.precio_unitario, 0) - regresa) * 100) / 100;
  const cuerpo = { venta_id: ventaId, ubicacion_id: ubicacion?.id, motivo: motivo.trim(), devueltos, nuevos: items };
  const falta = [!ubicacion && "elegir la sucursal en Inicio", !devueltos.length && "elegir qué regresa", devueltos.some((d) => !d.estado) && "decir cómo regresa", motivo.trim().length < 5 && "escribir el motivo",
    dif > 0 && pago.metodo.startsWith("tarjeta") && (!pago.terminal || pago.ultimos4.length !== 4) && "terminal y últimos 4 de la tarjeta",
    dif < 0 && !info.politica.reembolso && !esAdmin && !aut && "elegir producto de igual o mayor valor (regresar dinero solo lo autoriza administración)"].filter(Boolean);
  const guardar = async () => {
    setError(""); setEnviando(true); if (!clave.current) clave.current = nuevaClave();
    const { data, error } = await supabase.rpc("registrar_cambio", { p: { ...cuerpo, clave: clave.current, autorizacion_id: aut?.id ?? null,
      pagos: dif > 0 ? [{ metodo: pago.metodo, monto: dif, ultimos4: pago.ultimos4, terminal: pago.metodo.startsWith("tarjeta") ? pago.terminal : null, msi: pago.msi }] : [],
      reembolso_metodo: dif < 0 ? pago.metodo : null, reembolso_terminal: pago.terminal } });
    setEnviando(false);
    if (error) return setError(/fetch|network/i.test(error.message) ? "Se cortó el internet. Vuelve a tocar el botón: no se duplica." : errorTexto(error));
    clave.current = ""; limpiar(); setListo(data as { id: number; codigo: string; total: number });
  };
  const bloqueado = !!aut && aut.estatus !== "rechazada";
  return (
    <div className="space-y-3 rounded-xl border border-oro/60 p-3">
      <div className="flex justify-between"><b>Cambio o devolución · {info.codigo}</b><button className="text-xs underline" onClick={() => { setAbierto(false); limpiar(); }}>Cerrar</button></div>
      {!info.a_tiempo && <p className="rounded-lg bg-[#f6e7e3] px-3 py-2 text-xs text-[#7a2e22]">Ya pasó el plazo de {plazo(info.politica.dias)}. Solo administración puede autorizarlo.</p>}
      <fieldset disabled={bloqueado} className="space-y-3">
        <div><div className="mb-1 font-medium">1. ¿Qué regresa?</div>
          {info.items.filter((i) => i.disponible > 0).map((i) => { const r = reg[i.id] || { cantidad: 0, estado: "" }; return (
            <div key={i.id} className="border-t border-crema py-1.5">
              <div className="flex items-center gap-2"><span className="flex-1">{i.nombre} · {$(i.precio)}</span>
                <select aria-label={`Piezas de ${i.nombre} que regresan`} className="rounded border px-2 py-1" value={r.cantidad} onChange={(e) => setReg({ ...reg, [i.id]: { ...r, cantidad: Number(e.target.value) } })}>
                  {Array.from({ length: i.disponible + 1 }, (_, n) => <option key={n} value={n}>{n === 0 ? "No regresa" : `${n} pz`}</option>)}</select></div>
              {r.cantidad > 0 && <div className="mt-1 flex flex-wrap gap-1.5">{[["bueno", "Sellado, se puede vender"], ["danado", "Abierto o dañado"]].map(([k, t]) => (
                <button key={k} type="button" onClick={() => setReg({ ...reg, [i.id]: { ...r, estado: k } })} className={`rounded-full px-3 py-1 text-xs ${r.estado === k ? "bg-carbon text-oro-claro" : "border border-linea bg-white"}`}>{t}</button>))}</div>}
            </div>); })}</div>
        <div><div className="mb-1 font-medium">2. ¿Qué se lleva?</div>
          <input className={inputCls} placeholder="Busca el producto nuevo" value={q} onChange={(e) => setQ(e.target.value)} />
          {hallados.map((p) => <button key={p.id} type="button" className="block w-full border-b border-crema px-2 py-1.5 text-left hover:bg-crema" onClick={() => { setNuevos((n) => n.some((x) => x.p.id === p.id) ? n.map((x) => x.p.id === p.id ? { ...x, cantidad: x.cantidad + 1 } : x) : [...n, { p, cantidad: 1, precio: String(p.precio_lista) }]); setQ(""); }}>{p.nombre} · {$(p.precio_lista)}</button>)}
          {nuevos.map((n, k) => (
            <div key={n.p.id} className="mt-1 flex items-center gap-2"><span className="flex-1">{n.p.nombre}</span>
              <input aria-label="Cantidad" className="w-12 rounded border px-1 py-1 text-center" inputMode="numeric" value={n.cantidad} onChange={(e) => setNuevos(nuevos.map((x, j) => j === k ? { ...x, cantidad: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) } : x))} />
              <input aria-label="Precio" className="w-24 rounded border px-2 py-1" inputMode="decimal" value={n.precio} onChange={(e) => setNuevos(nuevos.map((x, j) => j === k ? { ...x, precio: e.target.value } : x))} />
              <button type="button" aria-label="Quitar" onClick={() => setNuevos(nuevos.filter((_, j) => j !== k))}>✕</button></div>))}</div>
        <textarea className={inputCls} rows={2} placeholder="Motivo del cambio (obligatorio)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </fieldset>
      {devueltos.length > 0 && <div className="rounded-lg bg-crema px-3 py-2"><b>{dif > 0 ? `3. La clienta paga ${$(dif)}` : dif < 0 ? `3. Se le regresan ${$(-dif)}` : "Sin diferencia"}</b>
        {dif !== 0 && <div className="mt-2"><select aria-label="Forma de pago" className="w-full rounded border bg-white px-2 py-1" value={pago.metodo} onChange={(e) => setPago({ ...pago, metodo: e.target.value })}>{FORMAS.map((m) => <option key={m} value={m}>{METODOS[m]}</option>)}</select>
          <TarjetaCobro metodo={pago.metodo} terminal={pago.terminal} msi={pago.msi} onCambio={(terminal, msi) => setPago({ ...pago, terminal, msi })} />
          {dif > 0 && pago.metodo.startsWith("tarjeta") && <input className="mt-2 w-full rounded border px-2 py-1" inputMode="numeric" maxLength={4} placeholder="Últimos 4 dígitos" value={pago.ultimos4} onChange={(e) => setPago({ ...pago, ultimos4: e.target.value.replace(/\D/g, "") })} />}</div>}</div>}
      {falta.length > 0 && <p className="text-xs text-[#7a2e22]">Falta: {falta.join(" · ")}</p>}
      {error && <p className="text-sm text-[#7a2e22]">{error}</p>}
      {aut && <EstadoAutorizacion aut={aut} onOtra={limpiar} />}
      {directo || aut?.estatus === "aprobada" ? <Btn disabled={falta.length > 0 || enviando} onClick={guardar}>{enviando ? "Guardando…" : "Registrar cambio"}</Btn>
        : !aut && <Btn disabled={falta.some((f) => f !== falta.find((x) => String(x).startsWith("elegir producto de igual")))} onClick={async () => {
          try { await pedir("cambio", ubicacion!.id, { ...cuerpo, codigo: info.codigo, diferencia: dif, regresa: devueltos.map((d) => `${d.cantidad} × ${info.items.find((i) => i.id === d.item_id)!.nombre} (${d.estado === "bueno" ? "sellado" : "abierto o dañado"})`), lleva: nuevos.map((n) => `${n.cantidad} × ${n.p.nombre} a ${$(Number(n.precio))}`) }); } catch (e) { setError(errorTexto(e)); }
        }}>Pedir autorización</Btn>}
    </div>
  );
}
