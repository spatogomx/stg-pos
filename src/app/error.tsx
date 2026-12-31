"use client";
import { useEffect } from "react";
import { reportarError } from "@/lib/errores";

// Si una pantalla truena: aviso claro y botón para seguir, en lugar de una página en blanco
export default function ErrorPantalla({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { reportarError(error.message || "La pantalla tronó", error.stack || ""); }, [error]);
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-linea bg-white p-6 text-center">
      <div className="font-serif text-2xl">Algo falló en esta pantalla</div>
      <p className="mt-2 text-sm text-stone-600">Ya se avisó a administración. Si estabas cobrando, revisa en Recibos si la venta quedó antes de repetirla.</p>
      <div className="mt-4 flex justify-center gap-2">
        <button onClick={reset} className="rounded-xl bg-carbon px-5 py-2.5 font-medium text-oro-claro">Volver a intentar</button>
        <a href="/recibos" className="rounded-xl border border-linea px-5 py-2.5">Ver recibos</a>
      </div>
    </div>
  );
}
