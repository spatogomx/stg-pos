import { supabase } from "./supabase";

// La llave vive solo en este navegador. La base guarda su huella y decide si aquí se ve Operaciones.
const CLAVE = "stg_equipo_operaciones";
export type EstadoEquipo = "nuevo" | "pendiente" | "autorizado" | "quitado";

const leer = () => { try { return localStorage.getItem(CLAVE); } catch { return null; } };

// Operaciones es solo para el teléfono (decisión de Tom, 31-dic-2026)
export const esTelefono = () => Math.min(window.innerWidth, window.innerHeight) < 600 && /Mobi|Android|iPhone/i.test(navigator.userAgent);

export async function entrarEquipo(): Promise<EstadoEquipo> {
  if (!esTelefono()) return "nuevo";
  const llave = leer();
  if (!llave) return "nuevo";
  const { data } = await supabase.rpc("entrar_equipo_operaciones", { p_llave: llave });
  return (data as EstadoEquipo) || "nuevo";
}

export async function pedirEquipo() {
  let llave = leer();
  if (!llave) { llave = crypto.randomUUID() + crypto.randomUUID(); localStorage.setItem(CLAVE, llave); }
  return supabase.rpc("pedir_equipo_operaciones", { p_llave: llave, p_nombre: nombreEquipo() });
}

export function nombreEquipo() {
  const a = navigator.userAgent;
  const eq = /iPhone/.test(a) ? "iPhone" : /Android/.test(a) ? "Celular Android" : "Teléfono";
  const nav = /Edg/.test(a) ? "Edge" : /Chrome|CriOS/.test(a) ? "Chrome" : /Safari/.test(a) ? "Safari" : "otro navegador";
  return `${eq} · ${nav}`;
}
