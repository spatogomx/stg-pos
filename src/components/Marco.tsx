"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import Logo from "./Logo";

const MENU: { href: string; txt: string; admin?: boolean; gerente?: boolean; asigna?: boolean }[] = [
  { href: "/dashboard", txt: "Dashboard", admin: true },
  { href: "/ventas", txt: "Ventas", admin: true },
  { href: "/", txt: "Inicio" },
  { href: "/venta", txt: "Caja" },
  { href: "/apartados", txt: "Apartados" },
  { href: "/agenda", txt: "Agenda de faciales" },
  { href: "/recibos", txt: "Recibos" },
  { href: "/clientes", txt: "Clientes" },
  { href: "/inventario", txt: "Inventario" },
  { href: "/proyecciones", txt: "Proyecciones", asigna: true },
  { href: "/turno", txt: "Abrir / cerrar día" },
  { href: "/videos", txt: "Videos" },
  { href: "/mi-stg", txt: "Mi STG" },
  { href: "/notificaciones", txt: "🔔" },
  { href: "/traspasos", txt: "Traspasos", gerente: true },
  { href: "/checador", txt: "Checador" },
  { href: "/autorizaciones", txt: "Autorizaciones", gerente: true },
  { href: "/admin", txt: "Administración", admin: true },
];

export default function Marco({ children }: { children: ReactNode }) {
  const { cargando, usuario, ubicacion, turno, salir } = useSesion();
  const path = usePathname();
  const router = useRouter();
  const publica = path.startsWith("/tester/");
  const [esCelular, setEsCelular] = useState(false);
  useEffect(() => {
    const ver = () => setEsCelular(Math.min(window.innerWidth, window.innerHeight) < 600 && /Mobi|Android|iPhone/i.test(navigator.userAgent));
    ver(); window.addEventListener("resize", ver); return () => window.removeEventListener("resize", ver);
  }, []);   // página del celular para la foto del tester (sin sesión)

  useEffect(() => {
    if (!cargando && !usuario && path !== "/login" && !publica) router.replace("/login");
  }, [cargando, usuario, path, router, publica]);

  if (path === "/login" || publica) return <>{children}</>;
  if (cargando || !usuario) return <div className="p-10 text-center text-stone-500">Cargando…</div>;
  if (path.startsWith("/recibo/") || path.startsWith("/traspasos/hoja/")) return <>{children}</>;

  const enCelular = esCelular;
  const permitidaEnCelular = ["/mi-stg", "/notificaciones", "/dashboard", "/videos", "/clientes", "/autorizaciones"].includes(path);

  const esGerente = usuario.rol !== "asesor";
  return (
    <div className="min-h-screen">
      <header className="bg-carbon text-stone-200">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
          <Link href="/"><Logo claro /></Link>
          <nav className="flex flex-wrap gap-1 text-sm">
            {MENU.filter((m) => (!m.admin || usuario.rol === "admin") && (!m.gerente || esGerente) && (!m.asigna || usuario.rol === "admin" || !!usuario.asigna_mercancia) && (!enCelular || ["/mi-stg", "/notificaciones", "/dashboard", "/videos", "/clientes", "/autorizaciones"].includes(m.href))).map((m) => (
              <Link key={m.href} href={m.href}
                className={`rounded-full px-3.5 py-1.5 transition ${(path === m.href || (m.href !== "/" && path.startsWith(m.href + "/"))) ? "bg-oro text-carbon font-medium" : "text-stone-300 hover:text-oro-claro"}`}>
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
      <main className="mx-auto max-w-7xl p-5">
        {enCelular && !permitidaEnCelular ? (
          <div className="mx-auto max-w-sm rounded-2xl border border-linea bg-white p-6 text-center">
            <div className="font-serif text-2xl">La caja se usa en laptop o tablet</div>
            <p className="mt-2 text-sm text-stone-600">En el celular tienes Mi STG{usuario.rol === "admin" ? ", el Dashboard" : ""} y tus notificaciones.</p>
            <div className="mt-4 flex flex-col gap-2">
              <Link href="/mi-stg" className="rounded-xl bg-carbon py-3 text-oro-claro">Mi STG</Link>
              {usuario.rol === "admin" && <Link href="/dashboard" className="rounded-xl border border-linea py-3">Dashboard</Link>}
              <Link href="/notificaciones" className="rounded-xl border border-linea py-3">Notificaciones</Link>
            </div>
          </div>
        ) : children}
      </main>
    </div>
  );
}
