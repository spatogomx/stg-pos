"use client";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { avisar } from "@/lib/avisar";
import { Btn } from "./ui";

export type Aut = { id: number; estatus: "pendiente" | "aprobada" | "rechazada"; nota?: string | null; quien?: string };

// Pide la autorización, avisa a los gerentes y espera la respuesta (revisa cada 3 segundos)
export function useAutorizacion() {
  const [aut, setAut] = useState<Aut | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);
  async function pedir(tipo: "bajo_minimo" | "cancelacion" | "cambio", ubicacion: number, detalle: Record<string, unknown>) {
    const { data, error } = await supabase.rpc("solicitar_autorizacion", { p_tipo: tipo, p_ubic: ubicacion, p_detalle: detalle });
    if (error) throw error;
    const id = Number(data);
    setAut({ id, estatus: "pendiente" });
    avisar("autorizacion", id);
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(async () => {
      const { data: a } = await supabase.from("autorizaciones").select("estatus,nota,usuarios:resuelto_por(nombre)").eq("id", id).single();
      if (a && a.estatus !== "pendiente") {
        setAut({ id, estatus: a.estatus as Aut["estatus"], nota: a.nota, quien: (a.usuarios as unknown as { nombre: string } | null)?.nombre });
        if (timer.current) clearInterval(timer.current);
      }
    }, 3000);
  }
  const limpiar = () => { if (timer.current) clearInterval(timer.current); setAut(null); };
  return { aut, pedir, limpiar };
}

export function EstadoAutorizacion({ aut, onOtra }: { aut: Aut; onOtra: () => void }) {
  if (aut.estatus === "pendiente") return (
    <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <div className="flex items-center gap-2"><span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />Esperando a que un gerente autorice…</div>
      <p className="mt-1 text-xs">Le llegó una notificación. También puede aprobarlo en la app, en Autorizaciones.</p>
    </div>);
  if (aut.estatus === "aprobada") return (
    <div className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">✓ Autorizado{aut.quien ? ` por ${aut.quien}` : ""}{aut.nota ? ` · ${aut.nota}` : ""}</div>);
  return (
    <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
      ✕ No autorizado{aut.quien ? ` por ${aut.quien}` : ""}{aut.nota ? ` · ${aut.nota}` : ""}
      <div className="mt-2"><Btn tipo="secundario" onClick={onOtra}>Volver a pedir</Btn></div>
    </div>);
}
