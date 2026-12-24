import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { crearOEncontrar } from "@/lib/accesoServidor";

const URL_SB = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const EXCLUIDOS = ["tom", "isaac", "yuval"];

// Solo administración: da acceso con contraseña temporal 2027 a todos los usuarios activos que no tienen acceso
export async function POST(req: Request) {
  if (!SERVICE) return NextResponse.json({ error: "Falta configurar SUPABASE_SERVICE_ROLE_KEY en Vercel" }, { status: 500 });
  const token = req.headers.get("authorization")?.replace("Bearer ", "");
  if (!token) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const comoUsuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: esAdmin } = await comoUsuario.rpc("es_admin");
  if (!esAdmin) return NextResponse.json({ error: "Solo administración" }, { status: 403 });

  const admin = createClient(URL_SB, SERVICE, { auth: { persistSession: false } });
  const { data: us } = await admin.from("usuarios").select("id,usuario,nombre").eq("activo", true).is("auth_id", null);
  const creados: string[] = [], fallas: string[] = [];
  for (const u of (us || []).filter((x) => !EXCLUIDOS.includes(String(x.usuario).trim().toLowerCase()))) {
    const email = `${String(u.usuario).trim().toLowerCase()}@stg-pos.local`;
    const r = await crearOEncontrar(admin, email);
    if ("error" in r) { fallas.push(`${u.nombre}: ${r.error}`); continue; }
    await admin.from("usuarios").update({ auth_id: r.id }).eq("id", u.id);
    const { error } = await admin.rpc("fijar_contrasena_temporal", { p_auth: r.id });
    if (error) fallas.push(`${u.nombre}: ${error.message}`); else creados.push(u.nombre);
  }
  return NextResponse.json({ ok: true, creados, fallas });
}
