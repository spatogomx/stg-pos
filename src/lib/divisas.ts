"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export type TipoCambio = { moneda: string; nombre: string; simbolo: string; casa: number; referencia: number | null; referencia_fecha: string | null };

// Monedas que se pueden cobrar (activas y con tipo de cambio de la casa)
export function useTiposCambio() {
  const [tcs, setTcs] = useState<TipoCambio[]>([]);
  useEffect(() => {
    supabase.from("tipos_cambio").select("moneda,nombre,simbolo,casa,referencia,referencia_fecha").eq("activa", true).not("casa", "is", null).order("moneda")
      .then(({ data }) => setTcs(((data as TipoCambio[]) || []).map((t) => ({ ...t, casa: Number(t.casa) }))));
  }, []);
  return tcs;
}

export const redondear = (n: number) => Math.round(n * 100) / 100;
export const aPesos = (cantidad: number, tc: number) => redondear(cantidad * tc);
// Cantidad en la otra moneda que cubre un monto en pesos (hacia arriba, para no quedar corto)
export const cubrir = (pesos: number, tc: number) => Math.ceil((pesos / tc) * 100 - 1e-9) / 100;
export const fmtDivisa = (n: number, simbolo: string) => `${simbolo}${Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtTc = (n: number) => `$${Number(n).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
const SIMBOLOS: Record<string, string> = { USD: "US$", EUR: "€", CAD: "C$", GBP: "£" };
// Texto para recibos y detalle: "Efectivo en dólares · US$100.00 a $17.50"
export const textoDivisa = (p: { moneda?: string | null; monto_moneda?: number | null; tipo_cambio?: number | null }) =>
  p.moneda && p.moneda !== "MXN" && p.monto_moneda ? `${fmtDivisa(Number(p.monto_moneda), SIMBOLOS[p.moneda] || p.moneda + " ")} a ${fmtTc(Number(p.tipo_cambio))}` : "";
