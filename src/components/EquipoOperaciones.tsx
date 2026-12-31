"use client";
import { useCallback, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { errorTexto, fecha } from "@/lib/fmt";
import { entrarEquipo, esTelefono, pedirEquipo, type EstadoEquipo } from "@/lib/equipoOperaciones";
import { Aviso, Btn, Tarjeta } from "@/components/ui";

// En Inicio de quien tiene Operaciones, solo en teléfono: pide que SU teléfono lo muestre. En una computadora no sale nada.
export function PedirEquipo() {
  const { usuario } = useSesion();
  const [est, setEst] = useState<EstadoEquipo | null>(null);
  const [err, setErr] = useState("");
  const [celular, setCelular] = useState(false);
  useEffect(() => { setCelular(esTelefono()); }, []);
  const toca = !!usuario?.ve_operaciones && usuario.rol === "asesor" && celular;
  const ver = useCallback(async () => { const e = await entrarEquipo(); if (e === "autorizado") window.location.reload(); else setEst(e); }, []);
  useEffect(() => { if (toca) ver(); }, [toca, ver]);
  if (!toca || !est) return null;
  const pedir = async () => { setErr(""); const { error } = await pedirEquipo(); if (error) setErr(errorTexto(error)); else ver(); };
  return (
    <Tarjeta titulo="Operaciones en este teléfono">
      {err && <div className="mb-3"><Aviso tipo="error">{err}</Aviso></div>}
      {est === "pendiente"
        ? <div className="flex flex-wrap items-center gap-3 text-sm"><span>Solicitud enviada. Tom o Yuval la autorizan en Usuarios.</span><Btn tipo="secundario" onClick={ver}>Ya me autorizaron</Btn></div>
        : <><p className="mb-3 text-sm text-stone-600">Pídelo solo desde tu teléfono personal. En las computadoras de sucursal nunca aparece.</p><Btn onClick={pedir}>Pedir acceso en este teléfono</Btn></>}
    </Tarjeta>
  );
}

type Equipo = { id: number; persona: string; nombre: string; estatus: string; pedido: string; ultimo: string | null };

// En Usuarios (solo Tom y Yuval): autoriza o quita equipos
export function EquiposAutorizados() {
  const { usuario } = useSesion();
  const [lista, setLista] = useState<Equipo[]>([]);
  const [err, setErr] = useState("");
  const cargar = useCallback(async () => { const { data } = await supabase.rpc("lista_equipos_operaciones"); setLista((data as Equipo[]) || []); }, []);
  useEffect(() => { if (usuario?.rol === "admin") cargar(); }, [usuario?.rol, cargar]);
  if (usuario?.rol !== "admin" || !lista.length) return null;
  const resolver = async (id: number, si: boolean) => { setErr(""); const { error } = await supabase.rpc("resolver_equipo_operaciones", { p_id: id, p_autorizar: si }); if (error) setErr(errorTexto(error)); cargar(); };
  return (
    <Tarjeta titulo="Teléfonos con Operaciones">
      {err && <div className="mb-3"><Aviso tipo="error">{err}</Aviso></div>}
      <ul className="divide-y">{lista.map((e) => (
        <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
          <span><b>{e.persona}</b> · {e.nombre}<span className="block text-xs text-stone-500">{e.estatus === "pendiente" ? `Lo pidió ${fecha(e.pedido)}` : e.ultimo ? `Último uso ${fecha(e.ultimo)}` : "Autorizado, sin usar todavía"}</span></span>
          {e.estatus === "pendiente"
            ? <span className="flex gap-2"><Btn onClick={() => resolver(e.id, true)}>Autorizar</Btn><Btn tipo="secundario" onClick={() => resolver(e.id, false)}>Rechazar</Btn></span>
            : <Btn tipo="secundario" onClick={() => resolver(e.id, false)}>Quitar</Btn>}
        </li>))}</ul>
      <p className="mt-2 text-xs text-stone-500">Al quitar un teléfono deja de ver Operaciones de inmediato y se apagan las notificaciones de esa persona.</p>
    </Tarjeta>
  );
}
