"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect } from "react";
import { useSesion } from "@/lib/sesion";

const MENU = [
  { href: "/", txt: "Inicio" },
  { href: "/venta", txt: "Vender" },
  { href: "/apartados", txt: "Apartados" },
  { href: "/recibos", txt: "Recibos" },
  { href: "/inventario", txt: "Inventario" },
  { href: "/turno", txt: "Abrir / cerrar día" },
  { href: "/comisiones", txt: "Comisiones", gerente: true },
  { href: "/admin", txt: "Administración", admin: true },
];

export default function Marco({ children }: { children: ReactNode }) {
  const { cargando, usuario, ubicacion, turno, salir } = useSesion();
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!cargando && !usuario && path !== "/login") router.replace("/login");
  }, [cargando, usuario, path, router]);

  if (path === "/login") return <>{children}</>;
  if (cargando || !usuario) return <div className="p-10 text-center text-stone-500">Cargando…</div>;

  const esGerente = usuario.rol !== "asesor";
  return (
    <div className="min-h-screen">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <span className="font-bold text-teal-800">Spa To Go · Caja</span>
          <nav className="flex flex-wrap gap-1 text-sm">
            {MENU.filter((m) => (!m.admin || usuario.rol === "admin") && (!m.gerente || esGerente)).map((m) => (
              <Link key={m.href} href={m.href}
                className={`rounded-md px-3 py-1.5 ${path === m.href ? "bg-teal-700 text-white" : "text-stone-700 hover:bg-stone-100"}`}>
                {m.txt}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm text-stone-600">
            <span>{ubicacion?.nombre || "Sin sucursal"}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs ${turno ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-700"}`}>
              {turno ? "Día abierto" : "Día cerrado"}
            </span>
            <span>{usuario.nombre}</span>
            <button onClick={salir} className="text-stone-500 underline">Salir</button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4">{children}</main>
    </div>
  );
}
