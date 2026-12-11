import * as webpush from "web-push";
import { admin } from "./supabaseAdmin";
import { llavesVapid } from "./push";

export async function notificarPrueba(usuarioId: string) {
  const sb = admin();
  const { data: subs } = await sb.from("push_subs").select("endpoint,p256dh,auth").eq("usuario_id", usuarioId);
  const k = await llavesVapid();
  webpush.setVapidDetails("mailto:direccion@spatogomex.com", k.publicKey, k.privateKey);
  let enviados = 0;
  for (const s of subs || []) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
      JSON.stringify({ titulo: "✨ Spa To Go", cuerpo: "Las notificaciones funcionan en este dispositivo.", url: "/" })); enviados++; } catch {}
  }
  return { enviados };
}
