import { createClient } from "@supabase/supabase-js";

export const URL_SB = process.env.NEXT_PUBLIC_SUPABASE_URL!;
export const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const admin = () =>
  createClient(URL_SB, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

// Usuario de la app a partir del token de sesión del navegador
export async function usuarioDeToken(token?: string | null) {
  if (!token) return null;
  const sb = admin();
  const { data } = await sb.auth.getUser(token);
  if (!data.user) return null;
  const { data: u } = await sb.from("usuarios").select("id,nombre,rol,activo").eq("auth_id", data.user.id).maybeSingle();
  return u && u.activo ? u : null;
}
