"use client";
import { useSesion } from "@/lib/sesion";
import { Aviso } from "@/components/ui";
import { AperturasCierres } from "../ventas/Control";

export default function Aperturas() {
  const { usuario } = useSesion();
  if (usuario?.rol !== "admin") return <Aviso tipo="info">Solo administración.</Aviso>;
  return <div className="space-y-4"><h1 className="font-serif text-4xl">Aperturas y cierres</h1><AperturasCierres /></div>;
}
