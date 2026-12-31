"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { esTelefono } from "@/lib/equipoOperaciones";
import Logo from "./Logo";
import AyudaSeccion from "./AyudaSeccion";
import SinInternet from "./SinInternet";
import { puedeEntrar, inicioDe, sinAbrirDia, esGerenteRol } from "@/lib/permisos";

// Quién ve cada opción: todos, gerentes y Gustavo (quien asigna mercancía), gerentes, o solo administración
type Quien = "todos" | "comisionista" | "gerente_gus" | "gerente" | "admin" | "comisiones" | "crm" | "pl";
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
    { href: "/videos", txt: "Academia", ver: "todos" },
    { href: "/mi-stg", txt: "Mi STG", ver: "comisionista" },
  ] },
  { nombre: "Mercancía", items: [
    { href: "/inventario", txt: "Inventario", ver: "todos" },
    { href: "/traspasos", txt: "Traspasos", ver: "gerente_gus" },
    { href: "/pedidos", txt: "Pedidos de proveedor", ver: "todos" },
    { href: "/proyecciones", txt: "Proyecciones y pedidos", ver: "todos" },
  ] },
  { nombre: "Operación", items: [
    { href: "/operaciones", txt: "Tablero de Operaciones", ver: "todos" },
    { href: "/autorizaciones", txt: "Autorizaciones", ver: "gerente" },
  ] },
  { nombre: "Reportes", items: [
    { href: "/dashboard", txt: "Dashboard", ver: "admin" },
    { href: "/resumen", txt: "Resumen de ayer", ver: "admin" },
    { href: "/control", txt: "Control del dinero", ver: "admin" },
    { href: "/pl", txt: "Estado de resultados", ver: "pl" },
    { href: "/ventas", txt: "Ventas", ver: "admin" },
    { href: "/metricas", txt: "Métricas", ver: "admin" },
    { href: "/piso/equipo", txt: "Piso del equipo", ver: "admin" },
  ] },
  { nombre: "Administración", items: [
    { href: "/facturacion", txt: "Facturación", ver: "admin" },
    { href: "/comisiones", txt: "Comisiones", ver: "comisiones" },
    { href: "/rh", txt: "RH", ver: "todos" },
    { href: "/aperturas", txt: "Aperturas y cierres", ver: "admin" },
    { href: "/retiros", txt: "Bitácora de retiros", ver: "admin" },
    { href: "/crm", txt: "CRM", ver: "crm" },
    { href: "/seguimiento-recibos", txt: "Recibos (seguimiento)", ver: "todos" },
    { href: "/usuarios", txt: "Usuarios", ver: "todos" },
    { href: "/admin", txt: "Configuración", ver: "admin" },
    { href: "/sistema", txt: "Sistema", ver: "admin" },
  ] },
];
// Para usar la sucursal primero se abre el día
const REQUIERE_DIA = ["/venta", "/apartados", "/recibos", "/agenda", "/clientes"];
const EN_CELULAR = ["/rh", "/mi-stg", "/notificaciones", "/dashboard", "/videos", "/clientes", "/crm", "/piso", "/autorizaciones", "/operaciones"];

export default function Marco({ children }: { children: ReactNode }) {
  const { cargando, usuario, ubicacion, turno, salir, funciones } = useSesion();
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

  useEffect(() => {
    if (!usuario) return;
    // Tom y Yuval (admin) arrancan en el Dashboard la primera vez que abren la app en esta sesión;
    // después "Inicio" sí lleva a la pantalla de sucursal.
    if (usuario.rol === "admin") {
      let visto = false;
      try { visto = sessionStorage.getItem("stg_inicio_admin") === "1"; sessionStorage.setItem("stg_inicio_admin", "1"); } catch {}
      if (path === "/" && !visto) router.replace("/dashboard");
      return;
    }
    if (path !== "/") return;
    if (usuario.rol === "operaciones" && esTelefono()) {   // la primera vez abre en su tablero; después "Más" sí llega a Inicio
      let visto = false;
      try { visto = sessionStorage.getItem("stg_inicio_op") === "1"; sessionStorage.setItem("stg_inicio_op", "1"); } catch {}
      if (!visto) router.replace("/operaciones");
      return;
    }
    const ini = inicioDe(usuario.rol, !!ubicacion);
    if (ini !== "/") router.replace(ini);
  }, [usuario, path, ubicacion, router]);

  if (path === "/login" || publica) return <>{children}</>;
  if (cargando || !usuario) return <div className="p-10 text-center text-stone-500">Cargando…</div>;
  if (path.startsWith("/recibo/") || path.startsWith("/traspasos/hoja/") || path.startsWith("/lista-conteo/")) return <>{children}</>;

  const enCelular = esCelular;
  // Dirección y operaciones (Tom, Yuval, Joseph) ven todo desde el celular, menos cobrar y abrir/cerrar caja
  const libreEnCelular = ["admin", "operaciones"].includes(usuario.rol) || !!usuario.vende_sin_turno;
  const SOLO_CAJA = ["/venta", "/turno"];
  const enCel = (r: string) => EN_CELULAR.includes(r) || (libreEnCelular && !SOLO_CAJA.includes(r));
  const permitidaEnCelular = enCel(path);
  const opCel = enCelular && usuario.rol === "operaciones";   // Operaciones en el teléfono: su propia vista, con botones abajo

  const esGerente = esGerenteRol(usuario.rol) || usuario.rol === "rrhh" || usuario.rol === "logistica";
  const extra = { crm: !!usuario.crm_rol, comisiones: !!usuario.ve_comisiones, pl: !!usuario.ve_pl, asignaMercancia: !!usuario.asigna_mercancia, enSucursal: !!ubicacion, rh: !!usuario.ve_rh, vende: !!usuario.vende_sin_turno };
  const entra = puedeEntrar(usuario.rol, path, extra);
  // Los asesores ven sus ventas en Mi STG, con su contraseña; "Ventas" es solo de administración
  const apagada = (h: string) => (h === "/resumen" && !funciones.resumen) || (h === "/control" && !funciones.conciliacion && !funciones.alertas);
  const puedeVer = (q: Quien, m?: Item) => !m || (!apagada(m.href) && puedeEntrar(usuario.rol, m.href, extra) && (q !== "comisionista" || usuario.rol !== "cc_gerente") && !(m.href === "/ventas" && q === "admin" && usuario.rol !== "admin"));
  return (
    <div className="min-h-screen">
      {opCel ? (
        <header className="flex items-center justify-between bg-carbon px-4 py-2.5 text-stone-200">
          <Link href="/operaciones"><Logo claro /></Link>
          <div className="flex items-center gap-4 text-sm"><Link href="/notificaciones" title="Notificaciones" className={`rounded-full px-2 py-1 ${path === "/notificaciones" ? "bg-oro" : ""}`}>🔔</Link><button onClick={salir} className="text-stone-400">Salir</button></div>
        </header>
      ) : (
      <header className="bg-carbon text-stone-200">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
          <Link href={usuario.rol === "admin" ? "/dashboard" : "/"}><Logo claro /></Link>
          {usuario.rol === "admin" && <Link href="/dashboard" className={`rounded-full px-4 py-1.5 text-sm font-semibold ring-1 transition ${path === "/dashboard" ? "bg-oro text-carbon ring-oro" : "bg-oro/15 text-oro-claro ring-oro/50 hover:bg-oro hover:text-carbon"}`}>Dashboard</Link>}
          {!enCelular && usuario.rol === "admin" && <Link href="/venta" className={`rounded-full px-3.5 py-1.5 text-sm transition ${path === "/venta" ? "bg-oro text-carbon font-medium" : "text-stone-300 ring-1 ring-stone-600 hover:text-oro-claro"}`}>Caja</Link>}
          {!enCelular && (["asesor", "gerente"].includes(usuario.rol) || (usuario.vende_sin_turno && usuario.rol !== "admin")) && <Link href="/venta" className={`rounded-full px-4 py-1.5 text-sm font-semibold ring-1 transition ${path === "/venta" ? "bg-oro text-carbon ring-oro" : "bg-oro/15 text-oro-claro ring-oro/50 hover:bg-oro hover:text-carbon"}`}>Caja</Link>}
          <nav className="flex flex-wrap items-center gap-1 text-sm">
            {(() => {
              // Una ruta "abuela" (/piso) no se marca si hay una más específica en el menú (/piso/equipo)
              const todas = GRUPOS.flatMap((g) => g.items.map((m) => m.href));
              const activo = (h: string) => path === h || (h !== "/" && path.startsWith(h + "/") && !todas.some((o) => o !== h && o.startsWith(h + "/") && (path === o || path.startsWith(o + "/"))));
              const grupos = (usuario.rol === "admin" ? [...GRUPOS].sort((a, b) => (b.nombre === "Reportes" ? 1 : 0) - (a.nombre === "Reportes" ? 1 : 0)) : GRUPOS).map((g) => ({ ...g, items: g.items.filter((m) => puedeVer(m.ver, m) && (!enCelular || enCel(m.href)) && (m.href !== "/videos" || enCelular)) })).filter((g) => g.items.length);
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
                      <div className={`${enCelular ? "fixed inset-x-4 max-h-[70vh] overflow-y-auto" : "absolute left-0 min-w-[13rem]"} z-40 mt-2 rounded-xl border border-linea bg-white p-1.5 shadow-xl`}>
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
            {puedeEntrar(usuario.rol, "/notificaciones") && <Link href="/notificaciones" title="Notificaciones" className={`rounded-full px-2 py-1 ${path === "/notificaciones" ? "bg-oro" : "hover:bg-white/10"}`}>🔔</Link>}
            <span className="text-stone-400">{usuario.nombre}</span>
            <button onClick={salir} className="text-stone-500 underline-offset-2 hover:text-oro-claro hover:underline">Salir</button>
          </div>
        </div>
      </header>
      )}
      <SinInternet />
      <main className={opCel ? "p-4 pb-28" : "mx-auto max-w-7xl p-5"}>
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
        ) : !entra ? (
          <div className="mx-auto max-w-md rounded-2xl border border-linea bg-white p-6 text-center">
            <div className="font-serif text-2xl">Esta sección no es para tu puesto</div>
            <p className="mt-2 text-sm text-stone-600">{usuario.rol === "logistica" && !ubicacion ? "La parte de sucursal se usa desde la computadora de cada sucursal." : "Si la necesitas, pídele acceso a dirección."}</p>
            <Link href={inicioDe(usuario.rol, !!ubicacion)} className="mt-4 inline-block rounded-xl bg-carbon px-6 py-3 font-medium text-oro-claro">Ir a mi inicio</Link>
          </div>
        ) : REQUIERE_DIA.includes(path) && !turno && !enCelular && !usuario.vende_sin_turno && !(sinAbrirDia(usuario.rol) && path !== "/venta") ? (
          <div className="mx-auto max-w-md rounded-2xl border border-linea bg-white p-6 text-center">
            <div className="font-serif text-2xl">{ubicacion ? `Abre el día en ${ubicacion.nombre}` : "Elige la sucursal de esta computadora"}</div>
            <p className="mt-2 text-sm text-stone-600">{ubicacion ? "Para usar la sucursal primero hay que abrir el día: contar el inventario y el efectivo inicial." : "Se elige una sola vez en Inicio."}</p>
            <Link href={ubicacion ? "/turno" : "/"} className="mt-4 inline-block rounded-xl bg-carbon px-6 py-3 font-medium text-oro-claro">{ubicacion ? "Abrir el día" : "Ir a Inicio"}</Link>
          </div>
        ) : usuario.cambiar_contrasena && path !== "/mi-stg" ? (
          <div className="mx-auto max-w-md rounded-2xl border border-linea bg-white p-6 text-center">
            <div className="font-serif text-2xl">Primero crea tu contraseña</div>
            <p className="mt-2 text-sm text-stone-600">Entraste con la contraseña temporal. Entra a Mi STG con ella y crea la tuya; después ya puedes usar todo.</p>
            <Link href="/mi-stg" className="mt-4 inline-block rounded-xl bg-carbon px-6 py-3 font-medium text-oro-claro">Ir a Mi STG</Link>
          </div>
        ) : <>{!opCel && <AyudaSeccion path={path} />}{children}</>}
      </main>
      {opCel && (
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-linea bg-white pb-[env(safe-area-inset-bottom)] text-center text-xs">
          {[["/operaciones", "Tablero"], ["/recibos", "Recibos"], ["/autorizaciones", "Autorizar"], ["/rh", "Asistencia"], ["/", "Más"]].map(([h, n]) => (
            <Link key={h} href={h} className={`border-t-2 py-4 ${path === h ? "border-oro font-semibold text-carbon" : "border-transparent text-stone-500"}`}>{n}</Link>))}
        </nav>
      )}
    </div>
  );
}
