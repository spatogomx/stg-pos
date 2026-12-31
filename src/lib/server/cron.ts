import { admin } from "./supabaseAdmin";
export async function esCron(req: Request) {
  const { data } = await admin().from("app_secretos").select("valor").eq("clave", "cron_token").maybeSingle();
  return !!data?.valor && req.headers.get("x-cron-token") === data.valor;
}
