import { supabase } from "./supabase";

// Avisa al servidor que pasó algo; él decide si hay que notificar y a quién. No bloquea la pantalla.
export async function avisar(tipo: string, id: number | string) {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    fetch("/api/notificar", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ tipo, id }), keepalive: true }).catch(() => {});
  } catch {}
}
