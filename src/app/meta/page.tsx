"use client";
import Link from "next/link";
import { useSesion } from "@/lib/sesion";
import MetaEnVivo from "@/components/MetaEnVivo";

// Pantalla para dejar abierta en la sucursal (tablet o monitor)
export default function PantallaMeta() {
  const { ubicacion } = useSesion();
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="font-serif text-5xl">¡Vamos por la meta!</h1><Link href="/" className="text-sm text-stone-500 underline">Volver</Link></div>
      <MetaEnVivo ubicacionId={ubicacion?.id ?? null} grande />
    </div>
  );
}
