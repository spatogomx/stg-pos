"use client";
import { useSesion } from "@/lib/sesion";
import { Aviso } from "@/components/ui";
import Equipo from "../Equipo";

// Piso de todo el equipo y todas las sucursales: solo administración
export default function PisoEquipo() {
  const { usuario } = useSesion();
  if (!usuario) return null;
  if (usuario.rol !== "admin") return <Aviso tipo="info">Esta vista es solo para administración.</Aviso>;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <h1 className="font-serif text-4xl">Piso del equipo</h1>
      <Equipo admin />
    </div>
  );
}
