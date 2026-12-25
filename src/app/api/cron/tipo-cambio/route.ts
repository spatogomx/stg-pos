import { NextResponse } from "next/server";
import { admin } from "@/lib/server/supabaseAdmin";

export const dynamic = "force-dynamic";

// Tipo de cambio de referencia (Banco Central Europeo, vía Frankfurter). Lo llama la base cada mañana,
// y administración desde "Tipo de cambio" con el botón de actualizar.
async function referencias(monedas: string[]) {
  const urls = [`https://api.frankfurter.dev/v1/latest?base=MXN&symbols=${monedas.join(",")}`, `https://api.frankfurter.app/latest?from=MXN&to=${monedas.join(",")}`];
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: "no-store" });
      if (!r.ok) continue;
      const j = (await r.json()) as { date: string; rates: Record<string, number> };
      const tasas: Record<string, number> = {};
      for (const [m, v] of Object.entries(j.rates || {})) if (v > 0) tasas[m] = Math.round((1 / v) * 10000) / 10000;
      if (Object.keys(tasas).length) return { fecha: j.date, tasas };
    } catch { /* se intenta la otra */ }
  }
  return null;
}

export async function GET(req: Request) {
  const sb = admin();
  const token = req.headers.get("x-cron-token");
  let ok = false;
  if (token) {
    const { data } = await sb.from("app_secretos").select("valor").eq("clave", "cron_token").maybeSingle();
    ok = !!data?.valor && data.valor === token;
  } else {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
    if (jwt) {
      const { data: u } = await sb.auth.getUser(jwt);
      if (u.user) {
        const { data: us } = await sb.from("usuarios").select("rol").eq("auth_id", u.user.id).eq("activo", true).maybeSingle();
        ok = us?.rol === "admin";
      }
    }
  }
  if (!ok) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { data: mon } = await sb.from("tipos_cambio").select("moneda");
  const ref = await referencias((mon || []).map((m) => m.moneda));
  if (!ref) return NextResponse.json({ error: "No se pudo consultar el tipo de cambio de referencia" }, { status: 502 });
  const { error } = await sb.rpc("guardar_referencias", { p: ref });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, ...ref });
}
