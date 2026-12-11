import { createClient } from "@supabase/supabase-js";

// Cliente de Supabase con sesión solo en memoria: sirve para confirmar quién hace un movimiento
// (o para Mi STG) sin tocar la sesión de la caja.
export const clienteTemporal = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co",
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder",
  { auth: { persistSession: false, autoRefreshToken: false, storageKey: "stg-temporal" } });
