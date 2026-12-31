import { NextResponse } from "next/server";
import { admin } from "@/lib/server/supabaseAdmin";
import { esCron } from "@/lib/server/cron";
import { notificar } from "@/lib/server/push";

export const dynamic = "force-dynamic";
const $ = (n: number) => Number(n || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });

// La base lo llama a las 8:20 am: cómo cerró ayer y lo más urgente de hoy
export async function GET(req: Request) {
  if (!(await esCron(req))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const sb = admin();
  const { data: cfg } = await sb.from("config").select("valor").eq("clave", "funciones").maybeSingle();
  if (!(cfg?.valor as Record<string, boolean> | null)?.resumen) return NextResponse.json({ ok: true, apagado: true });
  const ayer = new Date(Date.now() - 864e5).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  const { data, error } = await sb.rpc("resumen_armar", { p_dia: ayer });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const r = data as { venta: number; meta: number; acciones: string[]; por_revisar: unknown[] };
  const meta = Number(r.meta) > 0 ? ` · ${Math.round((r.venta * 100) / r.meta)}% de la meta` : "";
  return NextResponse.json(await notificar("resumen_diario", ayer, {
    titulo: `☀️ Ayer: ${$(r.venta)}${meta}`,
    cuerpo: `${r.acciones[0] || "Todo dentro de lo normal."}${r.acciones.length > 1 ? ` (+${r.acciones.length - 1} por atender)` : ""}`.slice(0, 220), url: `/resumen?dia=${ayer}` }));
}
