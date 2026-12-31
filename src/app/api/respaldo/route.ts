import { NextResponse } from "next/server";
import { admin, usuarioDeToken } from "@/lib/server/supabaseAdmin";
import { hacerRespaldo } from "@/lib/server/respaldo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Administración: hacer un respaldo ahora o descargar uno
export async function POST(req: Request) {
  const yo = await usuarioDeToken(req.headers.get("authorization")?.replace("Bearer ", ""));
  if (yo?.rol !== "admin") return NextResponse.json({ error: "Solo administración" }, { status: 403 });
  const { id } = await req.json();
  if (!id) return NextResponse.json(await hacerRespaldo());
  const sb = admin();
  const { data: r } = await sb.from("respaldos").select("archivo").eq("id", Number(id)).maybeSingle();
  if (!r?.archivo) return NextResponse.json({ error: "Ese respaldo ya no está" }, { status: 404 });
  const { data, error } = await sb.storage.from("respaldos").createSignedUrl(r.archivo, 120, { download: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await sb.from("bitacora").insert({ usuario_id: yo.id, accion: "respaldo_descargado", referencia: r.archivo });
  return NextResponse.json({ url: data.signedUrl });
}
