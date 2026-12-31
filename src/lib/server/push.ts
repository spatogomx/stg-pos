import * as webpush from "web-push";
import { admin } from "./supabaseAdmin";

// Las llaves VAPID se generan solas la primera vez y se guardan en la base (tabla app_secretos, solo servidor)
let cache: { publicKey: string; privateKey: string } | null = null;
export async function llavesVapid() {
  if (cache) return cache;
  const sb = admin();
  const { data } = await sb.from("app_secretos").select("clave,valor").in("clave", ["vapid_public", "vapid_private"]);
  const m = Object.fromEntries((data || []).map((r) => [r.clave, r.valor]));
  if (m.vapid_public && m.vapid_private) return (cache = { publicKey: m.vapid_public, privateKey: m.vapid_private });
  const k = webpush.generateVAPIDKeys();
  await sb.from("app_secretos").upsert([{ clave: "vapid_public", valor: k.publicKey }, { clave: "vapid_private", valor: k.privateKey }]);
  const { data: d2 } = await sb.from("app_secretos").select("clave,valor").in("clave", ["vapid_public", "vapid_private"]);
  const m2 = Object.fromEntries((d2 || []).map((r) => [r.clave, r.valor]));
  return (cache = { publicKey: m2.vapid_public, privateKey: m2.vapid_private });
}

// Qué recibe cada rol si la persona no ha cambiado sus preferencias
export const EVENTOS: Record<string, { txt: string; roles: string[]; personal?: boolean }> = {
  venta_grande: { txt: "Venta grande", roles: ["admin", "gerente"] },
  cierre_diferencia: { txt: "Cierre de día con diferencia de efectivo", roles: ["admin", "gerente"] },
  sin_abrir: { txt: "Sucursal sin abrir a la hora límite", roles: ["admin", "gerente"] },
  tester_abierto: { txt: "Tester abierto", roles: ["admin", "gerente"] },
  conteo_faltante: { txt: "Conteo de inventario con faltantes", roles: ["admin"] },
  traspaso_diferencias: { txt: "Traspaso recibido con faltantes", roles: ["admin", "gerente"] },
  pedido_diferencias: { txt: "Pedido de proveedor con diferencias", roles: ["admin"] },
  cita_nueva: { txt: "Cita de facial nueva", roles: ["gerente"], personal: true },
  no_asistio: { txt: "Cliente no asistió a su cita", roles: ["gerente"], personal: true },
  meta_baja: { txt: "Sucursal abajo de su meta a las 2 pm", roles: ["admin", "gerente"] },
  autorizacion: { txt: "Solicitud de autorización (abajo del mínimo, cancelación o cambio)", roles: ["admin", "gerente"] },
  aviso_piso: { txt: "Aviso al equipo de piso", roles: [], personal: true },
  apartado_liquidado: { txt: "Apartado liquidado (tuyo)", roles: [], personal: true },
  crm_sin_confirmar: { txt: "Call center: cita de hoy sin confirmar a 2 horas", roles: [], personal: true },
  crm_inactivo: { txt: "Call center: agente 30 min sin registrar actividad", roles: [], personal: true },
  crm_queja: { txt: "Call center: queja nueva de un cliente", roles: [], personal: true },
  dia_sin_cerrar: { txt: "Sucursal que no cerró el día (se cerró sola a las 11:30 pm)", roles: ["admin", "gerente", "operaciones"] },
  error_app: { txt: "Algo falló en la app", roles: ["admin"] },
  respaldo_fallo: { txt: "Falló el respaldo diario", roles: ["admin"] },
  resumen_diario: { txt: "Resumen de ayer, cada mañana", roles: ["admin"] },
  citas_sin_marcar: { txt: "Faciales del día sin marcar si la clienta llegó", roles: ["gerente"] },
};

type Payload = { titulo: string; cuerpo: string; url?: string; imagen?: string };

// Envía a quienes les corresponde: por rol (o porque el aviso es "suyo") respetando sus preferencias
export async function notificar(evento: string, ref: string, payload: Payload, personales: string[] = []) {
  const sb = admin();
  const { error: dup } = await sb.from("notif_enviadas").insert({ evento, ref });
  if (dup) return { enviados: 0, repetido: true };

  const def = EVENTOS[evento];
  const { data: us } = await sb.from("usuarios").select("*").eq("activo", true);
  const { data: prefs } = await sb.from("notif_prefs").select("usuario_id,activo").eq("evento", evento);
  const pref = new Map((prefs || []).map((p) => [p.usuario_id, p.activo]));
  // Le llega si su rol lo recibe o si el aviso es "suyo", y no lo apagó en sus preferencias
  const destinatarios = (us || [])
    .filter((u) => (def.roles.includes(u.rol) || (u.ve_operaciones && def.roles.includes("operaciones")) || personales.includes(u.id)) && (pref.get(u.id) ?? true))
    .map((u) => u.id);
  if (destinatarios.length === 0) return { enviados: 0 };

  const { data: subs } = await sb.from("push_subs").select("id,endpoint,p256dh,auth").in("usuario_id", destinatarios);
  const k = await llavesVapid();
  webpush.setVapidDetails("mailto:direccion@spatogomex.com", k.publicKey, k.privateKey);
  let enviados = 0;
  await Promise.all((subs || []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      enviados++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb.from("push_subs").delete().eq("id", s.id);
    }
  }));
  return { enviados };
}
