"use client";
import { useSesion } from "@/lib/sesion";
import { Aviso } from "@/components/ui";
import Equipo from "../Equipo";

// Piso de todo el equipo: administración, gerentes, RRHH y operaciones
export default function PisoEquipo() {
  const { usuario } = useSesion();
  if (!usuario) return null;
  if (!["admin", "gerente", "rrhh", "operaciones"].includes(usuario.rol)) return <Aviso tipo="info">Esta vista es para gerencia, RRHH y operaciones.</Aviso>;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <h1 className="font-serif text-4xl">Piso del equipo</h1>
      <Equipo admin={usuario.rol === "admin"} />
    </div>
  );
}
