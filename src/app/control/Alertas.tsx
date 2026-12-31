import { $ } from "@/lib/fmt";
export type Alerta = { tipo: string; quien: string | null; sucursal: string | null; n: number; monto: number | null; texto: string; detalle: string | null };
const T: Record<string, string> = { cancelaciones: "Cancelaciones", descuentos: "Descuentos", regalos: "Regalos", faltante_efectivo: "Efectivo", sin_cerrar: "Sin cerrar", mermas: "Mermas", conteos: "Conteos", reembolsos: "Devolución de dinero" };
export function ListaAlertas({ filas }: { filas: Alerta[] }) {
  return <div className="divide-y text-sm">{filas.map((a, i) => (
    <div key={i} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
      <div className="min-w-0 flex-1"><span className="mr-2 rounded-full bg-crema px-2 py-0.5 text-xs">{T[a.tipo] || a.tipo}</span><b>{[a.quien, a.sucursal].filter(Boolean).join(" · ")}</b><div>{a.texto}</div>{a.detalle && <div className="text-xs text-stone-500">{a.detalle}</div>}</div>
      {a.monto !== null && <b className={Number(a.monto) < 0 || a.tipo !== "faltante_efectivo" ? "text-[#7a2e22]" : ""}>{$(Math.abs(Number(a.monto)))}</b>}</div>))}</div>;
}
