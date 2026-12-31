"use client";
import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { avisar } from "./avisar";
import { errorTexto } from "./fmt";

// Ventas cobradas sin internet: se guardan en ESTA computadora y se suben solas al regresar la conexión.
export type Pendiente = { clave: string; provisional: string; hora: string; ubicacion_id: number; total: number; resumen: string; vendio: string; cuerpo: Record<string, unknown>; error?: string };
export type Subida = { id: number; codigo: string; provisional: string; hora: string; total: number };
const K = "stg_ventas_pendientes", KS = "stg_ventas_subidas", EV = "stg-pendientes";

const leer = <T,>(k: string): T[] => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; } };
const guardar = (k: string, v: unknown) => { localStorage.setItem(k, JSON.stringify(v)); window.dispatchEvent(new Event(EV)); };
export const pendientes = () => leer<Pendiente>(K);

export const esFallaDeRed = (e: { message?: string; name?: string } | null | undefined) => !!e && /fetch|network|failed to|load failed|abort|timeout|timed out/i.test(`${e.name || ""} ${e.message || ""}`);

// Con wifi pero sin salida a internet las consultas se quedan colgadas: pasado el límite se toma como falla de red
export const conTiempo = <T,>(p: PromiseLike<T>, ms: number) => Promise.race([Promise.resolve(p), new Promise<T>((ok) => setTimeout(() => ok({ data: null, error: { message: "timeout" } } as T), ms))]);

// Lanza error si la computadora no pudo guardarla: la caja nunca debe decir "guardada" si no lo está
export function guardarPendiente(v: Omit<Pendiente, "provisional">): Pendiente {
  const lista = pendientes(), ya = lista.find((x) => x.clave === v.clave);
  if (ya) return ya;
  const nueva = { ...v, provisional: "SR-" + v.clave.replace(/-/g, "").slice(0, 5).toUpperCase() };
  guardar(K, [...lista, nueva]);
  if (!pendientes().some((x) => x.clave === v.clave)) throw new Error("no se guardó");
  return nueva;
}
export const descartarPendiente = (clave: string) => guardar(K, pendientes().filter((x) => x.clave !== clave));

let subiendo = false;
export async function subirPendientes() {
  if (subiendo || !navigator.onLine || !pendientes().length) return;
  const { data } = await supabase.auth.getSession();
  if (!data.session) return;
  subiendo = true;
  try {
    for (const v of pendientes()) {
      const { data, error } = await conTiempo(supabase.rpc("registrar_venta_sin_internet", { p: { ...v.cuerpo, clave: v.clave, capturada: v.hora, vendio: v.vendio } }), 20_000);
      if (error) {
        if (esFallaDeRed(error)) break;
        guardar(K, pendientes().map((x) => (x.clave === v.clave ? { ...x, error: errorTexto(error) } : x)));
        continue;
      }
      const d = data as { id: number; codigo: string };
      guardar(KS, [{ id: d.id, codigo: d.codigo, provisional: v.provisional, hora: v.hora, total: v.total }, ...leer<Subida>(KS).filter((x) => x.id !== d.id)].slice(0, 15));
      descartarPendiente(v.clave);
      avisar("venta", d.id);
    }
  } finally { subiendo = false; }
}

export function usePendientes() {
  const [e, setE] = useState<{ pend: Pendiente[]; subidas: Subida[]; enLinea: boolean }>({ pend: [], subidas: [], enLinea: true });
  useEffect(() => {
    const ver = () => setE({ pend: pendientes(), subidas: leer<Subida>(KS), enLinea: navigator.onLine });
    ver();
    const evs = [EV, "storage", "online", "offline"];
    evs.forEach((x) => window.addEventListener(x, ver));
    return () => evs.forEach((x) => window.removeEventListener(x, ver));
  }, []);
  return e;
}

// Copia local de lo que la caja necesita para abrir sin internet
export const guardarCopia = (k: string, v: unknown) => { try { localStorage.setItem("stg_copia_" + k, JSON.stringify(v)); } catch {} };
export const leerCopia = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem("stg_copia_" + k) || "null"); } catch { return null; } };
