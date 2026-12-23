"use client";
import Link from "next/link";
import { ReactNode, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { errorTexto } from "@/lib/fmt";
import { Aviso, Btn, Tarjeta } from "@/components/ui";
import { Barra, CliCtx, Dato, FilaDemo, Mio, Pend, duracion, hora, pct, pesos, useCli } from "./comun";
import Identidad, { BarraQuien } from "@/components/Identidad";
import Registrar from "./Registrar";
import Progreso from "./Progreso";

type Tab = "inicio" | "misiones" | "registrar" | "progreso" | "perfil";
const TABS: [Tab, string][] = [["inicio", "Inicio"], ["misiones", "Misiones"], ["registrar", "Registrar"], ["progreso", "Progreso"], ["perfil", "Perfil"]];

export default function PisoPagina() {
  const { ubicacion } = useSesion();
  const [celular, setCelular] = useState(false);
  const [presentes, setPresentes] = useState<{ usuario: string; nombre: string }[]>([]);
  useEffect(() => { setCelular(Math.min(window.innerWidth, window.innerHeight) < 600 && /Mobi|Android|iPhone/i.test(navigator.userAgent)); }, []);
  // En la computadora de la sucursal aparecen como botones los asesores que están trabajando ahí hoy
  useEffect(() => { if (ubicacion) supabase.rpc("asesores_en_sucursal", { p_ubic: ubicacion.id }).then(({ data }) => setPresentes((data as { usuario: string; nombre: string }[]) || [])); }, [ubicacion]);
  return (
    <Identidad titulo="Métricas del asesor" directoSi={celular || !ubicacion} sugeridos={presentes} minutos={5}
      nota={ubicacion ? `Asesores trabajando hoy en ${ubicacion.nombre}: toca tu nombre y escribe tu contraseña para ver tu avance.` : undefined}>
      {(q, salir) => <CliCtx.Provider value={q.cli}><Piso nombre={q.nombre} barra={q.rol !== "admin" && !celular && !!ubicacion ? <BarraQuien q={q} salir={salir} /> : null} /></CliCtx.Provider>}
    </Identidad>);
}

function Piso({ nombre, barra }: { nombre: string; barra: ReactNode }) {
  const cli = useCli();
  const [tab, setTab] = useState<Tab>("inicio"); const [mio, setMio] = useState<Mio | null>(null);
  const [err, setErr] = useState(""); const [ok, setOk] = useState<{ t: string; id?: number } | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());

  const cargar = useCallback(async () => {
    const { data, error } = await cli.rpc("crm_mi_piso"); if (error) return setErr(errorTexto(error));
    const m = data as Mio; if (!m?.meta || !m.catalogo) return setErr("Falta instalar la actualización de Piso en la base de datos"); setMio(m);
  }, [cli]);
  useEffect(() => { cargar(); const v = () => { if (document.visibilityState === "visible") cargar(); }; document.addEventListener("visibilitychange", v); const t = setInterval(() => setAhora(Date.now()), 30000); return () => { document.removeEventListener("visibilitychange", v); clearInterval(t); }; }, [cargar]);

  const ir = (t: Tab) => { setTab(t); setErr(""); if (t === "registrar") setOk(null); window.scrollTo(0, 0); };
  const deshacer = async () => { if (!ok?.id) return; const { error } = await cli.rpc("crm_demo_borrar", { p_id: ok.id }); if (error) return setErr(errorTexto(error)); setOk({ t: "Se borró el registro" }); cargar(); };
  const seguido = async (x: Pend) => { const { error } = await cli.rpc("crm_demo_seguida", { p_id: x.id }); if (error) setErr(errorTexto(error)); else cargar(); };

  const j = mio?.jornada; const activo = !!j?.inicio && !j.fin;
  const hoy = mio?.hoy || []; const ventas = hoy.filter((d) => d.compro); const monto = ventas.reduce((s, d) => s + Number(d.monto), 0); const nuevos = ventas.filter((d) => d.nuevo).length;
  const min = j?.inicio ? Math.max(0, Math.round((new Date(j.fin || ahora).getTime() - new Date(j.inicio).getTime()) / 60000)) : 0;

  const Entrada = mio && !activo && <Tarjeta titulo={j?.fin ? "Terminaste tu jornada" : "Todavía no marcas tu entrada"}><div className="space-y-3">
    {j?.fin ? <p className="text-sm">Trabajaste {duracion(min)} en {j.sucursal}. Tu salida quedó marcada en el checador.</p>
      : <p className="text-sm">Tu jornada empieza cuando marcas tu entrada en el checador de la sucursal. Después de eso ya puedes registrar demostraciones.</p>}
    {!j?.fin && <Link href="/checador" className="block rounded-xl bg-carbon px-4 py-4 text-center font-medium text-oro-claro">Ir al checador</Link>}</div></Tarjeta>;

  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-24 sm:pb-4">
      <h1 className="font-serif text-4xl">Métricas del asesor</h1>
      {barra}
      <>
        <nav aria-label="Piso" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-linea bg-white pb-[env(safe-area-inset-bottom)] sm:static sm:flex sm:gap-1 sm:border-0 sm:bg-transparent">
          {TABS.map(([k, t]) => <button key={k} aria-current={tab === k ? "page" : undefined} onClick={() => ir(k)} className={`min-h-14 px-1 text-sm sm:min-h-0 sm:rounded-full sm:px-4 sm:py-2 ${k === "registrar" ? "bg-carbon font-medium text-oro-claro" : tab === k ? "font-semibold text-oro-oscuro sm:bg-oro sm:text-carbon" : "text-stone-600"}`}>{t}</button>)}</nav>
        {err && <Aviso tipo="error">{err}</Aviso>}
        {ok && tab !== "registrar" && <Aviso tipo="ok"><span className="flex items-center justify-between gap-3"><span>{ok.t}</span>{ok.id && <button className="py-1 underline" onClick={deshacer}>Deshacer</button>}</span></Aviso>}
        {!mio && !err && <p className="py-10 text-center text-stone-600">Cargando…</p>}

        {mio && tab === "inicio" && <>
          {Entrada}
          {activo && j && <Tarjeta><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-2xl font-semibold">{j.sucursal}</div>
            <p className="text-sm text-stone-600">{j.turno} · entraste a las {hora(j.inicio!)}{j.comida_inicio ? ` · en comida desde las ${hora(j.comida_inicio)}` : ""}</p></div>
            </div>
            <p className="mt-2 text-xs text-stone-500">Entrada, comida y salida se marcan en el checador.</p></Tarjeta>}
          {activo && <Btn className="w-full py-5 text-lg" onClick={() => ir("registrar")}>Registrar demostración sin venta</Btn>}
          {activo && <p className="-mt-2 text-center text-xs text-stone-500">Las ventas se registran solas al cobrarlas en la caja.</p>}
          <div className="grid gap-4 md:grid-cols-2">
            <Tarjeta titulo="Objetivo del día"><Barra t="Demos" v={hoy.length} m={mio.meta.demos} /><div className="mt-4 grid grid-cols-2 gap-4"><Dato t="Racha" v={`${mio.racha} ${mio.racha === 1 ? "día" : "días"}`} nota="Seguidos con al menos una demo" /><Dato t="En jornada" v={j?.inicio ? duracion(min) : "—"} /></div></Tarjeta>
            <Tarjeta titulo="Resultado de hoy"><div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3"><Dato t="Demos" v={hoy.length} /><Dato t="Restantes" v={Math.max(0, mio.meta.demos - hoy.length)} /><Dato t="Con venta" v={ventas.length} /><Dato t="Sin venta" v={hoy.length - ventas.length} /><Dato t="Clientes nuevos" v={nuevos} /><Dato t="Conversión" v={pct(ventas.length, hoy.length)} /></div><div className="mt-4 border-t border-crema pt-3"><Dato t="Monto vendido" v={pesos(monto)} /></div></Tarjeta></div>
          {!!mio.pendientes.length && <Tarjeta titulo="Te toca escribirles"><ul className="divide-y divide-crema">{mio.pendientes.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div><b>{x.nombre || x.telefono}</b><div className="text-stone-600">{[x.interes, x.motivo].filter(Boolean).join(" · ")}</div></div>
            <div className="flex gap-2"><a className="rounded-xl bg-carbon px-4 py-2.5 text-oro-claro" target="_blank" rel="noreferrer" href={`https://wa.me/52${x.telefono}?text=${encodeURIComponent(`Hola${x.nombre ? " " + x.nombre.split(" ")[0] : ""}, soy ${nombre} de Spa To Go. `)}`}>WhatsApp</a><Btn tipo="secundario" onClick={() => seguido(x)}>Hecho</Btn></div></li>)}</ul></Tarjeta>}
          <Tarjeta titulo="Tus demos de hoy">{hoy.length === 0 ? <p className="text-sm text-stone-600">Todavía no registras demos hoy.</p> : <ul className="divide-y divide-crema">{hoy.map((d) => <FilaDemo key={d.ref} d={d} extra={hora(d.fecha)} />)}</ul>}</Tarjeta></>}

        {mio && tab === "misiones" && <Tarjeta titulo="Tus misiones"><div className="space-y-6">
          <Barra t={`${mio.misiones.demos} demos hoy`} v={hoy.length} m={mio.misiones.demos} /><Barra t={`${mio.misiones.ventas} ventas hoy`} v={ventas.length} m={mio.misiones.ventas} />
          <Barra t={`${mio.misiones.nuevos} clientes nuevos esta semana`} v={mio.semana.nuevos} m={mio.misiones.nuevos} /><Barra t="Meta de venta de la semana" v={mio.semana.monto} m={mio.meta.mes / 4} txt={`${pesos(mio.semana.monto)} de ${pesos(mio.meta.mes / 4)}`} /></div></Tarjeta>}

        {mio && tab === "registrar" && (activo ? <Registrar mio={mio} listo={(t, id) => { setTab("inicio"); setOk({ t, id }); window.scrollTo(0, 0); cargar(); }} /> : Entrada)}
        {mio && tab === "progreso" && <Progreso meta={mio.meta} />}

        {mio && tab === "perfil" && <>
          <Tarjeta titulo={nombre}><div className="grid grid-cols-2 gap-4 sm:grid-cols-4"><Dato t="Nivel" v={mio.meta.nivel} nota={mio.meta.tipo === "tiendas" ? "Tiendas" : "Islas"} /><Dato t="Racha" v={`${mio.racha} ${mio.racha === 1 ? "día" : "días"}`} /><Dato t="Demos hoy" v={hoy.length} /><Dato t="Vendido hoy" v={pesos(monto)} /></div></Tarjeta>
          {Entrada}
          {activo && j && <Tarjeta titulo="Tu jornada"><dl className="mb-4 space-y-1.5 text-sm">{[["Sucursal", j.sucursal], ["Turno", j.turno], ["Entrada", hora(j.inicio!)], ["Comida", j.comida_inicio ? `Desde las ${hora(j.comida_inicio)}` : j.comida_min ? duracion(j.comida_min) : "Sin registrar"]].map(([a, b]) => <div key={a} className="flex justify-between"><dt className="text-stone-600">{a}</dt><dd className="font-medium">{b}</dd></div>)}</dl>
            <Link href="/checador" className="block rounded-xl border border-linea bg-white px-4 py-3 text-center font-medium hover:border-oro">Salgo a comer, regreso o salida: ir al checador</Link>
            </Tarjeta>}
          <div className="grid gap-2 sm:grid-cols-2">{[["/mi-stg", "Mi STG"], ["/notificaciones", "Activar avisos"]].map(([a, t]) => <Link key={a} href={a} className="rounded-xl border border-linea bg-white px-4 py-4 text-center font-medium hover:border-oro">{t}</Link>)}</div></>}
      </>
    </div>
  );
}
