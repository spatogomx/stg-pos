"use client";
import { useState } from "react";
import SolicitarFactura from "./SolicitarFactura";

export default function FacturaCliente({ token, estado }: { token: string; estado: string | null }) {
  const [abierto, setAbierto] = useState(false);
  if (estado) return <p className="mx-auto mt-4 max-w-sm text-center text-sm text-stone-600">Tu factura ya está {estado === "emitida" ? "emitida y enviada a tu correo" : "en proceso"}.</p>;
  return (
    <div className="mx-auto mt-4 max-w-sm print:hidden">
      {abierto ? <SolicitarFactura enviar={async (d) => {
        const r = await fetch("/api/factura", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, datos: d }) });
        return r.ok ? null : ((await r.json().catch(() => ({}))).error || "No se pudo enviar");
      }} /> : <button onClick={() => setAbierto(true)} className="w-full rounded-xl border border-linea bg-white px-4 py-2 text-sm">¿Necesitas factura? Solicítala aquí</button>}
    </div>
  );
}
