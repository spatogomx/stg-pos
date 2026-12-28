"use client";
import { Asistencia } from "../ventas/Control";

// Registro del checador: entradas, comidas y salidas de cada persona (solo administración)
export default function RegistroChecador() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif text-4xl">Registro del checador</h1>
        <p className="mt-1 text-sm text-stone-500">Entradas, comidas y salidas de cada persona, con su foto.</p>
      </div>
      <Asistencia />
    </div>
  );
}
