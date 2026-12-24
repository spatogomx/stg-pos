"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import Logo from "./Logo";

// Quién ve cada opción: todos, gerentes y Gustavo (quien asigna mercancía), gerentes, o solo administración
type Quien = "todos" | "solo_no_admin" | "gerente_gus" | "gerente" | "admin" | "comisiones" | "crm" | "pl";
type Item = { href: string; txt: string; ver: Quien };
// Menú agrupado: cada grupo se abre como lista. Los asesores lo ven plano. Caja va como botón fijo.
const GRUPOS: { nombre: string; items: Item[] }[] = [
  { nombre: "Sucursal", items: [
    { href: "/", txt: "Inicio", ver: "todos" },
    { href: "/turno", txt: "Abrir / cerrar día", ver: "todos" },
    { href: "/apartados", txt: "Apartados", ver: "todos" },
    { href: "/agenda", txt: "Agenda de faciales", ver: "todos" },
    { href: "/recibos", txt: "Recibos", ver: "todos" },
    { href: "/clientes", txt: "Clientes", ver: "todos" },
    { href: "/piso", txt: "Métricas del asesor", ver: "todos" },
    { href: "/checador", txt: "Checador", ver: "todos" },
    { href: "/ventas", txt: "Mis ventas", ver: "solo_no_admin" },
    { href: "/videos", txt: "Academia", ver: "todos" },
    { href: "/mi-stg", txt: "Mi STG", ver: "todos" },
  ] },
  { nombre: "Mercancía", items: [
    { href: "/inventario", txt: "Inventario", ver: "todos" },
    { href: "/traspasos", txt: "Traspasos", ver: "gerente_gus" },
    { href: "/proyecciones", txt: "Proyecciones y pedidos", ver: "admin" },
  ] },
  { nombre: "Operación", items: [
    { href: "/autorizaciones", txt: "Autorizaciones", ver: "gerente" },
  ] },
  { nombre: "Reportes", items: [
    { href: "/dashboard", txt: "Dashboard", ver: "admin" },
    { href: "/pl", txt: "Estado de resultados", ver: "pl" },
    { href: "/ventas", txt: "Ventas", ver: "admin" },
    { href: "/metricas", txt: "Métricas", ver: "admin" },
    { href: "/piso/equipo", txt: "Piso del equipo", ver: "admin" },
  ] },
  { nombre: "Administración", items: [
    { href: "/facturacion", txt: "Facturación", ver: "admin" },
    { href: "/comisiones", txt: "Comisiones", ver: "comisiones" },
    { href: "/aperturas", txt: "Aperturas y cierres", ver: "admin" },
    { href: "/crm", txt: "CRM", ver: "crm" },
    { href: "/admin", txt: "Configuración", ver: "admin" },
  ] },
];
// Para usar la sucursal primero se abre el día
const REQUIERE_DIA = ["/venta", "/apartados", "/recibos", "/agenda", "/clientes"];
const EN_CELULAR = ["/mi-stg", "/notificaciones", "/dashboard", "/videos", "/clientes", "/crm", "/piso", "/autorizaciones"];

export default function Marco({ children }: { children: ReactNode }) {
  const { cargando, usuario, ubicacion, turno, salir } = useSesion();
  const path = usePathname();
  const router = useRouter();
  const publica = path.startsWith("/tester/") || path.startsWith("/r/") || path === "/instalar";
  const [esCelular, setEsCelular] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  useEffect(() => { setAbierto(null); }, [path]);
  useEffect(() => {
    if (!abierto) return;
    const cerrar = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest("[data-menu]")) setAbierto(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(null); };
    document.addEventListener("click", cerrar); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("click", cerrar); document.removeEventListener("keydown", esc); };
  }, [abierto]);
  useEffect(() => {
    const ver = () => setEsCelular(Math.min(window.innerWidth, window.innerHeight) < 600 && /Mobi|Android|iPhone/i.test(navigator.userAgent));
    ver(); window.addEventListener("resize", ver); return () => window.removeEventListener("resize", ver);
  }, []);   // página del celular para la foto del tester (sin sesión)

  useEffect(() => {
    if (!cargando && !usuario && path !== "/login" && !publica) router.replace("/login");
  }, [cargando, usuario, path, router, publica]);

  if (path === "/login" || publica) return <>{children}</>;
  if (cargando || !usuario) return <div className="p-10 text-center text-stone-500">Cargando…</div>;
  if (path.startsWith("/recibo/") || path.startsWith("/traspasos/hoja/") || path.startsWith("/lista-conteo/")) return <>{children}</>;

  const enCelular = esCelular;
  const permitidaEnCelular = EN_CELULAR.includes(path);

  const esGerente = usuario.rol !== "asesor";
  const puedeVer = (q: Quien) => q === "todos" || (q === "solo_no_admin" ? usuario.rol !== "admin" : usuario.rol === "admin") || (q === "gerente" && esGerente) || (q === "gerente_gus" && (esGerente || !!usuario.asigna_mercancia)) || (q === "comisiones" && !!usuario.ve_comisiones) || (q === "crm" && !!usuario.crm_rol) || (q === "pl" && !!usuario.ve_pl);
  return (
    <div className="min-h-screen">
      <header className="bg-carbon text-stone-200">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
          <Link href="/"><Logo claro /></Link>
          {!enCelular && <Link href="/venta" className={`rounded-full px-4 py-1.5 text-sm font-semibold ring-1 transition ${path === "/venta" ? "bg-oro text-carbon ring-oro" : "bg-oro/15 text-oro-claro ring-oro/50 hover:bg-oro hover:text-carbon"}`}>Caja</Link>}
          <nav className="flex flex-wrap items-center gap-1 text-sm">
            {(() => {
              const activo = (h: string) => path === h || (h !== "/" && path.startsWith(h + "/"));
              const grupos = GRUPOS.map((g) => ({ ...g, items: g.items.filter((m) => puedeVer(m.ver) && (!enCelular || EN_CELULAR.includes(m.href)) && (m.href !== "/videos" || enCelular)) })).filter((g) => g.items.length);
              const liga = (m: Item, enLista = false) => (
                <Link key={m.href + m.txt} href={m.href}
                  className={enLista
                    ? `block rounded-lg px-3 py-2 ${activo(m.href) ? "bg-oro/15 font-medium text-carbon" : "text-stone-700 hover:bg-crema"}`
                    : `rounded-full px-3.5 py-1.5 transition ${activo(m.href) ? "bg-oro text-carbon font-medium" : "text-stone-300 hover:text-oro-claro"}`}>
                  {m.href === "/turno" ? (turno ? "Cerrar día" : "Abrir día") : m.txt}
                </Link>);
              if (grupos.length <= 1 || !esGerente) return grupos.flatMap((g) => g.items.map((m) => liga(m)));
              return grupos.map((g) => {
                const aqui = g.items.some((m) => activo(m.href));
                return (
                  <div key={g.nombre} className="relative" data-menu>
                    <button onClick={() => setAbierto(abierto === g.nombre ? null : g.nombre)}
                      className={`rounded-full px-3.5 py-1.5 transition ${aqui ? "bg-oro text-carbon font-medium" : "text-stone-300 hover:text-oro-claro"}`}>
                      {g.nombre} <span className="text-[10px]">▾</span>
                    </button>
                    {abierto === g.nombre && (
                      <div className="absolute left-0 z-40 mt-2 min-w-[13rem] rounded-xl border border-linea bg-white p-1.5 shadow-xl">
                        {g.items.map((m) => liga(m, true))}
                      </div>)}
                  </div>);
              });
            })()}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="font-serif text-lg text-oro-claro">{ubicacion?.nombre || "Sin sucursal"}</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs ${turno ? "bg-oro/20 text-oro-claro ring-1 ring-oro/40" : "bg-white/10 text-stone-400"}`}>
              {turno ? "● Día abierto" : "Día cerrado"}
            </span>
            {esGerente && <Link href="/notificaciones" title="Notificaciones" className={`rounded-full px-2 py-1 ${path === "/notificaciones" ? "bg-oro" : "hover:bg-white/10"}`}>🔔</Link>}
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
        ) : path === "/videos" && !enCelular ? (
          <div className="mx-auto max-w-sm rounded-2xl border border-linea bg-white p-6 text-center">
            <div className="font-serif text-2xl">La Academia se ve en tu teléfono</div>
            <p className="mt-2 text-sm text-stone-600">Entra a la app desde tu celular para ver los videos.</p>
          </div>
        ) : REQUIERE_DIA.includes(path) && !turno && !enCelular && !(usuario.rol === "admin" && path !== "/venta") ? (
          <div className="mx-auto max-w-md rounded-2xl border border-linea bg-white p-6 text-center">
            <div className="font-serif text-2xl">{ubicacion ? `Abre el día en ${ubicacion.nombre}` : "Elige la sucursal de esta computadora"}</div>
            <p className="mt-2 text-sm text-stone-600">{ubicacion ? "Para usar la sucursal primero hay que abrir el día: contar el inventario y el efectivo inicial." : "Se elige una sola vez en Inicio."}</p>
            <Link href={ubicacion ? "/turno" : "/"} className="mt-4 inline-block rounded-xl bg-carbon px-6 py-3 font-medium text-oro-claro">{ubicacion ? "Abrir el día" : "Ir a Inicio"}</Link>
          </div>
        ) : children}
      </main>
    </div>
  );
}
