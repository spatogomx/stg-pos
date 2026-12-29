import { NextResponse } from "next/server";
import { admin } from "@/lib/server/supabaseAdmin";
import { notificar } from "@/lib/server/push";

export const dynamic = "force-dynamic";
const TZ = "America/Mexico_City";
const horaMX = (iso: string) => new Date(iso).toLocaleTimeString("es-MX", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

// La base lo llama cada 15 minutos (pg_cron + pg_net) con su token: avisos del call center
export async function GET(req: Request) {
  const sb = admin();
  const { data: tok } = await sb.from("app_secretos").select("valor").eq("clave", "cron_token").maybeSingle();
  if (!tok?.valor || req.headers.get("x-cron-token") !== tok.valor) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const ahora = new Date();
  const hoy = ahora.toLocaleDateString("en-CA", { timeZone: TZ });
  const [hh, mm] = ahora.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).split(":").map(Number);
  const minutos = hh * 60 + mm;
  const dow = new Date(hoy + "T12:00:00Z").getUTCDay();
  const { data: jefes } = await sb.from("usuarios").select("id").eq("activo", true).eq("crm_rol", "jefe");
  const idsJefes = (jefes || []).map((j) => j.id as string);
  const res: Record<string, number> = {};

  // 1) Citas de hoy que siguen sin confirmar a 2 horas o menos
  const en2h = new Date(ahora.getTime() + 2 * 3600e3).toISOString();
  const { data: citas } = await sb.from("citas").select("id,inicio,cliente_nombre,creado_por,ubicaciones(nombre)")
    .eq("estatus", "agendada").not("oportunidad_id", "is", null).gte("inicio", ahora.toISOString()).lte("inicio", en2h);
  for (const c of citas || []) {
    const suc = (c.ubicaciones as unknown as { nombre: string } | null)?.nombre || "";
    const r = await notificar("crm_sin_confirmar", String(c.id), { titulo: `⏰ ${c.cliente_nombre} no ha confirmado`, cuerpo: `Facial hoy a las ${horaMX(c.inicio)} en ${suc}`, url: "/crm" },
      [...idsJefes, c.creado_por].filter(Boolean) as string[]);
    res.sin_confirmar = (res.sin_confirmar || 0) + (r.enviados || 0);
  }

  // 2) Agentes que empezaron a trabajar y llevan 30 min sin registrar nada (lun a sáb, 10:00 a 18:30)
  if (dow !== 0 && minutos >= 600 && minutos <= 1110) {
    const { data: agentes } = await sb.from("usuarios").select("id,nombre").eq("activo", true).eq("crm_rol", "agente");
    const inicioDia = new Date(`${hoy}T00:00:00-06:00`).toISOString();
    for (const a of agentes || []) {
      const { data: ult } = await sb.from("crm_actividades").select("fecha").eq("usuario_id", a.id).gte("fecha", inicioDia).order("fecha", { ascending: false }).limit(1);
      if (!ult?.length) continue;
      const sin = Math.floor((ahora.getTime() - new Date(ult[0].fecha).getTime()) / 60000);
      if (sin < 30) continue;
      const { data: as } = await sb.from("asistencia").select("evento").eq("usuario_id", a.id).gte("fecha", inicioDia).order("fecha", { ascending: false }).limit(1);
      if (as?.length && ["inicio_descanso", "salida"].includes(as[0].evento)) continue;
      const r = await notificar("crm_inactivo", `${a.id}-${hoy}-${hh}`, { titulo: `💤 ${a.nombre} lleva ${sin} min sin registrar`, cuerpo: `Última actividad a las ${horaMX(ult[0].fecha)}`, url: "/crm" }, idsJefes);
      res.inactivos = (res.inactivos || 0) + (r.enviados || 0);
    }
  }

  // 3) A las 8 pm: faciales del día sin marcar si la clienta llegó (a gerentes y a call center)
  if (minutos >= 1200) {
    const inicioDia = new Date(`${hoy}T00:00:00-06:00`).toISOString();
    const { data: sm } = await sb.from("citas").select("id,ubicaciones(nombre)").in("estatus", ["agendada", "confirmada"]).gte("inicio", inicioDia).lt("inicio", ahora.toISOString());
    if (sm?.length) {
      const por: Record<string, number> = {};
      for (const c of sm) { const s = (c.ubicaciones as unknown as { nombre: string } | null)?.nombre || "?"; por[s] = (por[s] || 0) + 1; }
      const r = await notificar("citas_sin_marcar", hoy, { titulo: `📋 ${sm.length} facial${sm.length > 1 ? "es" : ""} de hoy sin marcar`, cuerpo: Object.entries(por).map(([s, n]) => `${s}: ${n}`).join(" · ") + ". Marca si llegaron.", url: "/agenda" }, idsJefes);
      res.sin_marcar = r.enviados || 0;
    }
  }
  // Sucursales cuyo día se cerró solo anoche: aviso en la mañana (desde las 10:00)
  if (minutos >= 10 * 60) {
    const ayer = new Date(new Date(hoy + "T12:00:00Z").getTime() - 864e5).toISOString().slice(0, 10);
    const { data: auto } = await sb.from("turnos").select("id,fecha,ubicaciones(nombre)").eq("cierre_automatico", true).gte("fecha", ayer).lt("fecha", hoy);
    if (auto && auto.length) {
      const nombres = auto.map((t) => (t.ubicaciones as unknown as { nombre: string } | null)?.nombre || "?");
      const r = await notificar("dia_sin_cerrar", ayer, {
        titulo: `⚠️ ${auto.length === 1 ? "Una sucursal no cerró" : `${auto.length} sucursales no cerraron`} el día ayer`,
        cuerpo: `${nombres.join(", ")}. Se cerró sola a las 11:30 pm, sin arqueo de efectivo ni conteo. Revisa con el gerente.`,
        url: "/aperturas" });
      res.dia_sin_cerrar = r.enviados || 0;
    }
  }
  return NextResponse.json({ ok: true, ...res });
}
