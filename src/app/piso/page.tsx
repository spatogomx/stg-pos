"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { errorTexto } from "@/lib/fmt";
import { Aviso, Btn, Tarjeta, inputBase, inputCls } from "@/components/ui";
import { Barra, Dato, FilaDemo, Mio, Opciones, Pend, diaHora, duracion, hora, pct, pesos } from "./comun";
import Registrar from "./Registrar";
import Progreso from "./Progreso";
import Equipo from "./Equipo";

type Tab = "inicio" | "misiones" | "registrar" | "progreso" | "perfil";
const TABS: [Tab, string][] = [["inicio", "Inicio"], ["misiones", "Misiones"], ["registrar", "Registrar"], ["progreso", "Progreso"], ["perfil", "Perfil"]];

export default function Piso() {
  const { usuario, ubicacion, ubicaciones } = useSesion();
  const [modo, setModo] = useState<"mio" | "equipo">(usuario?.rol === "admin" ? "equipo" : "mio");
  const [tab, setTab] = useState<Tab>("inicio"); const [mio, setMio] = useState<Mio | null>(null); const [venta, setVenta] = useState(0);
  const [err, setErr] = useState(""); const [ok, setOk] = useState<{ t: string; id?: number } | null>(null); const [ocupado, setOcupado] = useState(false);
  const [suc, setSuc] = useState(0); const [cambia, setCambia] = useState(false); const [rep, setRep] = useState<string | null>(null); const [confirma, setConfirma] = useState(false); const [ahora, setAhora] = useState(() => Date.now());

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.rpc("crm_mi_piso"); if (error) return setErr(errorTexto(error));
    const m = data as Mio; if (!m?.meta || !m.catalogo) return setErr("Falta instalar la actualización de Piso en la base de datos"); setMio(m); setSuc((s) => s || m.jornada?.ubicacion_id || m.checador || ubicacion?.id || 0);
  }, [ubicacion]);
  useEffect(() => { cargar(); const v = () => { if (document.visibilityState === "visible") cargar(); }; document.addEventListener("visibilitychange", v); const t = setInterval(() => setAhora(Date.now()), 30000); return () => { document.removeEventListener("visibilitychange", v); clearInterval(t); }; }, [cargar]);

  const jornada = async (accion: string, extra: object = {}) => {
    if (ocupado) return; setOcupado(true); setErr(""); setOk(null);
    const { error } = await supabase.rpc("crm_jornada", { p: { accion, ...extra } }); setOcupado(false);
    if (error) return setErr(errorTexto(error)); setCambia(false); setRep(null); setConfirma(false); cargar();
  };
  const ir = (t: Tab, v = 0) => { setTab(t); setVenta(v); setErr(""); if (t === "registrar") setOk(null); window.scrollTo(0, 0); };
  const deshacer = async () => { if (!ok?.id) return; const { error } = await supabase.rpc("crm_demo_borrar", { p_id: ok.id }); if (error) return setErr(errorTexto(error)); setOk({ t: "Se borró el registro" }); cargar(); };
  const seguido = async (x: Pend) => { const { error } = await supabase.rpc("crm_demo_seguida", { p_id: x.id }); if (error) setErr(errorTexto(error)); else cargar(); };

  const sucs = ubicaciones.filter((u) => u.tipo !== "bodega"); const j = mio?.jornada; const activo = !!j?.inicio && !j.fin;
  const hoy = mio?.hoy || []; const ventas = hoy.filter((d) => d.compro); const monto = ventas.reduce((s, d) => s + Number(d.monto), 0); const nuevos = ventas.filter((d) => d.nuevo).length;
  const min = j?.inicio ? Math.max(0, Math.round((new Date(j.fin || ahora).getTime() - new Date(j.inicio).getTime()) / 60000)) : 0;
  const Elegir = <select aria-label="Sucursal" className={inputCls} value={suc} onChange={(e) => setSuc(Number(e.target.value))}><option value={0}>Elige sucursal</option>{sucs.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>;

  const Entrada = mio && !activo && <Tarjeta titulo={j?.fin ? "Terminaste tu jornada" : j?.descanso ? "Hoy descansas" : "¿Qué harás hoy?"}><div className="space-y-3">
    {j?.fin ? <p className="text-sm">Trabajaste {duracion(min)} en {j.sucursal}. Si fue por error, puedes seguir trabajando.</p> : <p className="text-sm">Para registrar demos primero marca que hoy trabajas.</p>}
    {Elegir}<div className="flex gap-2"><Btn className="flex-1 py-4" disabled={ocupado || !suc} onClick={() => jornada("trabajar", { ubicacion_id: suc })}>{j?.fin ? "Seguir trabajando" : "Trabajar"}</Btn>{!j?.fin && !j?.descanso && <Btn tipo="secundario" className="flex-1 py-4" disabled={ocupado} onClick={() => jornada("descanso")}>Descanso</Btn>}</div></div></Tarjeta>;

  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-24 sm:pb-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="font-serif text-4xl">Piso</h1>
        {usuario && usuario.rol !== "asesor" && <Opciones label="Vista" l={[["mio", "Mi piso"], ["equipo", "Equipo"]] as const} v={modo} on={setModo} />}</div>
      {modo === "equipo" && usuario ? <Equipo admin={usuario.rol === "admin"} /> : <>
        <nav aria-label="Piso" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-linea bg-white pb-[env(safe-area-inset-bottom)] sm:static sm:flex sm:gap-1 sm:border-0 sm:bg-transparent">
          {TABS.map(([k, t]) => <button key={k} aria-current={tab === k ? "page" : undefined} onClick={() => ir(k)} className={`min-h-14 px-1 text-sm sm:min-h-0 sm:rounded-full sm:px-4 sm:py-2 ${k === "registrar" ? "bg-carbon font-medium text-oro-claro" : tab === k ? "font-semibold text-oro-oscuro sm:bg-oro sm:text-carbon" : "text-stone-600"}`}>{t}</button>)}</nav>
        {err && <Aviso tipo="error">{err}</Aviso>}
        {ok && tab !== "registrar" && <Aviso tipo="ok"><span className="flex items-center justify-between gap-3"><span>{ok.t}</span>{ok.id && <button className="py-1 underline" onClick={deshacer}>Deshacer</button>}</span></Aviso>}
        {!mio && !err && <p className="py-10 text-center text-stone-600">Cargando…</p>}

        {mio && tab === "inicio" && <>
          {Entrada}
          {activo && j && <Tarjeta><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-2xl font-semibold">{j.sucursal}</div>
            <p className="text-sm text-stone-600">{j.turno} · entraste a las {hora(j.inicio!)}{j.comida_inicio ? ` · en comida desde las ${hora(j.comida_inicio)}` : ""}</p></div>
            {j.comida_inicio && <Btn disabled={ocupado} onClick={() => jornada("volver")}>Ya regresé</Btn>}</div>
            {j.reporte ? <p className="mt-2 text-sm">Reportaste plaza incorrecta: {j.reporte}</p> : rep === null ? <button className="mt-1 py-2 text-sm text-oro-oscuro underline" onClick={() => setRep("")}>Reportar plaza incorrecta</button>
              : <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); jornada("reportar", { nota: rep }); }}><input autoFocus aria-label="Sucursal correcta" placeholder="¿Cuál es la correcta?" className={`${inputBase} min-w-0 flex-1`} value={rep} onChange={(e) => setRep(e.target.value)} /><Btn type="submit" disabled={ocupado}>Reportar</Btn></form>}</Tarjeta>}
          {activo && <Btn className="w-full py-5 text-lg" onClick={() => ir("registrar")}>Registrar demostración</Btn>}
          {!!mio.por_completar.length && activo && <Tarjeta titulo="Completa tus ventas"><p className="text-sm text-stone-600">Ya se cobraron en la caja. Falta qué producto demostraste y si hubo segundo ticket.</p><ul className="divide-y divide-crema">{mio.por_completar.map((v) => <li key={v.venta_id} className="flex items-center justify-between gap-3 py-3 text-sm"><span><b>{pesos(v.monto)}</b> · {v.nombre || v.codigo}<span className="block text-stone-600">{diaHora(v.fecha)}</span></span><Btn tipo="secundario" onClick={() => ir("registrar", v.venta_id)}>Completar</Btn></li>)}</ul></Tarjeta>}
          <div className="grid gap-4 md:grid-cols-2">
            <Tarjeta titulo="Objetivo del día"><Barra t="Demos" v={hoy.length} m={mio.meta.demos} /><div className="mt-4 grid grid-cols-2 gap-4"><Dato t="Racha" v={`${mio.racha} ${mio.racha === 1 ? "día" : "días"}`} nota="Seguidos con al menos una demo" /><Dato t="En jornada" v={j?.inicio ? duracion(min) : "—"} /></div></Tarjeta>
            <Tarjeta titulo="Resultado de hoy"><div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3"><Dato t="Demos" v={hoy.length} /><Dato t="Restantes" v={Math.max(0, mio.meta.demos - hoy.length)} /><Dato t="Con venta" v={ventas.length} /><Dato t="Sin venta" v={hoy.length - ventas.length} /><Dato t="Clientes nuevos" v={nuevos} /><Dato t="Conversión" v={pct(ventas.length, hoy.length)} /></div><div className="mt-4 border-t border-crema pt-3"><Dato t="Monto vendido" v={pesos(monto)} /></div></Tarjeta></div>
          {!!mio.pendientes.length && <Tarjeta titulo="Te toca escribirles"><ul className="divide-y divide-crema">{mio.pendientes.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div><b>{x.nombre || x.telefono}</b><div className="text-stone-600">{[x.interes, x.motivo].filter(Boolean).join(" · ")}</div></div>
            <div className="flex gap-2"><a className="rounded-xl bg-carbon px-4 py-2.5 text-oro-claro" target="_blank" rel="noreferrer" href={`https://wa.me/52${x.telefono}?text=${encodeURIComponent(`Hola${x.nombre ? " " + x.nombre.split(" ")[0] : ""}, soy ${usuario?.nombre} de Spa To Go. `)}`}>WhatsApp</a><Btn tipo="secundario" onClick={() => seguido(x)}>Hecho</Btn></div></li>)}</ul></Tarjeta>}
          <Tarjeta titulo="Tus demos de hoy">{hoy.length === 0 ? <p className="text-sm text-stone-600">Todavía no registras demos hoy.</p> : <ul className="divide-y divide-crema">{hoy.map((d) => <FilaDemo key={d.ref} d={d} extra={hora(d.fecha)} />)}</ul>}</Tarjeta></>}

        {mio && tab === "misiones" && <Tarjeta titulo="Tus misiones"><div className="space-y-6">
          <Barra t={`${mio.misiones.demos} demos hoy`} v={hoy.length} m={mio.misiones.demos} /><Barra t={`${mio.misiones.ventas} ventas hoy`} v={ventas.length} m={mio.misiones.ventas} />
          <Barra t={`${mio.misiones.nuevos} clientes nuevos esta semana`} v={mio.semana.nuevos} m={mio.misiones.nuevos} /><Barra t="Meta de venta de la semana" v={mio.semana.monto} m={mio.meta.mes / 4} txt={`${pesos(mio.semana.monto)} de ${pesos(mio.meta.mes / 4)}`} /></div></Tarjeta>}

        {mio && tab === "registrar" && (activo ? <Registrar key={venta} mio={mio} venta={venta} listo={(t, id) => { setTab("inicio"); setVenta(0); setOk({ t, id }); window.scrollTo(0, 0); cargar(); }} /> : Entrada)}
        {mio && tab === "progreso" && <Progreso meta={mio.meta} />}

        {mio && tab === "perfil" && <>
          <Tarjeta titulo={usuario?.nombre}><div className="grid grid-cols-2 gap-4 sm:grid-cols-4"><Dato t="Nivel" v={mio.meta.nivel} nota={mio.meta.tipo === "tiendas" ? "Tiendas" : "Islas"} /><Dato t="Racha" v={`${mio.racha} ${mio.racha === 1 ? "día" : "días"}`} /><Dato t="Demos hoy" v={hoy.length} /><Dato t="Vendido hoy" v={pesos(monto)} /></div></Tarjeta>
          {Entrada}
          {activo && j && <Tarjeta titulo="Tu jornada"><dl className="mb-4 space-y-1.5 text-sm">{[["Sucursal", j.sucursal], ["Turno", j.turno], ["Entrada", hora(j.inicio!)], ["Comida", j.comida_inicio ? `Desde las ${hora(j.comida_inicio)}` : j.comida_min ? duracion(j.comida_min) : "Sin registrar"]].map(([a, b]) => <div key={a} className="flex justify-between"><dt className="text-stone-600">{a}</dt><dd className="font-medium">{b}</dd></div>)}</dl>
            <div className="grid gap-2 sm:grid-cols-3"><Btn tipo="secundario" className="py-4" onClick={() => setCambia(!cambia)}>Cambiar plaza</Btn>{j.comida_inicio ? <Btn className="py-4" disabled={ocupado} onClick={() => jornada("volver")}>Ya regresé de comer</Btn> : <Btn tipo="secundario" className="py-4" disabled={ocupado} onClick={() => jornada("comer")}>Salgo a comer</Btn>}<Btn tipo="secundario" className="py-4" onClick={() => setConfirma(true)}>Terminé mi jornada</Btn></div>
            {cambia && <div className="mt-3 flex gap-2">{Elegir}<Btn disabled={ocupado || !suc} onClick={() => jornada("plaza", { ubicacion_id: suc })}>Cambiar</Btn></div>}
            {confirma && <div className="mt-3 flex flex-wrap items-center gap-2"><span className="text-sm">Llevas {hoy.length} demos. ¿Terminar por hoy?</span><Btn disabled={ocupado} onClick={() => jornada("terminar")}>Sí, terminar</Btn><Btn tipo="secundario" onClick={() => setConfirma(false)}>Seguir</Btn></div>}
            <p className="mt-3 text-xs text-stone-600">Esto no sustituye tu registro en el checador.</p></Tarjeta>}
          <div className="grid gap-2 sm:grid-cols-3">{[["/videos", "Academia"], ["/mi-stg", "Mi STG"], ["/notificaciones", "Activar avisos"]].map(([a, t]) => <Link key={a} href={a} className="rounded-xl border border-linea bg-white px-4 py-4 text-center font-medium hover:border-oro">{t}</Link>)}</div></>}
      </>}
    </div>
  );
}
