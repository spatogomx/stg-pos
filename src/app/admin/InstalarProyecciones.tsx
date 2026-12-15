"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";

const PASOS = [
  { n: "1", t: "Paso 1 — Crear el modelo", d: "Crea el esquema de proyecciones (tablas, cálculos y vistas)." },
  { n: "2", t: "Paso 2 — Cargar datos de Lía", d: "Carga el Excel de Lía con corte al 23-nov: productos, costos, existencias, historial y temporadas." },
  { n: "3", t: "Paso 3 — Conectar con la app", d: "Cada venta, tester, traspaso y ajuste de la app alimenta solo las proyecciones. También carga las ventas del 24-nov a hoy." },
];

export default function InstalarProyecciones() {
  const [estado, setEstado] = useState<Record<string, string>>({});
  async function copiar(n: string) {
    setEstado((e) => ({ ...e, [n]: "Copiando…" }));
    try {
      const { data } = await supabase.auth.getSession();
      const r = await fetch(`/api/proyecciones/sql?paso=${n}`, { headers: { Authorization: `Bearer ${data.session?.access_token}` } });
      if (!r.ok) throw new Error((await r.json()).error);
      await navigator.clipboard.writeText(await r.text());
      setEstado((e) => ({ ...e, [n]: "✓ Copiado. Pégalo en Supabase → SQL Editor → New query y dale Run." }));
    } catch (e) {
      setEstado((s) => ({ ...s, [n]: "No se pudo copiar: " + (e as Error).message }));
    }
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-600">Se corre una sola vez, en orden. Cada botón copia el código completo; tú solo lo pegas en Supabase y das Run. Espera el “Success” antes de pasar al siguiente.</p>
      {PASOS.map((p) => (
        <div key={p.n} className="rounded-2xl border border-stone-200 bg-white p-4 flex flex-wrap items-center gap-4">
          <div className="flex-1 min-w-60">
            <p className="font-medium">{p.t}</p>
            <p className="text-sm text-stone-500">{p.d}</p>
            {estado[p.n] && <p className="mt-1 text-sm text-emerald-700">{estado[p.n]}</p>}
          </div>
          <button onClick={() => copiar(p.n)} className="rounded-xl bg-carbon text-oro-claro px-4 py-2">Copiar paso {p.n}</button>
        </div>
      ))}
      <p className="text-sm text-stone-500">Al terminar, entra al menú <b>Proyecciones</b>.</p>
      <div className="mt-6 border-t border-linea pt-4">
        <p className="mb-2 font-medium">Actualizaciones de la app</p>
        <div className="rounded-2xl border border-stone-200 bg-white p-4 flex flex-wrap items-center gap-4">
          <div className="flex-1 min-w-60">
            <p className="font-medium">15-dic · Recibo nuevo, control de caja y traspasos</p>
            <p className="text-sm text-stone-500">Folio 1-DDMMAA-1n, datos del recibo por sucursal, arqueo ciego, bitácora, autorizaciones, cancelaciones, checador y traspasos.</p>
            {estado["act-15dic"] && <p className="mt-1 text-sm text-emerald-700">{estado["act-15dic"]}</p>}
          </div>
          <button onClick={() => copiar("act-15dic")} className="rounded-xl bg-carbon text-oro-claro px-4 py-2">Copiar actualización</button>
        </div>
      </div>
    </div>
  );
}
