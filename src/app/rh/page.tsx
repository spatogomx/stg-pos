"use client";
import { Asistencia } from "../ventas/Control";

// RH: asistencia del checador (entradas, comidas y salidas con foto)
export default function RH() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif text-4xl">Recursos humanos</h1>
        <p className="mt-1 text-sm text-stone-500">Asistencia del checador: entradas, comidas y salidas de cada persona, con su foto.</p>
      </div>
      <Asistencia />
    </div>
  );
}
