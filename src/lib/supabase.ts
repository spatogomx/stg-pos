import { createClient } from "@supabase/supabase-js";
import { fallaDeSupabase } from "./errores";

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co",
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder",
  { global: { fetch: async (url, opciones) => { const r = await fetch(url, opciones); if (!r.ok) fallaDeSupabase(r); return r; } } }
);

export const DOMINIO = "stg-pos.local";
export const emailDe = (usuario: string) => `${usuario.trim().toLowerCase()}@${DOMINIO}`;
