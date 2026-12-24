"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { avisar } from "@/lib/avisar";
import { Btn } from "@/components/ui";

type C = { id: number; inicio: string; cliente: string; estatus: string };
// Al cerrar el día: faciales de hoy que ya pasaron y nadie marcó si llegó la clienta
export default function FacialesSinMarcar({ ubicacionId }: { ubicacionId: number }) {
  const [citas, setCitas] = useState<C[]>([]);
  const cargar = useCallback(async () => { const { data } = await supabase.rpc("citas_sin_marcar", { p_ubic: ubicacionId }); setCitas((data as C[]) || []); }, [ubicacionId]);
  useEffect(() => { cargar(); }, [cargar]);
  if (!citas.length) return null;
  const marcar = async (c: C, estatus: string) => {
    const { error } = await supabase.from("citas").update({ estatus }).eq("id", c.id);
    if (!error && estatus === "no_asistio") avisar("no_asistio", c.id);
    cargar();
  };
  return (
    <div className="rounded-2xl border-2 border-[#c98a7a] bg-[#fbf1ee] p-4">
      <div className="font-semibold text-[#7a2e22]">Faciales de hoy sin marcar ({citas.length})</div>
      <p className="mb-3 text-sm text-stone-700">Marca si la clienta llegó. Sin esto no se puede saber si el call center trajo venta.</p>
      <ul className="divide-y divide-[#ead2cb]">{citas.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span><b>{new Date(c.inicio).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City", hour: "numeric", minute: "2-digit" })}</b> · {c.cliente}</span>
          <span className="flex gap-2"><Btn tipo="secundario" onClick={() => marcar(c, "asistio")}>✓ Llegó</Btn><Btn tipo="secundario" onClick={() => marcar(c, "no_asistio")}>✕ No llegó</Btn></span>
        </li>))}</ul>
    </div>
  );
}
