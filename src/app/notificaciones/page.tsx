"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { Btn, Tarjeta, Aviso } from "@/components/ui";

const EVENTOS: { id: string; txt: string; roles: string[]; personal?: boolean }[] = [
  { id: "venta_grande", txt: "Venta grande (desde el monto configurado)", roles: ["admin", "gerente"] },
  { id: "cierre_diferencia", txt: "Cierre de día con diferencia de efectivo", roles: ["admin", "gerente"] },
  { id: "sin_abrir", txt: "Sucursales sin abrir a las 11:30", roles: ["admin", "gerente"] },
  { id: "tester_abierto", txt: "Tester abierto (con foto)", roles: ["admin", "gerente"] },
  { id: "traspaso_diferencias", txt: "Traspaso recibido con faltantes", roles: ["admin", "gerente"] },
  { id: "pedido_diferencias", txt: "Pedido de proveedor con diferencias", roles: ["admin"] },
  { id: "cita_nueva", txt: "Cita de facial nueva", roles: ["gerente"], personal: true },
  { id: "no_asistio", txt: "Cliente que no asistió a su cita", roles: ["gerente"], personal: true },
  { id: "apartado_liquidado", txt: "Cuando un cliente tuyo liquida su apartado", roles: [], personal: true },
];

const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

export default function Notificaciones() {
  const { usuario } = useSesion();
  const [estado, setEstado] = useState<"cargando" | "no-soportado" | "ios-instalar" | "bloqueado" | "inactivo" | "activo">("cargando");
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<{ t: "ok" | "error" | "info"; m: string } | null>(null);

  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const instalada = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) { setEstado(ios && !instalada ? "ios-instalar" : "no-soportado"); return; }
      if (Notification.permission === "denied") { setEstado("bloqueado"); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setEstado(sub ? "activo" : "inactivo");
    })();
    (async () => {
      const { data } = await supabase.from("notif_prefs").select("evento,activo");
      setPrefs(Object.fromEntries((data || []).map((p) => [p.evento, p.activo])));
    })();
  }, []);

  const activar = async () => {
    setMsg(null);
    try {
      const permiso = await Notification.requestPermission();
      if (permiso !== "granted") { setEstado("bloqueado"); return; }
      const { clave, error } = await (await fetch("/api/push/clave")).json();
      if (!clave) throw new Error(error || "No se pudo obtener la clave");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(clave) });
      const j = sub.toJSON();
      const { error: e2 } = await supabase.from("push_subs").upsert({ usuario_id: usuario!.id, endpoint: j.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth,
        dispositivo: navigator.userAgent.slice(0, 120) }, { onConflict: "endpoint" });
      if (e2) throw new Error(e2.message);
      setEstado("activo"); setMsg({ t: "ok", m: "Listo, este dispositivo ya recibe notificaciones." });
    } catch (e) { setMsg({ t: "error", m: (e as Error).message }); }
  };

  const desactivar = async () => {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await supabase.from("push_subs").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
    setEstado("inactivo");
  };

  const prueba = async () => {
    const { data } = await supabase.auth.getSession();
    const r = await (await fetch("/api/notificar", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify({ prueba: true }) })).json();
    setMsg(r.enviados ? { t: "ok", m: "Te mandé una notificación de prueba." } : { t: "error", m: "No se pudo enviar. Revisa que este dispositivo tenga las notificaciones activas." });
  };

  const cambiar = async (ev: string, activo: boolean) => {
    setPrefs({ ...prefs, [ev]: activo });
    await supabase.from("notif_prefs").upsert({ usuario_id: usuario!.id, evento: ev, activo });
  };

  const mios = EVENTOS.filter((e) => e.roles.includes(usuario?.rol || "") || e.personal);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-serif text-4xl">Notificaciones</h1>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      <Tarjeta titulo="Este dispositivo">
        {estado === "cargando" && <p className="text-stone-500">Revisando…</p>}
        {estado === "activo" && <div className="flex flex-wrap items-center gap-3"><span className="rounded-full bg-oro/20 px-3 py-1 text-sm ring-1 ring-oro/40">● Recibe notificaciones</span>
          <Btn tipo="secundario" onClick={prueba}>Mandar prueba</Btn><Btn tipo="secundario" onClick={desactivar}>Desactivar</Btn></div>}
        {estado === "inactivo" && <div className="space-y-2"><p className="text-sm text-stone-600">Activa las notificaciones en cada celular o computadora donde las quieras recibir.</p><Btn onClick={activar}>Activar notificaciones aquí</Btn></div>}
        {estado === "bloqueado" && <Aviso tipo="error">Las notificaciones están bloqueadas para esta página. Actívalas en los ajustes del navegador (Configuración del sitio → Notificaciones → Permitir) y recarga.</Aviso>}
        {estado === "ios-instalar" && <div className="space-y-2 text-sm"><p><b>En iPhone primero hay que instalar la app:</b></p>
          <ol className="list-decimal space-y-1 pl-5"><li>Abre esta página en <b>Safari</b>.</li><li>Toca el botón <b>Compartir</b> (cuadrito con flecha hacia arriba).</li><li>Elige <b>“Agregar a pantalla de inicio”</b>.</li><li>Abre la app desde el ícono STG y vuelve aquí.</li></ol></div>}
        {estado === "no-soportado" && <Aviso tipo="info">Este navegador no admite notificaciones. Usa Chrome en Android o computadora, o Safari con la app instalada en iPhone.</Aviso>}
      </Tarjeta>
      <Tarjeta titulo="¿Qué quieres recibir?">
        <ul className="divide-y divide-crema">
          {mios.map((e) => (
            <li key={e.id} className="flex items-center justify-between py-2.5">
              <span>{e.txt}{e.personal && !e.roles.includes(usuario?.rol || "") && <span className="ml-1 text-xs text-stone-400">(solo los tuyos)</span>}</span>
              <input type="checkbox" className="h-5 w-5 accent-[#b08d57]" checked={prefs[e.id] ?? true} onChange={(x) => cambiar(e.id, x.target.checked)} />
            </li>
          ))}
        </ul>
      </Tarjeta>
      <Tarjeta titulo="Instalar en el celular">
        <div className="space-y-1 text-sm text-stone-600">
          <p><b>Android (Chrome):</b> menú ⋮ → “Instalar app” o “Agregar a pantalla de inicio”.</p>
          <p><b>iPhone (Safari):</b> Compartir → “Agregar a pantalla de inicio”.</p>
          <p>Queda un ícono STG como cualquier app, con la cámara disponible para fotos de testers.</p>
        </div>
      </Tarjeta>
    </div>
  );
}
