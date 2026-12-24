"use client";
/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import { emailDe } from "@/lib/supabase";
import { debeCambiar, AVISO_CAMBIO } from "@/lib/contrasenaTemporal";
import { clienteTemporal } from "@/lib/clienteTemporal";
import { fecha, errorTexto } from "@/lib/fmt";
import { avisar } from "@/lib/avisar";
import { Btn, Tarjeta, Aviso, Campo, inputCls } from "@/components/ui";

type Item = { producto_id: number; producto: string; sku: string; imagen: string | null; enviado: number | null; recibido: number | null; costo: number | null };
export type Traspaso = { id: number; enviado: string; recibido: string | null; estatus: string; notas: string | null; resolucion: string | null; costo_total: number | null;
  origen_id: number; origen: string; destino_id: number; destino: string; envio: string | null; recibio: string | null; dias: number; piezas: number | null; items: Item[] };
type T = Traspaso;

// ───────── Recibir a ciegas ─────────
export default function Recibir({ lista, onListo }: { lista: T[]; onListo: (m: { t: "ok" | "error"; m: string }) => void }) {
  const [conteo, setConteo] = useState<Record<string, string>>({});
  const [quien, setQuien] = useState(""); const [clave, setClave] = useState("");
  const [error, setError] = useState(""); const [enviando, setEnviando] = useState(false);
  if (lista.length === 0) return <Tarjeta><p className="py-6 text-center text-stone-500">No hay traspasos en camino a esta sucursal.</p></Tarjeta>;
  const recibir = async (t: T) => {
    setError("");
    const faltan = t.items.filter((i) => (conteo[`${t.id}-${i.producto_id}`] ?? "") === "");
    if (faltan.length) return setError("Escribe cuántas piezas llegaron de cada producto (0 si no llegó).");
    setEnviando(true);
    const c = clienteTemporal();
    const { error: e1 } = await c.auth.signInWithPassword({ email: emailDe(quien), password: clave }); setClave("");
    if (e1) { setEnviando(false); return setError("Usuario o contraseña incorrectos"); }
    if (await debeCambiar(c)) { c.auth.signOut().catch(() => {}); setEnviando(false); return setError(AVISO_CAMBIO); }
    const { data, error: e2 } = await c.rpc("recibir_traspaso", { p_id: t.id, p_items: t.items.map((i) => ({ producto_id: i.producto_id, cantidad: Number(conteo[`${t.id}-${i.producto_id}`]) })) });
    c.auth.signOut().catch(() => {}); setEnviando(false);
    if (e2) return setError(errorTexto(e2));
    const dif = (data as { diferencias: number }).diferencias;
    if (dif > 0) avisar("traspaso", t.id);
    setQuien("");
    onListo(dif > 0 ? { t: "error", m: `TR-${t.id} recibido con ${dif} producto(s) con diferencia. Ya se avisó a administración.` } : { t: "ok", m: `TR-${t.id} recibido completo.` });
  };
  return (
    <div className="space-y-4">{lista.map((t) => (
      <Tarjeta key={t.id} titulo={`TR-${t.id} · desde ${t.origen}`}>
        <p className="mb-3 text-sm text-stone-500">Enviado {fecha(t.enviado)} por {t.envio}{t.notas ? ` · ${t.notas}` : ""}. Abre la caja y cuenta lo que llegó de cada producto, sin adivinar: el sistema compara contra lo enviado.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{t.items.map((i) => (
          <label key={i.producto_id} className="flex items-center gap-3 rounded-xl border border-linea bg-white p-2">
            {i.imagen ? <img src={i.imagen} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <div className="h-12 w-12 rounded-lg bg-crema" />}
            <span className="flex-1 text-sm">{i.producto}<span className="block text-xs text-stone-400">{i.sku}</span></span>
            <input className="w-16 rounded-lg border border-linea px-2 py-1.5 text-center" inputMode="numeric" placeholder="?" value={conteo[`${t.id}-${i.producto_id}`] ?? ""}
              onChange={(e) => setConteo({ ...conteo, [`${t.id}-${i.producto_id}`]: e.target.value.replace(/\D/g, "") })} />
          </label>))}</div>
        {error && <div className="mt-3"><Aviso tipo="error">{error}</Aviso></div>}
        <form className="mt-4 grid gap-3 border-t border-crema pt-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" autoComplete="off" onSubmit={(e) => { e.preventDefault(); recibir(t); }}>
          <Campo label="Tu usuario"><input className={inputCls} value={quien} onChange={(e) => setQuien(e.target.value)} autoCapitalize="none" /></Campo>
          <Campo label="Tu contraseña"><input className={inputCls} type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" /></Campo>
          <Btn type="submit" disabled={enviando || !quien || !clave}>{enviando ? "Guardando…" : "Confirmar recepción"}</Btn>
        </form>
      </Tarjeta>))}</div>
  );
}

