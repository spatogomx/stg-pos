"use client";
import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from "react";
import { supabase } from "./supabase";

export type Usuario = { id: string; usuario: string; nombre: string; rol: "asesor" | "gerente" | "admin" | "rrhh" | "logistica" | "cc_asesor" | "cc_gerente" | "operaciones"; nivel: string; esquema: string; asigna_mercancia?: boolean; ve_comisiones?: boolean; ve_pl?: boolean; crm_rol?: "agente" | "jefe" | null; cambiar_contrasena?: boolean; encargada_cabinas?: boolean; vende_sin_turno?: boolean; ve_rh?: boolean };
export type Ubicacion = { id: number; nombre: string; tipo: string };
export type Turno = { id: number; efectivo_inicial: number; abierto: string } | null;

type Ctx = {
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

  const cargar = useCallback(async () => {
    const { data: s } = await supabase.auth.getSession();
    if (!s.session) { setUsuario(null); setCargando(false); return; }
    const { data: u } = await supabase.from("usuarios").select("*")
      .eq("auth_id", s.session.user.id).single();
    setUsuario((u as Usuario) || null);
    const { data: ub } = await supabase.from("ubicaciones").select("id,nombre,tipo").eq("activa", true).order("id");
    setUbicaciones((ub as Ubicacion[]) || []);
    let guardada: number | null = null;
    try { guardada = Number(localStorage.getItem("stg_ubicacion")) || null; } catch {}
    setUbicacionId(guardada);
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
    if (error) return;   // sin red: no "cerrar" el día en pantalla por un error
    setTurno(((data || [])[0] as Turno) || null);
  }, [ubicacionId]);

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

  const salir = async () => { await supabase.auth.signOut(); setUsuario(null); };

  const ubicacion = ubicaciones.find((u) => u.id === ubicacionId) || null;
  return (
    <C.Provider value={{ cargando, usuario, ubicaciones, ubicacion, elegirUbicacion, turno, refrescarTurno, salir }}>
      {children}
    </C.Provider>
  );
}
