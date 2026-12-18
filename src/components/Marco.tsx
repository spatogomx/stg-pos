"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import Logo from "./Logo";

// Quién ve cada opción: todos, gerentes y Gustavo (quien asigna mercancía), gerentes, o solo administración
type Quien = "todos" | "gerente_gus" | "gerente" | "admin" | "comisiones" | "crm";
const MENU: { href: string; txt: string; ver: Quien }[] = [
  { href: "/dashboard", txt: "Dashboard", ver: "admin" },
  { href: "/ventas", txt: "Ventas", ver: "todos" },
  { href: "/", txt: "Inicio", ver: "todos" },
  { href: "/venta", txt: "Caja", ver: "todos" },
  { href: "/apartados", txt: "Apartados", ver: "todos" },
  { href: "/agenda", txt: "Agenda de faciales", ver: "todos" },
  { href: "/recibos", txt: "Recibos", ver: "todos" },
  { href: "/clientes", txt: "Clientes", ver: "todos" },
  { href: "/crm", txt: "CRM", ver: "crm" },
  { href: "/demos", txt: "Demos", ver: "todos" },
  { href: "/inventario", txt: "Inventario", ver: "todos" },
  { href: "/turno", txt: "Abrir / cerrar día", ver: "todos" },
  { href: "/videos", txt: "Videos", ver: "todos" },
  { href: "/mi-stg", txt: "Mi STG", ver: "todos" },
  { href: "/traspasos", txt: "Traspasos", ver: "gerente_gus" },
  { href: "/checador", txt: "Checador", ver: "gerente_gus" },
  { href: "/autorizaciones", txt: "Autorizaciones", ver: "gerente" },
  { href: "/notificaciones", txt: "🔔", ver: "gerente" },
  { href: "/metricas", txt: "Métricas", ver: "admin" },
  { href: "/comisiones", txt: "Comisiones", ver: "comisiones" },
  { href: "/facturacion", txt: "Facturación", ver: "admin" },
  { href: "/proyecciones", txt: "Proyecciones", ver: "admin" },
  { href: "/admin", txt: "Administración", ver: "admin" },
];

export default function Marco({ children }: { children: ReactNode }) {
  const { cargando, usuario, ubicacion, turno, salir } = useSesion();
  const path = usePathname();
  const router = useRouter();
  const publica = path.startsWith("/tester/") || path.startsWith("/r/");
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
  const permitidaEnCelular = ["/mi-stg", "/notificaciones", "/dashboard", "/videos", "/clientes", "/crm", "/demos", "/autorizaciones"].includes(path);

  const esGerente = usuario.rol !== "asesor";
  const puedeVer = (q: Quien) => q === "todos" || usuario.rol === "admin" || (q === "gerente" && esGerente) || (q === "gerente_gus" && (esGerente || !!usuario.asigna_mercancia)) || (q === "comisiones" && !!usuario.ve_comisiones) || (q === "crm" && !!usuario.crm_rol);
  return (
    <div className="min-h-screen">
      <header className="bg-carbon text-stone-200">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
          <Link href="/"><Logo claro /></Link>
          <nav className="flex flex-wrap gap-1 text-sm">
            {MENU.filter((m) => puedeVer(m.ver) && (!enCelular || ["/mi-stg", "/notificaciones", "/dashboard", "/videos", "/clientes", "/crm", "/demos", "/autorizaciones"].includes(m.href))).map((m) => (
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
