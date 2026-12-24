import { hoyMX } from "@/lib/fmt";

export type Fila = {
  id: number; cliente_id: number; nombre: string; telefono: string | null; embudo: string; etapa: string; siguiente: string | null; siguiente_hora: string | null;
  asignado_a: string | null; asignado: string | null; cita_id: number | null; cita_inicio: string | null; cita_estatus: string | null; cita_sucursal: string | null;
  ul_id: number | null; ul_fecha: string | null; ul_total: number | null; ul_pagado: number | null; ul_tipo: string | null; ul_estatus: string | null; ul_com: string | null;
  sucursal: string | null; asesores: string | null; ultima_actividad: { fecha: string; canal: string; resultado: string; nota: string | null } | null;
};
export type Plantilla = { clave: string; nombre: string; texto: string; orden: number; activa: boolean };
export type Persona = { id: string; nombre: string };
export type Sucursal = { id: number; nombre: string; cabinas: number };

export const EMBUDOS: Record<string, string> = { reciente: "Clientela reciente", activacion: "Activación (1–6 meses)", reactivacion: "Reactivación (más de 6 meses)" };
export const ETAPAS: Record<string, string> = { contacto1: "Primer contacto", contacto2: "Segundo intento", contacto3: "Tercer intento", cita: "Cita agendada", asistio: "Asistió, sin compra", reagendar: "Por reagendar" };
export const NIVELES = ["$1 – 2,500", "$2,501 – 5,000", "$5,001 – 10,000", "$10,001 – 20,000", "Más de $20,000"];
export const RESULTADOS: Record<string, string> = {
  agendada: "Agendó facial", reagendo: "Reagendó", contesto: "Contestó", no_contesto: "No contestó", telefono_invalido: "Teléfono inválido", confirmo: "Confirmó la cita",
  no_interesa: "No le interesa", cancelo: "Canceló la cita", no_contactar: "Pidió no ser contactado", enviado: "WhatsApp", nota: "Nota", movio: "Cambió de etapa" };
export const CIERRES: Record<string, string> = { ganado: "Vino a su facial y compró", compro_sin_cita: "Compró sin facial", nueva_compra: "Volvió a comprar antes de terminar el seguimiento", no_interesa: "No le interesa",
  no_localizado: "No localizado", telefono_invalido: "Teléfono inválido", no_contactar: "Pidió no ser contactado", cancelo: "Canceló la cita", venta_cancelada: "Su venta se canceló" };

const TZ = "America/Mexico_City";
export const diaLargo = (iso: string) => new Date(iso).toLocaleDateString("es-MX", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
export const diaCorto = (iso: string) => new Date(iso).toLocaleDateString("es-MX", { timeZone: TZ, day: "numeric", month: "short", year: "2-digit" });
export const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-MX", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
export const diaDe = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
export const masDias = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const fechaCorta = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("es-MX", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

// Qué toca hacer con este cliente, en una frase
export function toca(f: Fila): string {
  const h = hoyMX();
  if (f.etapa === "cita" && f.cita_inicio) {
    const d = diaDe(f.cita_inicio);
    if (d < h) return "Falta marcar si asistió";
    if (d === h) return "Mandar recordatorio de hoy";
    if (d === masDias(h, 1)) return "Confirmar por WhatsApp";
    return f.cita_estatus === "confirmada" ? "Cita confirmada" : "Llamar para confirmar";
  }
  if (f.etapa === "reagendar") return "Buscar nueva fecha";
  if (f.etapa === "asistio") return "Preguntar cómo le fue en su facial";
  if (f.etapa === "contacto3") return "Mandar WhatsApp “No te pudimos localizar”";
  if (f.etapa === "contacto2") return "Segundo intento de llamada";
  return f.embudo === "reciente" ? "Llamada post venta" : "Llamar para invitar a su facial";
}
export function plantillaSugerida(f: Fila): string {
  const h = hoyMX();
  if (f.etapa === "cita" && f.cita_inicio) return diaDe(f.cita_inicio) === h ? "recordatorio" : "confirmacion";
  if (f.etapa === "reagendar") return "no_asistio";
  if (f.etapa === "contacto3") return "no_localizado";
  return f.embudo === "reciente" ? "instrucciones" : "reactivacion";
}
export function llenar(texto: string, f: Fila, instrucciones: string) {
  const v: Record<string, string> = {
    nombre: f.nombre.split(" ")[0], sucursal: f.sucursal || "", sucursal_cita: f.cita_sucursal || f.sucursal || "",
    fecha: f.cita_inicio ? diaLargo(f.cita_inicio) : "", hora: f.cita_inicio ? hora(f.cita_inicio) : "", instrucciones };
  return texto.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
}

export type Guion = { clave: string; nombre: string; texto: string; orden: number };
// Qué guion usar con este cliente: por etapa si ya tiene cita, si no por cartera
export function guionDe(f: Fila): string {
  if (f.etapa === "cita") return "cita";
  if (f.etapa === "reagendar") return "reagendar";
  if (f.etapa === "asistio") return "asistio";
  return f.embudo;
}
