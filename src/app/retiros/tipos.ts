export const INICIO = "2026-12-01";   // diciembre de 2026 es prueba
export type Sobre = { dia: string; ubicacion_id: number; cerrado: boolean; automatico: boolean; monto_pos: number | null; monto_manual: number | null; monto: number | null; divisas: Record<string, string> | null;
  estado: string; por: string | null; recibido: number | null; nota: string | null; hay_sobre: boolean };
export type Sucursal = { id: number; nombre: string };
export type Datos = { prueba?: boolean; efectivo_dia?: Record<string, number>; sucursales: Sucursal[]; sobres: Sobre[]; pendientes: Sobre[] };
export const clave = (dia: string, u: number) => `${dia}|${u}`;
// Las mismas etapas y colores de la hoja «BITACORA DE RETIRO»
export const ETAPAS = {
  en_sucursal: { txt: "En sucursal", celda: "bg-fuchsia-100 text-fuchsia-950", punto: "bg-fuchsia-400" },
  no_retirado: { txt: "No retirado", celda: "bg-orange-200 text-orange-950", punto: "bg-orange-400" },
  gus: { txt: "Gus retiró", celda: "bg-yellow-200 text-yellow-950", punto: "bg-yellow-400" },
  otro: { txt: "Yuval u otro retiró", celda: "bg-cyan-100 text-cyan-950", punto: "bg-cyan-400" },
  recibido: { txt: "Recibido", celda: "bg-emerald-200 text-emerald-950", punto: "bg-emerald-500" },
  robo: { txt: "Robo confirmado", celda: "bg-red-600 text-white", punto: "bg-red-600" },
};
export const etapaDe = (s: { estado: string; por: string | null }) => ETAPAS[(s.estado === "retirado" ? (s.por === "Gus" ? "gus" : "otro") : s.estado) as keyof typeof ETAPAS];
export const nombreEtapa = (s: { estado: string; por?: string | null }) => (s.estado === "retirado" ? `${s.por || "Alguien"} retiró` : ETAPAS[s.estado as keyof typeof ETAPAS]?.txt || s.estado);
