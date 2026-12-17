import { NextResponse } from "next/server";
import { admin } from "@/lib/server/supabaseAdmin";

// El cliente pide su factura desde la liga pública del recibo (/r/<token>)
export async function POST(req: Request) {
  const { token, datos } = await req.json().catch(() => ({}));
  if (typeof token !== "string" || !/^[0-9a-f-]{36}$/i.test(token) || !datos) return NextResponse.json({ error: "Solicitud incompleta" }, { status: 400 });
  const sb = admin();
  const { data: v } = await sb.from("ventas").select("id").eq("token", token).maybeSingle();
  if (!v) return NextResponse.json({ error: "Este recibo no existe" }, { status: 404 });
  const limpio = Object.fromEntries(["rfc", "razon_social", "regimen", "cp", "uso_cfdi", "email"].map((k) => [k, String(datos[k] ?? "").slice(0, 200)]));
  const { error } = await sb.rpc("guardar_solicitud_factura", { p_venta: v.id, p_datos: limpio, p_origen: "cliente", p_usuario: null });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
