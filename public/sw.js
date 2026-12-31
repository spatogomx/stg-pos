// Service worker de Spa To Go · Caja: recibe notificaciones y mantiene la Caja abierta sin internet
const OFFLINE = "/offline.html", BASE = "stg-v1", CAJA = "stg-caja";
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(BASE).then((c) => c.add(OFFLINE)).catch(() => {})); });

// La copia de la Caja solo existe si administración prendió "Vender sin internet"
self.addEventListener("message", (e) => {
  if (e.data === "caja-sin-internet") e.waitUntil(prepararCaja().catch(() => {}));
  if (e.data === "quitar-caja") e.waitUntil(caches.delete(CAJA));
});
async function prepararCaja() {
  const c = await caches.open(CAJA), usados = new Set();
  for (const ruta of ["/venta", "/"]) {
    const r = await fetch(ruta, { cache: "no-store" });
    if (!r.ok || r.redirected) return;
    const html = await r.clone().text();
    const archivos = [...new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+/g) || [])];
    for (const a of archivos) { usados.add(a); if (!(await c.match(a))) { const x = await fetch(a); if (!x.ok) return; await c.put(a, x); } }
    await c.put(ruta, r);   // la página se guarda al final: nunca queda a medias
  }
  for (const k of await c.keys()) { const p = new URL(k.url).pathname; if (p.startsWith("/_next/static/") && !p.startsWith("/_next/static/media/") && !usados.has(p)) await c.delete(k); }
}
const conLimite = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("lento")), ms))]);

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (e.request.mode === "navigate") {
    // Siempre primero internet; la copia solo si no hay conexión o tarda demasiado
    e.respondWith((async () => {
      const copia = await caches.match(u.pathname, { cacheName: CAJA });
      const red = fetch(e.request);
      try { return await (copia ? conLimite(red, 8000) : red); } catch { return copia || caches.match(OFFLINE); }
    })());
  } else if (u.pathname.startsWith("/_next/static/")) {
    e.respondWith(caches.match(u.pathname, { cacheName: CAJA }).then((r) => r || fetch(e.request)));
  }
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { titulo: "Spa To Go", cuerpo: event.data ? event.data.text() : "" }; }
  event.waitUntil(self.registration.showNotification(d.titulo || "Spa To Go", {
    body: d.cuerpo || "",
    icon: "/icono-192.png",
    badge: "/icono-192.png",
    image: d.imagen,
    data: { url: d.url || "/" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ws) => {
    for (const w of ws) { if ("focus" in w) { w.navigate(url); return w.focus(); } }
    return self.clients.openWindow(url);
  }));
});
