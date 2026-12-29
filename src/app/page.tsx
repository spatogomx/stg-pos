"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";
import { Tarjeta, Aviso, Btn, Campo, inputCls } from "@/components/ui";
import { emailDe } from "@/lib/supabase";
import { clienteTemporal } from "@/lib/clienteTemporal";
import MetaEnVivo from "@/components/MetaEnVivo";
import { autoImprimir, setAutoImprimir } from "@/lib/impresora";
import { hoyMX } from "@/lib/fmt";
import Recibir, { type Traspaso } from "@/components/RecibirMercancia";

export default function Inicio() {
  const { usuario, ubicaciones, ubicacion, elegirUbicacion, turno } = useSesion();
  const libre = usuario?.rol === "admin";
  const [cambiando, setCambiando] = useState(false);
  const [g, setG] = useState({ u: "", p: "" });
  const [err, setErr] = useState("");
  // Cambiar la sucursal de una computadora ya configurada pide usuario y contraseña de un gerente
  const autorizar = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const c = clienteTemporal();
    const { data, error } = await c.auth.signInWithPassword({ email: emailDe(g.u), password: g.p });
    setG({ u: g.u, p: "" });
    if (error) return setErr("Usuario o contraseña incorrectos");
    const { data: u } = await c.from("usuarios").select("rol").eq("auth_id", data.user.id).maybeSingle();
    c.auth.signOut().catch(() => {});
    if (!u || u.rol !== "admin") return setErr("Solo administración puede cambiar la sucursal de una computadora");
    setCambiando(false); setG({ u: "", p: "" });
    elegirUbicacion(0);
  };
  const [auto, setAuto] = useState(false);
  // Mercancía en camino a esta sucursal: se recibe aquí mismo, con usuario y contraseña de quien recibe
  const [porRecibir, setPorRecibir] = useState<Traspaso[]>([]);
  const [msgMerc, setMsgMerc] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!ubicacion) { setPorRecibir([]); return; }
    supabase.rpc("lista_traspasos", { p_desde: "2020-01-01", p_hasta: hoyMX(), p_ubic: ubicacion.id, p_estatus: "en_transito" })
      .then(({ data }) => setPorRecibir(((data as Traspaso[]) || []).filter((t) => t.destino_id === ubicacion.id)));
  }, [ubicacion, rev]);
  useEffect(() => { setAuto(autoImprimir()); }, []);
  const [resumen, setResumen] = useState<{ ventas: number; cobrado: number; apartados: number } | null>(null);

  useEffect(() => {
    if (!turno) { setResumen(null); return; }
    (async () => {
      const { data: v } = await supabase.from("ventas").select("tipo").eq("turno_id", turno.id);
      const { data: p } = await supabase.from("pagos").select("monto").eq("turno_id", turno.id);
      setResumen({
        ventas: (v || []).filter((x) => x.tipo === "venta").length,
        apartados: (v || []).filter((x) => x.tipo === "apartado").length,
        cobrado: (p || []).reduce((s, x) => s + Number(x.monto), 0),
      });
    })();
  }, [turno]);

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">Hola, {usuario?.nombre}</h1>
      <Tarjeta titulo="Sucursal de esta computadora">
        {ubicacion ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-serif text-3xl">{ubicacion.nombre}</span>
              {!cambiando && (usuario?.vende_sin_turno
                ? <button className="text-sm text-stone-500 underline" onClick={() => elegirUbicacion(0)}>Cambiar sucursal</button>
                : <button className="text-sm text-stone-500 underline" onClick={() => setCambiando(true)}>Cambiar sucursal (requiere administración)</button>)}
            </div>
            {cambiando && (
              <form onSubmit={autorizar} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" autoComplete="off">
                <Campo label="Usuario de administración"><input className={inputCls} value={g.u} onChange={(e) => setG({ ...g, u: e.target.value })} autoCapitalize="none" autoComplete="off" /></Campo>
                <Campo label="Contraseña"><input className={inputCls} type="password" value={g.p} onChange={(e) => setG({ ...g, p: e.target.value })} autoComplete="new-password" /></Campo>
                <div className="flex gap-2"><Btn type="submit" disabled={!g.u || !g.p}>Autorizar</Btn><Btn tipo="secundario" onClick={() => { setCambiando(false); setErr(""); }}>Cancelar</Btn></div>
              </form>
            )}
            {err && <div className="mt-2"><Aviso tipo="error">{err}</Aviso></div>}
            <p className="mt-2 text-sm text-stone-500">Esta computadora es el punto de venta de esta sucursal y quedó fija.</p>
          </div>
        ) : (
          <>
            <select className={inputCls + " max-w-sm"} value="" onChange={(e) => elegirUbicacion(Number(e.target.value))}>
              <option value="">Elige la sucursal…</option>
              {ubicaciones.filter((u) => u.tipo !== "bodega").map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
            <p className="mt-2 text-sm text-stone-500">Cada computadora es el punto de venta de una sola sucursal: una vez elegida queda fija. Para cambiarla se necesita administración.</p>
          </>
        )}
      </Tarjeta>
      {msgMerc && <Aviso tipo={msgMerc.t}>{msgMerc.m}</Aviso>}
      {ubicacion && porRecibir.length > 0 && (
        <div className="space-y-2">
          <h2 className="font-serif text-2xl">Mercancía por recibir ({porRecibir.length})</h2>
          <Recibir lista={porRecibir} onListo={(m) => { setMsgMerc(m); setRev((r) => r + 1); }} />
        </div>
      )}
      {ubicacion && libre && <Tarjeta titulo="Impresora de tickets de esta computadora">
        <label className="flex items-center gap-2"><input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); setAutoImprimir(e.target.checked); }} /> Imprimir el recibo automáticamente al cobrar</label>
        <p className="mt-1 text-xs text-stone-500">Solo afecta a esta computadora. Para que salga sin ventana de impresión, Chrome debe abrirse con el acceso directo de caja (modo impresión directa).</p>
      </Tarjeta>}
      {ubicacion && <div><MetaEnVivo ubicacionId={ubicacion.id} /><Link href="/meta" className="mt-1 inline-block text-xs text-stone-500 underline">Ver en pantalla completa</Link></div>}
      {ubicacion && (
        <Tarjeta titulo={turno ? "Día abierto" : "El día no está abierto"}>
          {!turno && <p className="mb-3 text-stone-600">Para vender hay que abrir el día y contar el efectivo inicial.</p>}
          {resumen && (
            <div className="mb-4 grid grid-cols-3 gap-3 text-center">
              <div><div className="font-serif text-4xl font-semibold">{$(resumen.cobrado)}</div><div className="text-sm text-stone-500">Cobrado hoy</div></div>
              <div><div className="font-serif text-4xl font-semibold">{resumen.ventas}</div><div className="text-sm text-stone-500">Ventas</div></div>
              <div><div className="font-serif text-4xl font-semibold">{resumen.apartados}</div><div className="text-sm text-stone-500">Apartados nuevos</div></div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {turno ? (
              <>
                <Link href="/venta" className="rounded-xl bg-carbon px-6 py-3.5 font-medium text-oro-claro">Nueva venta</Link>
                <Link href="/apartados" className="rounded-xl border border-linea bg-white px-6 py-3.5 font-medium">Abonar a un apartado</Link>
              </>
            ) : (
              <Link href="/turno" className="rounded-xl bg-carbon px-6 py-3.5 font-medium text-oro-claro">Abrir el día</Link>
            )}
          </div>
        </Tarjeta>
      )}
    </div>
  );
}
