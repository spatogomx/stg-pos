"use client";
import Usuarios from "@/components/Usuarios";
import { EquiposAutorizados } from "@/components/EquipoOperaciones";

export default function UsuariosPagina() {
  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">Usuarios</h1>
      <EquiposAutorizados />
      <Usuarios />
    </div>
  );
}
