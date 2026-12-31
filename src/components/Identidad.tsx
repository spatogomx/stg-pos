"use client";
import { sinIdentificarse } from "@/lib/permisos";
import { ReactNode, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase, emailDe } from "@/lib/supabase";
import { debeCambiar, AVISO_CAMBIO } from "@/lib/contrasenaTemporal";
import { clienteTemporal } from "@/lib/clienteTemporal";
import { useSesion } from "@/lib/sesion";
import { Btn, Campo, Tarjeta, Aviso, inputCls } from "@/components/ui";

export type Quien = { cli: SupabaseClient; nombre: string; rol: string };

// En la computadora de la sucursal, los apartados, los clientes y las métricas se ven con usuario y contraseña:
// cada asesor ve lo suyo, el gerente lo de su sucursal. Se cierra solo tras unos minutos sin uso.
export default function Identidad({ titulo, children, minutos = 3, directoSi = false, sugeridos = [], nota }: {
  titulo: string; children: (q: Quien, salir: () => void) => ReactNode; minutos?: number; directoSi?: boolean;
  sugeridos?: { usuario: string; nombre: string }[]; nota?: string }) {
  const { usuario } = useSesion();
  const directo = sinIdentificarse(usuario?.rol || "") || directoSi;
  const [q, setQ] = useState<Quien | null>(null);
  const [u, setU] = useState(""); const [p, setP] = useState(""); const [err, setErr] = useState(""); const [ocupado, setOcupado] = useState(false);
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  const salir = () => { q?.cli.auth.signOut().catch(() => {}); setQ(null); };

  useEffect(() => {
    if (!q || directo) return;
    const reiniciar = () => { if (reloj.current) clearTimeout(reloj.current); reloj.current = setTimeout(() => { q.cli.auth.signOut().catch(() => {}); setQ(null); }, minutos * 60000); };
    reiniciar();
    const ev = ["pointerdown", "keydown", "scroll"]; ev.forEach((e) => window.addEventListener(e, reiniciar));
    return () => { ev.forEach((e) => window.removeEventListener(e, reiniciar)); if (reloj.current) clearTimeout(reloj.current); };
  }, [q, directo, minutos]);

  if (directo && usuario) return <>{children({ cli: supabase, nombre: usuario.nombre, rol: usuario.rol }, () => {})}</>;
  if (q) return <>{children(q, salir)}</>;

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setOcupado(true);
    const c = clienteTemporal();
    const { data, error } = await c.auth.signInWithPassword({ email: emailDe(u), password: p });
    setP("");
    if (error || !data.user) { setOcupado(false); return setErr("Usuario o contraseña incorrectos"); }
    if (await debeCambiar(c)) { c.auth.signOut().catch(() => {}); setOcupado(false); return setErr(AVISO_CAMBIO); }
    const { data: yo } = await c.from("usuarios").select("nombre,rol").eq("auth_id", data.user.id).maybeSingle();
    setOcupado(false);
    if (!yo) { c.auth.signOut().catch(() => {}); return setErr("Usuario no encontrado"); }
    setU(""); setQ({ cli: c, nombre: yo.nombre, rol: yo.rol });
  };
  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="font-serif text-4xl">{titulo}</h1>
      <Tarjeta titulo="¿Quién consulta?">
        <p className="mb-3 text-sm text-stone-600">{nota || "Cada asesor ve solo sus clientes y apartados (también los compartidos); el gerente, los de su sucursal."} Se cierra solo después de {minutos} minutos sin uso.</p>
        {sugeridos.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{sugeridos.map((x) => (
          <button key={x.usuario} type="button" onClick={() => { setU(x.usuario); setErr(""); }}
            className={`rounded-full px-4 py-2 text-sm ${u === x.usuario ? "bg-carbon text-oro-claro" : "border border-linea bg-white hover:border-oro"}`}>{x.nombre}</button>))}</div>}
        <form onSubmit={entrar} className="space-y-3" autoComplete="off">
          <Campo label="Tu usuario"><input className={inputCls} value={u} onChange={(e) => setU(e.target.value)} autoCapitalize="none" autoComplete="off" autoFocus={!sugeridos.length} /></Campo>
          <Campo label="Tu contraseña"><input className={inputCls} type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="new-password" /></Campo>
          {err && <Aviso tipo="error">{err}</Aviso>}
          <Btn type="submit" className="w-full" disabled={!u || !p || ocupado}>{ocupado ? "Revisando…" : "Entrar"}</Btn>
        </form>
      </Tarjeta>
    </div>
  );
}

export const BarraQuien = ({ q, salir }: { q: Quien; salir: () => void }) => (
  <div className="flex items-center justify-between rounded-xl bg-crema px-4 py-2 text-sm">
    <span>Consultando como <b>{q.nombre}</b></span>
    <button onClick={salir} className="underline">Salir</button>
  </div>);
