// Cuando algo truena en la app, se guarda en la base y se le avisa a administración. Nunca estorba al que está usando la pantalla.
const vistos = new Map<string, number>();
const RUIDO = /ResizeObserver|Failed to fetch|Load failed|NetworkError|network error|AbortError|aborted|timed out|TimeoutError|chrome-extension|moz-extension|Script error/i;

export async function reportarError(mensaje: string, detalle = "") {
  try {
    if (typeof window === "undefined" || !mensaje || !navigator.onLine || RUIDO.test(mensaje)) return;
    const pantalla = window.location.pathname.replace(/\/r\/.+/, "/r/…").replace(/\d+/g, "#"), k = mensaje + pantalla;
    if (Date.now() - (vistos.get(k) || 0) < 60_000 || vistos.size > 30) return;
    vistos.set(k, Date.now());
    const { supabase } = await import("./supabase");
    const { data } = await supabase.rpc("registrar_error", { p: { mensaje, detalle, pantalla, ubicacion_id: localStorage.getItem("stg_ubicacion") || "" } });
    const e = data as { id: number; nuevo: boolean } | null;
    if (e?.nuevo) (await import("./avisar")).avisar("error_app", e.id);
  } catch {}
}

// Fallas de la base que no son reglas del negocio ("Abre el día", "Falta por cobrar") ni permisos normales
export async function fallaDeSupabase(r: Response) {
  try {
    if (!r.url.includes("/rest/v1/") || r.url.includes("registrar_error")) return;
    const c = (await r.clone().json().catch(() => ({}))) as { code?: string; message?: string };
    const donde = new URL(r.url).pathname.replace("/rest/v1/", "");
    if (r.status >= 500 || (c.code !== "42501" && /^(22|23|42|54|57)/.test(c.code || ""))) reportarError(`La base falló en ${donde}: ${c.message || r.status}`, `código ${c.code || r.status}`);
  } catch {}
}
