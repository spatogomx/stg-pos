import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const URL_SB = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Crea (o cambia) el acceso de un usuario. Administración a cualquiera; RRHH y Operaciones a los roles que les tocan.
export async function POST(req: Request) {
  if (!SERVICE) return NextResponse.json({ error: "Falta configurar SUPABASE_SERVICE_ROLE_KEY en Vercel" }, { status: 500 });
  const token = req.headers.get("authorization")?.replace("Bearer ", "");
  if (!token) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });

  const comoUsuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { usuario_id, password } = await req.json();
  const { data: puede } = await comoUsuario.rpc("puede_gestionar_usuario", { p_id: usuario_id });
  if (!puede) return NextResponse.json({ error: "No puedes dar acceso a este usuario" }, { status: 403 });
  if (!password || String(password).length < 6) return NextResponse.json({ error: "La contraseña debe tener al menos 6 caracteres" }, { status: 400 });

  const admin = createClient(URL_SB, SERVICE, { auth: { persistSession: false } });
  const { data: u } = await admin.from("usuarios").select("id,usuario,auth_id").eq("id", usuario_id).single();
  if (!u) return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
  const email = `${u.usuario.trim().toLowerCase()}@stg-pos.local`;

  if (u.auth_id) {
    const { error } = await admin.auth.admin.updateUserById(u.auth_id, { password });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, accion: "contraseña cambiada" });
  }
  const { data: creado, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await admin.from("usuarios").update({ auth_id: creado.user.id }).eq("id", u.id);
  return NextResponse.json({ ok: true, accion: "acceso creado" });
}
