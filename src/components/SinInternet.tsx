"use client";
import { useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { usePendientes, subirPendientes, descartarPendiente } from "@/lib/sinInternet";
import { $ } from "@/lib/fmt";

// Franja que avisa que no hay internet y cuántas ventas faltan de subir. Las sube sola.
export default function SinInternet() {
  const { usuario, funciones, turno } = useSesion();
  const { pend, enLinea } = usePendientes();
  const [ver, setVer] = useState(false);
  useEffect(() => {
    if (!usuario) return;
    subirPendientes();
    window.addEventListener("online", subirPendientes);
    const t = setInterval(subirPendientes, 30_000);
    return () => { window.removeEventListener("online", subirPendientes); clearInterval(t); };
  }, [usuario, turno]);
  if (!pend.length && (enLinea || !funciones.sin_internet)) return null;
  const total = pend.reduce((s, p) => s + p.total, 0), conError = pend.some((p) => p.error);
  const jefe = usuario?.rol === "admin" || usuario?.rol === "gerente";
  return (
    <div className={`print:hidden ${conError && enLinea ? "bg-[#7a2e22] text-white" : "bg-oro text-carbon"}`} role="status">
      <div className="mx-auto max-w-7xl px-5 py-2 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <b>{enLinea ? "Subiendo ventas guardadas" : "Sin internet"}</b>
          <span>{pend.length ? `${pend.length} ${pend.length === 1 ? "venta guardada" : "ventas guardadas"} en esta computadora (${$(total)}). Se suben solas.` : "Puedes seguir cobrando en Caja: las ventas se guardan aquí y se suben solas."}</span>
          {pend.length > 0 && <button className="underline" onClick={() => setVer(!ver)}>{ver ? "Ocultar" : "Ver"}</button>}
          {pend.length > 0 && enLinea && <button className="underline" onClick={() => subirPendientes()}>Subir ahora</button>}
        </div>
        {ver && <ul className="mt-2 space-y-1.5 pb-1">{pend.map((p) => (
          <li key={p.clave} className="rounded-lg bg-white/90 px-3 py-2 text-carbon">
            <b className="font-mono">{p.provisional}</b> · {new Date(p.hora).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · {$(p.total)} · {p.vendio}
            <div className="text-xs text-stone-600">{p.resumen}</div>
            {p.error && <div className="text-xs font-medium text-[#7a2e22]">No se pudo subir: {p.error}</div>}
            {p.error && jefe && <button className="text-xs text-[#7a2e22] underline" onClick={() => { if (confirm(`¿Borrar la venta ${p.provisional} de ${$(p.total)}? Solo si ya la registraste a mano. No se puede recuperar.`)) descartarPendiente(p.clave); }}>Ya la registré a mano, borrar</button>}
          </li>))}</ul>}
      </div>
    </div>
  );
}
