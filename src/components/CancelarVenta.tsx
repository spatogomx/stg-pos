"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { $, errorTexto } from "@/lib/fmt";
import { Btn, inputCls } from "./ui";
import { useAutorizacion, EstadoAutorizacion } from "./PedirAutorizacion";

// Cancela una venta del día: regresa la mercancía y registra el reembolso. Asesores necesitan autorización del gerente.
export default function CancelarVenta({ ventaId, codigo, total, onHecho }: { ventaId: number; codigo: string; total: number; onHecho: () => void }) {
  const { usuario } = useSesion();
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [info, setInfo] = useState<{ ubicacion_id: number; masterpos_id: number | null; estatus: string } | null>(null);
  const [error, setError] = useState("");
  const { aut, pedir, limpiar } = useAutorizacion();
  const esGerente = usuario?.rol === "admin" || usuario?.rol === "gerente";
  useEffect(() => {
    supabase.from("ventas").select("ubicacion_id,masterpos_id,estatus").eq("id", ventaId).single().then(({ data }) => setInfo(data));
  }, [ventaId]);
  if (!info || info.masterpos_id || info.estatus === "cancelada") return null;

  const cancelar = async (autId?: number) => {
    setError("");
    const { error } = await supabase.rpc("cancelar_venta", { p_venta: ventaId, p_motivo: motivo, p_autorizacion: autId ?? null });
    if (error) return setError(errorTexto(error));
    setAbierto(false); limpiar(); onHecho();
  };
  if (!abierto) return <button className="text-xs text-[#7a2e22] underline" onClick={() => setAbierto(true)}>Cancelar esta venta</button>;
  return (
    <div className="space-y-2 rounded-xl border border-[#7a2e22]/30 p-3">
      <div className="text-sm font-medium text-[#7a2e22]">Cancelar {codigo} · {$(total)}</div>
      <p className="text-xs text-stone-500">La mercancía regresa al inventario y se registra el reembolso con el mismo método de pago. Solo ventas del día.</p>
      <textarea className={inputCls} rows={2} placeholder="Motivo de la cancelación (obligatorio)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      {error && <p className="text-sm text-[#7a2e22]">{error}</p>}
      {esGerente ? (
        <div className="flex gap-2"><Btn tipo="peligro" disabled={motivo.trim().length < 5} onClick={() => cancelar()}>Cancelar venta</Btn><Btn tipo="secundario" onClick={() => setAbierto(false)}>No</Btn></div>
      ) : !aut ? (
        <div className="flex gap-2">
          <Btn tipo="peligro" disabled={motivo.trim().length < 5} onClick={async () => {
            try { await pedir("cancelacion", info.ubicacion_id, { venta_id: ventaId, codigo, total, motivo: motivo.trim() }); } catch (e) { setError(errorTexto(e as never)); }
          }}>Pedir autorización para cancelar</Btn>
          <Btn tipo="secundario" onClick={() => setAbierto(false)}>No</Btn></div>
      ) : (
        <div className="space-y-2">
          <EstadoAutorizacion aut={aut} onOtra={limpiar} />
          {aut.estatus === "aprobada" && <Btn tipo="peligro" onClick={() => cancelar(aut.id)}>Confirmar cancelación</Btn>}
        </div>
      )}
    </div>
  );
}
