"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { $, fecha, errorTexto } from "@/lib/fmt";
import { Tarjeta, Aviso, Btn, inputCls } from "@/components/ui";

type A = { id: number; creada: string; tipo: string; estatus: string; detalle: Record<string, unknown>; nota: string | null; resuelta: string | null;
  ubicaciones: { nombre: string } | null; sol: { nombre: string } | null; res: { nombre: string } | null };

export default function Autorizaciones() {
  const { usuario } = useSesion();
  const [lista, setLista] = useState<A[]>([]);
  const [notas, setNotas] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState("");
  const cargar = useCallback(async () => {
    const { data } = await supabase.from("autorizaciones")
      .select("id,creada,tipo,estatus,detalle,nota,resuelta,ubicaciones(nombre),sol:solicitado_por(nombre),res:resuelto_por(nombre)")
      .order("creada", { ascending: false }).limit(40);
    setLista((data as unknown as A[]) || []);
  }, []);
  useEffect(() => { cargar(); const t = setInterval(cargar, 5000); return () => clearInterval(t); }, [cargar]);

  if (!usuario || !["admin", "gerente"].includes(usuario.rol)) return <Aviso tipo="info">Las autorizaciones las dan gerentes y administración.</Aviso>;

  const esAdmin = usuario.rol === "admin";
  const resolver = async (id: number, aprobar: boolean, motivo = "descuento") => {
    if (motivo === "reposicion" && !(notas[id] || "").trim()) return setMsg("Escribe en la nota el motivo de la reposición, garantía o cortesía.");
    const { error } = await supabase.rpc("resolver_autorizacion", { p_id: id, p_aprobar: aprobar, p_nota: notas[id] || null, ...(motivo === "reposicion" ? { p_motivo: motivo } : {}) });
    setMsg(error ? errorTexto(error) : aprobar ? "Autorizado" : "Rechazado"); cargar();
  };
  const pend = lista.filter((a) => a.estatus === "pendiente"), resueltas = lista.filter((a) => a.estatus !== "pendiente");
  const Detalle = ({ a }: { a: A }) => {
    const d = a.detalle as { total?: number; minimo?: number; diferencia?: number; productos?: string[]; comentarios?: string; codigo?: string; motivo?: string };
    const dc = a.detalle as { codigo?: string; motivo?: string; regresa?: string[]; lleva?: string[]; diferencia?: number };
    if (a.tipo === "cambio") return (
      <div className="text-sm"><div><b>Cambio de producto</b> {dc.codigo} · {Number(dc.diferencia) > 0 ? `paga ${$(dc.diferencia)} de diferencia` : Number(dc.diferencia) < 0 ? <span className="text-[#7a2e22]">se le regresan {$(Math.abs(Number(dc.diferencia)))}</span> : "sin diferencia"}</div>
        {dc.regresa?.map((p) => <div key={"r" + p} className="text-xs text-stone-600">Regresa: {p}</div>)}{dc.lleva?.map((p) => <div key={"l" + p} className="text-xs text-stone-600">Se lleva: {p}</div>)}
        {dc.motivo && <div className="mt-1 text-xs italic text-stone-600">“{dc.motivo}”</div>}</div>);
    return a.tipo === "bajo_minimo" ? (
      <div className="text-sm"><div><b>Venta abajo del mínimo</b> · Total {$(d.total)} · Mínimo {$(d.minimo)} · <span className="text-[#7a2e22]">−{$(d.diferencia)}</span></div>
        {d.productos?.map((p) => <div key={p} className="text-xs text-stone-600">{p}</div>)}
        {d.comentarios && <div className="mt-1 text-xs italic text-stone-600">“{d.comentarios}”</div>}</div>
    ) : (
      <div className="text-sm"><div><b>Cancelar venta</b> {d.codigo} · {$(d.total)}</div>{d.motivo && <div className="mt-1 text-xs italic text-stone-600">“{d.motivo}”</div>}</div>
    );
  };

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">Autorizaciones</h1>
      {msg && <Aviso tipo="ok">{msg}</Aviso>}
      <Tarjeta titulo={`Pendientes (${pend.length})`}>
        {pend.length === 0 && <p className="py-4 text-center text-sm text-stone-500">No hay solicitudes pendientes.</p>}
        <div className="space-y-3">{pend.map((a) => (
          <div key={a.id} className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
            <div className="mb-1 text-xs text-stone-500">{a.ubicaciones?.nombre} · {a.sol?.nombre} · {fecha(a.creada)}</div>
            <Detalle a={a} />
            <input className={inputCls + " mt-2"} placeholder="Nota (opcional)" value={notas[a.id] || ""} onChange={(e) => setNotas({ ...notas, [a.id]: e.target.value })} />
            <div className="mt-2 flex flex-wrap gap-2">
              <Btn onClick={() => resolver(a.id, true)}>{a.tipo === "bajo_minimo" ? "Autorizar descuento para cerrar la venta" : "Autorizar"}</Btn>
              {a.tipo === "bajo_minimo" && esAdmin && <Btn tipo="secundario" onClick={() => resolver(a.id, true, "reposicion")}>Autorizar como reposición, garantía o cortesía</Btn>}
              <Btn tipo="peligro" onClick={() => resolver(a.id, false)}>Rechazar</Btn></div>
            {a.tipo === "bajo_minimo" && <p className="mt-1 text-xs text-stone-500">El descuento se resta de la comisión del asesor. {esAdmin ? "Reposición, garantía o cortesía no descuenta (escribe el motivo en la nota)." : "Si es una reposición o garantía, pide que la autorice Tom o Yuval."}</p>}
          </div>))}</div>
      </Tarjeta>
      <Tarjeta titulo="Recientes">
        <div className="divide-y">{resueltas.map((a) => (
          <div key={a.id} className="py-2">
            <div className="flex justify-between text-xs text-stone-500"><span>{a.ubicaciones?.nombre} · pidió {a.sol?.nombre} · {fecha(a.creada)}</span>
              <span className={a.estatus === "aprobada" ? "text-emerald-700" : "text-red-700"}>{a.estatus === "aprobada" ? "Autorizó" : "Rechazó"} {a.res?.nombre}</span></div>
            <Detalle a={a} />{a.estatus === "aprobada" && a.tipo === "bajo_minimo" && <div className="text-xs text-stone-600">{(a.detalle as { motivo_tipo?: string }).motivo_tipo === "reposicion" ? "Reposición, garantía o cortesía (no descuenta comisión)" : "Descuento para cerrar la venta (descuenta comisión)"}</div>}
            {a.nota && <div className="text-xs text-stone-500">Nota: {a.nota}</div>}
          </div>))}</div>
      </Tarjeta>
    </div>
  );
}
