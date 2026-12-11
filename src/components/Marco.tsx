"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect } from "react";
import { useSesion } from "@/lib/sesion";
import Logo from "./Logo";

const MENU: { href: string; txt: string; admin?: boolean; gerente?: boolean }[] = [
  { href: "/", txt: "Inicio" },
  { href: "/venta", txt: "Vender" },
  { href: "/apartados", txt: "Apartados" },
  { href: "/agenda", txt: "Agenda de faciales" },
  { href: "/recibos", txt: "Recibos" },
  { href: "/inventario", txt: "Inventario" },
  { href: "/turno", txt: "Abrir / cerrar día" },
  { href: "/mi-stg", txt: "Mi STG" },
  { href: "/notificaciones", txt: "🔔" },
  { href: "/comisiones", txt: "Comisiones", admin: true },
  { href: "/admin", txt: "Administración", admin: true },
];

export default function Marco({ children }: { children: ReactNode }) {
  const { cargando, usuario, ubicacion, turno, salir } = useSesion();
  const path = usePathname();
  const router = useRouter();
  const publica = path.startsWith("/tester/");   // página del celular para la foto del tester (sin sesión)

  useEffect(() => {
    if (!cargando && !usuario && path !== "/login" && !publica) router.replace("/login");
  }, [cargando, usuario, path, router, publica]);

  if (path === "/login" || publica) return <>{children}</>;
  if (cargando || !usuario) return <div className="p-10 text-center text-stone-500">Cargando…</div>;

  const esGerente = usuario.rol !== "asesor";
  return (
    <div className="min-h-screen">
      <header className="bg-carbon text-stone-200">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
          <Link href="/"><Logo claro /></Link>
          <nav className="flex flex-wrap gap-1 text-sm">
            {MENU.filter((m) => (!m.admin || usuario.rol === "admin") && (!m.gerente || esGerente)).map((m) => (
              <Link key={m.href} href={m.href}
                className={`rounded-full px-3.5 py-1.5 transition ${path === m.href ? "bg-oro text-carbon font-medium" : "text-stone-300 hover:text-oro-claro"}`}>
                {m.txt}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="font-serif text-lg text-oro-claro">{ubicacion?.nombre || "Sin sucursal"}</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs ${turno ? "bg-oro/20 text-oro-claro ring-1 ring-oro/40" : "bg-white/10 text-stone-400"}`}>
              {turno ? "● Día abierto" : "Día cerrado"}
            </span>
            <span className="text-stone-400">{usuario.nombre}</span>
            <button onClick={salir} className="text-stone-500 underline-offset-2 hover:text-oro-claro hover:underline">Salir</button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl p-5">{children}</main>
    </div>
  );
}
