"use client";
import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { $, errorTexto } from "@/lib/fmt";
import { Btn, inputCls } from "@/components/ui";

type Info = { exenta: boolean; motivo: string | null; masterpos: boolean;
  descuento: { bajo_minimo: number; minimo: number; msi: number | null; pct_msi: number; descuento: number } | null } | null;

// Solo Tom y Yuval: si esta venta descuenta de la comisión y marcarla como reposición, garantía o cortesía
export default function ComisionVenta({ ventaId, supabase }: { ventaId: number; supabase: SupabaseClient }) {
  const [i, setI] = useState<Info>(null); const [motivo, setMotivo] = useState(""); const [abrir, setAbrir] = useState(false); const [err, setErr] = useState("");
  const cargar = useCallback(async () => { const { data } = await supabase.rpc("comision_info", { p_venta: ventaId }); setI((data as Info) || null); }, [ventaId, supabase]);
  useEffect(() => { cargar(); }, [cargar]);
  if (!i || i.masterpos || (!i.exenta && !i.descuento)) return null;
  const marcar = async (exenta: boolean) => {
    setErr(""); const { error } = await supabase.rpc("marcar_comision_exenta", { p_venta: ventaId, p_exenta: exenta, p_motivo: motivo });
    if (error) return setErr(errorTexto(error)); setAbrir(false); setMotivo(""); cargar();
  };
  return (
    <div className="rounded-xl border border-linea bg-crema/50 p-3">
      <div className="font-medium">Comisión</div>
      {i.exenta ? <>
        <div className="text-[#3d6b4f]">No descuenta de la comisión: reposición, garantía o cortesía.</div>
        {i.motivo && <div className="text-stone-600">Motivo: {i.motivo}</div>}
        <button className="mt-1 text-xs text-stone-500 underline" onClick={() => marcar(false)}>Volver a descontar</button>
      </> : i.descuento && <>
        <div className="text-[#7a2e22]">Se le quitan {$(i.descuento.descuento)} de la venta para su comisión
          {Number(i.descuento.bajo_minimo) > 0 && <> · {$(i.descuento.bajo_minimo)} debajo del mínimo ({$(i.descuento.minimo)})</>}
          {Number(i.descuento.pct_msi) > 0 && <> · {i.descuento.msi} MSI sin el extra (−{i.descuento.pct_msi}%)</>}.</div>
        {!abrir ? <button className="mt-1 text-xs text-oro-oscuro underline" onClick={() => setAbrir(true)}>Es reposición, garantía o cortesía: no descontar</button>
          : <div className="mt-2 space-y-2"><input className={inputCls} placeholder="Motivo (ej. cambio de crema para evitar devolución)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <div className="flex gap-2"><Btn disabled={!motivo.trim()} onClick={() => marcar(true)}>No descontar</Btn><Btn tipo="secundario" onClick={() => setAbrir(false)}>Cancelar</Btn></div></div>}
      </>}
      {err && <div className="mt-1 text-xs text-red-700">{err}</div>}
    </div>
  );
}
