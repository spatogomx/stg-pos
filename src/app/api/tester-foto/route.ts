import { NextResponse } from "next/server";
import { admin } from "@/lib/server/supabaseAdmin";
import { notificar } from "@/lib/server/push";

export const dynamic = "force-dynamic";

async function solicitud(token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
  const { data } = await admin().from("tester_solicitudes")
    .select("token,expira,tester_id,comentario,productos(nombre),ubicaciones(nombre),usuarios(nombre)").eq("token", token).maybeSingle();
  return data;
}

// El celular consulta qué tester va a fotografiar
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") || "";
  const s = await solicitud(token);
  if (!s) return NextResponse.json({ error: "Código no válido" }, { status: 404 });
  return NextResponse.json({
    producto: (s.productos as unknown as { nombre: string })?.nombre, sucursal: (s.ubicaciones as unknown as { nombre: string })?.nombre,
    asesor: (s.usuarios as unknown as { nombre: string })?.nombre, usado: !!s.tester_id, caducado: new Date(s.expira) < new Date() });
}

// El celular manda la foto: se guarda, se registra el tester y se notifica
export async function POST(req: Request) {
  const form = await req.formData();
  const token = String(form.get("token") || "");
  const foto = form.get("foto") as File | null;
  const s = await solicitud(token);
  if (!s) return NextResponse.json({ error: "Código no válido" }, { status: 404 });
  if (s.tester_id) return NextResponse.json({ error: "Este código ya se usó" }, { status: 400 });
  if (new Date(s.expira) < new Date()) return NextResponse.json({ error: "El código caducó; genera otro en la caja" }, { status: 400 });
  if (!foto || foto.size === 0) return NextResponse.json({ error: "Falta la foto" }, { status: 400 });

  const sb = admin();
  const ruta = `${new Date().toISOString().slice(0, 10)}/${token}.jpg`;
  const { error: e1 } = await sb.storage.from("testers").upload(ruta, foto, { contentType: foto.type || "image/jpeg", upsert: true });
  if (e1) return NextResponse.json({ error: e1.message }, { status: 500 });
  const url = sb.storage.from("testers").getPublicUrl(ruta).data.publicUrl;
  const { data: id, error: e2 } = await sb.rpc("completar_tester", { p_token: token, p_foto: url });
  if (e2) return NextResponse.json({ error: e2.message.replace(/^.*?:\s*/, "") }, { status: 400 });

  const prod = (s.productos as unknown as { nombre: string })?.nombre, suc = (s.ubicaciones as unknown as { nombre: string })?.nombre;
  const quien = (s.usuarios as unknown as { nombre: string })?.nombre;
  await notificar("tester_abierto", String(id), {
    titulo: `🧴 Tester abierto en ${suc}`, cuerpo: `${prod} · lo abrió ${quien}${s.comentario ? ` · ${s.comentario}` : ""}`, url: "/inventario", imagen: url }).catch(() => {});
  return NextResponse.json({ ok: true, id, url });
}
