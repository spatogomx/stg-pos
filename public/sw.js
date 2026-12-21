// Service worker de Spa To Go · Caja: recibe notificaciones y abre la app al tocarlas
const OFFLINE = "/offline.html";
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open("stg-v1").then((c) => c.add(OFFLINE)).catch(() => {})); });
// Si no hay internet al abrir una pantalla, se muestra un aviso en lugar de la página de error del navegador
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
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
