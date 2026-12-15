import { NextResponse } from "next/server";
import { admin } from "@/lib/server/supabaseAdmin";
import { notificar } from "@/lib/server/push";

export const dynamic = "force-dynamic";
const $ = (n: number) => Number(n || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });

// Vercel lo llama a las 2 pm (ver vercel.json): avisa qué sucursales van abajo del % esperado de su meta del día
export async function GET(req: Request) {
  const ua = req.headers.get("user-agent") || "";
  const secreto = process.env.CRON_SECRET;
  if (secreto ? req.headers.get("authorization") !== `Bearer ${secreto}` : !ua.includes("vercel-cron")) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const sb = admin();
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  const { data: cfg } = await sb.from("config").select("valor").eq("clave", "alerta_meta_pct").maybeSingle();
  const umbral = Number(cfg?.valor ?? 35);
  const { data: ubs } = await sb.from("ubicaciones").select("id,nombre").eq("activa", true).neq("tipo", "bodega");
  const inicio = new Date(`${hoy}T00:00:00-06:00`).toISOString();
  const abajo: string[] = [];
  for (const u of ubs || []) {
    const { data: meta } = await sb.rpc("meta_dia", { p_ubic: u.id, p_dia: hoy });
    if (!meta) continue;
    const { data: pg } = await sb.from("pagos").select("monto").eq("ubicacion_id", u.id).gte("fecha", inicio);
    const vendido = (pg || []).reduce((s, p) => s + Number(p.monto), 0);
    const pct = (vendido / Number(meta)) * 100;
    if (pct < umbral) abajo.push(`${u.nombre} ${pct.toFixed(0)}% (${$(vendido)} de ${$(Number(meta))})`);
  }
  if (!abajo.length) return NextResponse.json({ ok: true, abajo: 0 });
  const r = await notificar("meta_baja", hoy, {
    titulo: `📉 ${abajo.length} sucursal${abajo.length > 1 ? "es van" : " va"} abajo de ${umbral}% de su meta a las 2 pm`, cuerpo: abajo.join(" · "), url: "/meta" });
  return NextResponse.json({ ok: true, abajo: abajo.length, ...r });
}
