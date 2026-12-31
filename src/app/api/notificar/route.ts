import { NextResponse } from "next/server";
import { admin, usuarioDeToken } from "@/lib/server/supabaseAdmin";
import { notificar } from "@/lib/server/push";

export const dynamic = "force-dynamic";
const $ = (n: number) => Number(n || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });

// La app avisa "pasó X con id Y". El servidor revisa en la base qué pasó de verdad y arma el mensaje.
export async function POST(req: Request) {
  const yo = await usuarioDeToken(req.headers.get("authorization")?.replace("Bearer ", ""));
  if (!yo) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const { tipo, id, prueba, texto, ubic } = await req.json();
  const sb = admin();

  if (prueba) {
    const { notificarPrueba } = await import("@/lib/server/prueba");
    return NextResponse.json(await notificarPrueba(yo.id));
  }

  if (tipo === "venta") {
    const { data: v } = await sb.from("ventas").select("id,codigo,total,tipo,ubicaciones(nombre)").eq("id", id).single();
    const { data: cfg } = await sb.from("config").select("valor").eq("clave", "umbral_venta_grande").single();
    if (!v || Number(v.total) < Number(cfg?.valor ?? 15000)) return NextResponse.json({ ok: true, enviados: 0 });
    const { data: as } = await sb.from("venta_asesores").select("usuarios(nombre)").eq("venta_id", id);
    const nombres = (as || []).map((a) => (a.usuarios as unknown as { nombre: string })?.nombre).join(", ");
    const suc = (v.ubicaciones as unknown as { nombre: string })?.nombre;
    return NextResponse.json(await notificar("venta_grande", String(id), {
      titulo: `💰 ${v.tipo === "apartado" ? "Apartado" : "Venta"} de ${$(v.total)} en ${suc}`, cuerpo: `${nombres} · ${v.codigo}`, url: "/recibos" }));
  }

  if (tipo === "apartado_liquidado") {
    const { data: v } = await sb.from("ventas").select("id,codigo,total,estatus,cliente_nombre,tipo").eq("id", id).single();
    if (!v || v.tipo !== "apartado" || v.estatus !== "liquidada") return NextResponse.json({ ok: true, enviados: 0 });
    const { data: as } = await sb.from("venta_asesores").select("usuario_id").eq("venta_id", id);
    return NextResponse.json(await notificar("apartado_liquidado", String(id), {
      titulo: "✅ Apartado liquidado", cuerpo: `${v.cliente_nombre || "Cliente"} liquidó ${$(v.total)} · ${v.codigo}`, url: "/mi-stg" },
      (as || []).map((a) => a.usuario_id)));
  }

  if (tipo === "cierre") {
    const { data: t } = await sb.from("turnos").select("id,efectivo_contado,efectivo_sistema,cerrado,ubicaciones(nombre)").eq("id", id).single();
    if (!t?.cerrado) return NextResponse.json({ ok: true, enviados: 0 });
    const dif = Number(t.efectivo_contado) - Number(t.efectivo_sistema);
    if (Math.abs(dif) < 1) return NextResponse.json({ ok: true, enviados: 0 });
    const suc = (t.ubicaciones as unknown as { nombre: string })?.nombre;
    return NextResponse.json(await notificar("cierre_diferencia", String(id), {
      titulo: `⚠️ ${suc} cerró con ${dif < 0 ? "faltante" : "sobrante"} de ${$(Math.abs(dif))}`,
      cuerpo: `Sistema ${$(t.efectivo_sistema)} · contado ${$(t.efectivo_contado)} · cerró ${yo.nombre}`, url: "/ventas" }));
  }

  if (tipo === "autorizacion") {
    const { data: a } = await sb.from("autorizaciones").select("id,tipo,detalle,estatus,ubicaciones(nombre),usuarios:solicitado_por(nombre)").eq("id", id).single();
    if (!a || a.estatus !== "pendiente") return NextResponse.json({ ok: true, enviados: 0 });
    const suc = (a.ubicaciones as unknown as { nombre: string })?.nombre, quien = (a.usuarios as unknown as { nombre: string })?.nombre;
    const d = a.detalle as { total?: number; minimo?: number; codigo?: string; motivo?: string };
    const titulo = a.tipo === "cambio" ? `🔐 Cambio de producto en ${suc}` : a.tipo === "bajo_minimo" ? `🔐 Venta abajo del mínimo en ${suc}` : `🔐 Cancelación en ${suc}`;
    const cuerpo = a.tipo === "cambio" ? `${quien} pide un cambio en ${d.codigo}: ${d.motivo || ""}` : a.tipo === "bajo_minimo" ? `${quien} pide vender en ${$(d.total || 0)} (mínimo ${$(d.minimo || 0)})` : `${quien} pide cancelar ${d.codigo} de ${$(d.total || 0)}: ${d.motivo || ""}`;
    return NextResponse.json(await notificar("autorizacion", String(id), { titulo, cuerpo, url: "/autorizaciones" }));
  }

  if (tipo === "error_app") {
    const { data: e } = await sb.from("errores_app").select("id,mensaje,pantalla,ubicaciones(nombre)").eq("id", id).maybeSingle();
    if (!e) return NextResponse.json({ ok: true, enviados: 0 });
    return NextResponse.json(await notificar("error_app", String(id), { titulo: `🛠️ Algo falló en ${(e.ubicaciones as unknown as { nombre: string } | null)?.nombre || "la app"}`,
      cuerpo: `${e.pantalla || ""} · ${e.mensaje}`.slice(0, 180), url: "/sistema" }));
  }

  if (tipo === "tester") {
    const { data: t } = await sb.from("testers").select("id,foto_url,comentario,productos(nombre),ubicaciones(nombre)").eq("id", id).single();
    if (!t) return NextResponse.json({ ok: true, enviados: 0 });
    const p = (t.productos as unknown as { nombre: string })?.nombre, suc = (t.ubicaciones as unknown as { nombre: string })?.nombre;
    return NextResponse.json(await notificar("tester_abierto", String(id), {
      titulo: `🧴 Tester abierto en ${suc}`, cuerpo: `${p} · lo abrió ${yo.nombre}${t.comentario ? ` · ${t.comentario}` : ""}`, url: "/inventario", imagen: t.foto_url }));
  }

  if (tipo === "conteo") {
    const [tid, momento] = String(id).split("-");
    const { data: cs } = await sb.from("conteos_inventario").select("diferencia,productos(nombre),ubicaciones(nombre)")
      .eq("turno_id", Number(tid)).eq("momento", momento).lt("diferencia", 0);
    if (!cs?.length) return NextResponse.json({ ok: true, enviados: 0 });
    const suc = (cs[0].ubicaciones as unknown as { nombre: string })?.nombre;
    const lista = cs.slice(0, 4).map((c) => `${(c.productos as unknown as { nombre: string })?.nombre} (${c.diferencia})`).join(", ");
    return NextResponse.json(await notificar("conteo_faltante", String(id), {
      titulo: `🔴 Faltante en conteo de ${momento} · ${suc}`, cuerpo: `${lista}${cs.length > 4 ? ` y ${cs.length - 4} más` : ""} · contó ${yo.nombre}`, url: "/inventario" }));
  }

  if (tipo === "traspaso") {
    const { data: t } = await sb.from("traspasos").select("id,estatus,origen:ubicaciones!traspasos_origen_id_fkey(nombre),destino:ubicaciones!traspasos_destino_id_fkey(nombre)").eq("id", id).single();
    if (!t || t.estatus !== "con_diferencias") return NextResponse.json({ ok: true, enviados: 0 });
    const o = (t.origen as unknown as { nombre: string })?.nombre, d = (t.destino as unknown as { nombre: string })?.nombre;
    return NextResponse.json(await notificar("traspaso_diferencias", String(id), {
      titulo: `📦 Traspaso TR-${id} llegó incompleto`, cuerpo: `De ${o} a ${d} · recibió ${yo.nombre}`, url: "/traspasos" }));
  }

  if (tipo === "pedido_proveedor") {
    const { data: p } = await sb.from("pedidos_proveedor").select("id,estatus,proveedor,factura").eq("id", id).single();
    if (!p || p.estatus !== "con_diferencias") return NextResponse.json({ ok: true, enviados: 0 });
    return NextResponse.json(await notificar("pedido_diferencias", String(id), {
      titulo: `📦 Pedido de ${p.proveedor} llegó con diferencias`, cuerpo: `PP-${id}${p.factura ? ` · factura ${p.factura}` : ""} · recibió ${yo.nombre}`, url: "/pedidos" }));
  }

  if (tipo === "cita_nueva" || tipo === "no_asistio") {
    const { data: c } = await sb.from("citas").select("id,inicio,estatus,cliente_nombre,servicio,facialista_id,creado_por,ubicaciones(nombre)").eq("id", id).single();
    if (!c || (tipo === "no_asistio" && c.estatus !== "no_asistio")) return NextResponse.json({ ok: true, enviados: 0 });
    const suc = (c.ubicaciones as unknown as { nombre: string })?.nombre;
    const hora = new Date(c.inicio).toLocaleString("es-MX", { timeZone: "America/Mexico_City", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const personales = [c.facialista_id, c.creado_por].filter(Boolean) as string[];
    return NextResponse.json(await notificar(tipo, String(id), tipo === "cita_nueva"
      ? { titulo: `📅 Cita nueva en ${suc}`, cuerpo: `${c.cliente_nombre} · ${hora} · ${c.servicio || "Facial"}`, url: "/agenda" }
      : { titulo: `🚫 ${c.cliente_nombre} no asistió`, cuerpo: `${suc} · ${hora}. Hay que reagendar.`, url: "/agenda" }, personales));
  }

  // Queja registrada en una llamada de post venta: a la gerente de call center
  if (tipo === "queja") {
    const { data: q } = await sb.from("crm_quejas").select("id,tipo,detalle,creada,clientes(nombre)").eq("oportunidad_id", id).order("creada", { ascending: false }).limit(1).maybeSingle();
    if (!q || Date.now() - new Date(q.creada).getTime() > 5 * 60e3) return NextResponse.json({ ok: true, enviados: 0 });
    const { data: jefes } = await sb.from("usuarios").select("id").eq("activo", true).eq("crm_rol", "jefe");
    const TIPOS: Record<string, string> = { faltante: "Faltante de producto", piel: "Reacción en la piel", trato: "Queja de trato", instrucciones: "No tiene instrucciones", explicacion: "No le explicaron bien", otro: "Molestia" };
    return NextResponse.json(await notificar("crm_queja", String(q.id), { titulo: `⚠️ Queja: ${TIPOS[q.tipo] || q.tipo}`,
      cuerpo: `${(q.clientes as unknown as { nombre: string } | null)?.nombre || "Cliente"}${q.detalle ? ` · ${q.detalle}` : ""}`, url: "/crm?tab=quejas" }, (jefes || []).map((j) => j.id)));
  }

  // Aviso escrito por administración: a todo el equipo o a quien trabaja hoy en una sucursal
  if (tipo === "aviso_piso") {
    if (yo.rol !== "admin") return NextResponse.json({ error: "Solo administración" }, { status: 403 });
    const cuerpo = String(texto || "").trim().slice(0, 200);
    if (!cuerpo) return NextResponse.json({ error: "Escribe el aviso" }, { status: 400 });
    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
    const { data, error } = ubic
      ? await sb.from("crm_jornadas").select("id:usuario_id").eq("dia", hoy).eq("ubicacion_id", Number(ubic)).not("inicio", "is", null)
      : await sb.from("usuarios").select("id").eq("activo", true);
    if (error) return NextResponse.json({ error: "No se pudo enviar el aviso" }, { status: 500 });
    return NextResponse.json(await notificar("aviso_piso", crypto.randomUUID(), { titulo: `Aviso de ${yo.nombre}`, cuerpo, url: "/piso" }, ((data || []) as { id: string }[]).map((u) => u.id)));
  }

  return NextResponse.json({ error: "Tipo desconocido" }, { status: 400 });
}
