"use client";
import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from "react";
import { supabase } from "./supabase";
import { entrarEquipo } from "./equipoOperaciones";
import { conTiempo, esFallaDeRed, guardarCopia, leerCopia } from "./sinInternet";

export type Usuario = { id: string; usuario: string; nombre: string; rol: "asesor" | "gerente" | "admin" | "rrhh" | "logistica" | "cc_asesor" | "cc_gerente" | "operaciones"; nivel: string; esquema: string; asigna_mercancia?: boolean; ve_comisiones?: boolean; ve_pl?: boolean; crm_rol?: "agente" | "jefe" | null; cambiar_contrasena?: boolean; encargada_cabinas?: boolean; vende_sin_turno?: boolean; ve_rh?: boolean; ve_operaciones?: boolean };
export type Ubicacion = { id: number; nombre: string; tipo: string };
export type Turno = { id: number; efectivo_inicial: number; abierto: string } | null;

export type Funciones = Partial<Record<"sin_internet" | "cambios" | "conciliacion" | "alertas" | "rescate" | "recompra" | "sugerencias" | "resumen", boolean>>;
type Copia = { auth: string; usuario: Usuario; ubicaciones: Ubicacion[]; funciones: Funciones };

type Ctx = {
  funciones: Funciones;
  cambiarFunciones: (f: Funciones) => void;
  cargando: boolean;
  usuario: Usuario | null;
  ubicaciones: Ubicacion[];
  ubicacion: Ubicacion | null;
  elegirUbicacion: (id: number) => void;
  turno: Turno;
  refrescarTurno: () => Promise<void>;
  salir: () => Promise<void>;
};

const C = createContext<Ctx>({} as Ctx);
export const useSesion = () => useContext(C);

export function SesionProvider({ children }: { children: ReactNode }) {
  const [cargando, setCargando] = useState(true);
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [ubicaciones, setUbicaciones] = useState<Ubicacion[]>([]);
  const [ubicacionId, setUbicacionId] = useState<number | null>(null);
  const [turno, setTurno] = useState<Turno>(null);
  const [funciones, setFunciones] = useState<Funciones>({});

  const cargar = useCallback(async () => {
    let guardada: number | null = null;
    try { guardada = Number(localStorage.getItem("stg_ubicacion")) || null; } catch {}
    // Sin internet: se sigue con quien ya había entrado en esta computadora (solo si está prendido "Vender sin internet")
    const conCopia = (auth?: string) => {
      const c = leerCopia<Copia>("sesion");
      if (!c?.funciones?.sin_internet || (auth && c.auth !== auth)) return false;
      setUsuario(c.usuario); setUbicaciones(c.ubicaciones); setFunciones(c.funciones); setUbicacionId(guardada); setTurno(leerCopia<Turno>("turno_" + guardada)); setCargando(false);
      return true;
    };
    if (!navigator.onLine && conCopia()) return;
    const ms = leerCopia<Copia>("sesion")?.funciones?.sin_internet ? 8000 : 60_000;
    const { data: s, error: es } = await conTiempo(supabase.auth.getSession(), ms) as { data: { session: { user: { id: string } } | null } | null; error: { message?: string } | null };
    if (!s?.session) { if ((!navigator.onLine || esFallaDeRed(es)) && conCopia()) return; setUsuario(null); setCargando(false); return; }
    const { data: u, error: eu } = await conTiempo(supabase.from("usuarios").select("*")
      .eq("auth_id", s.session.user.id).single(), ms);
    if (eu && (!navigator.onLine || esFallaDeRed(eu)) && conCopia(s.session.user.id)) return;
    // Operaciones solo en su teléfono autorizado; en cualquier computadora sigue como asesor. La base aplica lo mismo.
    if (u?.ve_operaciones && u.rol === "asesor" && await entrarEquipo().catch(() => "nuevo") === "autorizado") u.rol = "operaciones";
    setUsuario((u as Usuario) || null);
    const [{ data: ub }, { data: fs }] = await Promise.all([supabase.from("ubicaciones").select("id,nombre,tipo").eq("activa", true).order("id"), supabase.rpc("funciones_activas")]);
    const f = (fs as Funciones) || {};
    setUbicaciones((ub as Ubicacion[]) || []); setFunciones(f);
    setUbicacionId(guardada);
    if (u && ub) guardarCopia("sesion", { auth: s.session.user.id, usuario: u, ubicaciones: ub, funciones: f });
    navigator.serviceWorker?.ready.then((r) => r.active?.postMessage(f.sin_internet ? "caja-sin-internet" : "quitar-caja")).catch(() => {});
    setCargando(false);
  }, []);

  useEffect(() => {
    cargar();
    // No llamar a Supabase dentro del callback (bloquea la sesión); se difiere al siguiente ciclo
    const { data } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === "SIGNED_IN" || evento === "SIGNED_OUT") setTimeout(() => { cargar(); }, 0);
    });
    return () => data.subscription.unsubscribe();
  }, [cargar]);

  const refrescarTurno = useCallback(async () => {
    if (!ubicacionId) { setTurno(null); return; }
    const { data, error } = await supabase.from("turnos").select("id,efectivo_inicial,abierto")
      .eq("ubicacion_id", ubicacionId).is("cerrado", null).order("abierto", { ascending: false }).limit(1);
    if (error) {   // sin red: no "cerrar" el día en pantalla por un error; al abrir la app se usa lo último que se supo
      if (leerCopia<Copia>("sesion")?.funciones?.sin_internet && (!navigator.onLine || esFallaDeRed(error))) setTurno((t) => t ?? leerCopia<Turno>("turno_" + ubicacionId));
      return;
    }
    const t = ((data || [])[0] as Turno) || null;
    setTurno(t); guardarCopia("turno_" + ubicacionId, t);
  }, [ubicacionId]);

  // Al regresar el internet se confirma la sesión de verdad
  useEffect(() => { window.addEventListener("online", cargar); return () => window.removeEventListener("online", cargar); }, [cargar]);

  // El día lo puede abrir otra computadora de la sucursal: se vuelve a consultar al entrar un usuario,
  // al regresar a la ventana y cada minuto, para que nadie vea "Día cerrado" cuando ya está abierto.
  useEffect(() => { refrescarTurno(); }, [refrescarTurno, usuario?.id]);
  useEffect(() => {
    const ver = () => { if (document.visibilityState === "visible") refrescarTurno(); };
    window.addEventListener("focus", ver); document.addEventListener("visibilitychange", ver);
    const t = setInterval(refrescarTurno, 60_000);
    return () => { window.removeEventListener("focus", ver); document.removeEventListener("visibilitychange", ver); clearInterval(t); };
  }, [refrescarTurno]);

  const elegirUbicacion = (id: number) => {
    try { localStorage.setItem("stg_ubicacion", String(id)); } catch {}
    setUbicacionId(id);
  };

  const salir = async () => { try { localStorage.removeItem("stg_copia_sesion"); } catch {} await supabase.auth.signOut(); setUsuario(null); };

  const ubicacion = ubicaciones.find((u) => u.id === ubicacionId) || null;
  return (
    <C.Provider value={{ funciones, cambiarFunciones: setFunciones, cargando, usuario, ubicaciones, ubicacion, elegirUbicacion, turno, refrescarTurno, salir }}>
      {children}
    </C.Provider>
  );
}
