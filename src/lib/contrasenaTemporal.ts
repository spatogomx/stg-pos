import type { SupabaseClient } from "@supabase/supabase-js";

// Quien trae la contraseña temporal (2027) debe cambiarla primero en Mi STG
export const AVISO_CAMBIO = "Tu contraseña es temporal. Primero entra a Mi STG con ella y cámbiala por una tuya; después ya puedes usarla aquí.";

export async function debeCambiar(c: SupabaseClient): Promise<boolean> {
  const { data: { user } } = await c.auth.getUser();
  if (!user) return false;
  const { data } = await c.from("usuarios").select("cambiar_contrasena").eq("auth_id", user.id).maybeSingle();
  return !!(data as { cambiar_contrasena?: boolean } | null)?.cambiar_contrasena;
}
