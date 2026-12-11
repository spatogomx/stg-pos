import { NextResponse } from "next/server";
import { admin } from "@/lib/server/supabaseAdmin";
import { notificar } from "@/lib/server/push";

export const dynamic = "force-dynamic";

// Lo llama Vercel todos los días a la hora límite (ver vercel.json)
export async function GET(req: Request) {
  const ua = req.headers.get("user-agent") || "";
  const secreto = process.env.CRON_SECRET;
  if (secreto ? req.headers.get("authorization") !== `Bearer ${secreto}` : !ua.includes("vercel-cron")) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const sb = admin();
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  const { data: ubs } = await sb.from("ubicaciones").select("id,nombre").eq("activa", true).neq("tipo", "bodega");
  const { data: abiertos } = await sb.from("turnos").select("ubicacion_id").eq("fecha", hoy);
  const ya = new Set((abiertos || []).map((t) => t.ubicacion_id));
  const faltan = (ubs || []).filter((u) => !ya.has(u.id));
  if (faltan.length === 0) return NextResponse.json({ ok: true, faltan: 0 });
  const r = await notificar("sin_abrir", hoy, {
    titulo: `⏰ ${faltan.length} sucursal${faltan.length > 1 ? "es" : ""} sin abrir`, cuerpo: faltan.map((u) => u.nombre).join(", "), url: "/" });
  return NextResponse.json({ ok: true, faltan: faltan.length, ...r });
}
