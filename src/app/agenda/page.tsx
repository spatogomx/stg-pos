"use client";
import { esGerenteRol } from "@/lib/permisos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { hoyMX, errorTexto } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, inputCls, inputBase, Campo } from "@/components/ui";
import BuscarCliente, { Cliente } from "@/components/BuscarCliente";
import { avisar } from "@/lib/avisar";
import Cortesias, { type CortesiaPend } from "./Cortesias";

type Ubic = { id: number; nombre: string; cabinas: number; tipo: string };
type Cita = { id: number; ubicacion_id: number; cabina: number; inicio: string; duracion_min: number; cliente_id: number | null; cliente_nombre: string;
  servicio: string | null; facialista_id: string | null; estatus: string; notas: string | null };

const COLS = "id,ubicacion_id,cabina,inicio,duracion_min,cliente_id,cliente_nombre,servicio,facialista_id,estatus,notas";

type Bloqueo = { id: number; desde: string; hasta: string; modo: "cerrada" | "solo_isla"; motivo: string };
type CabDia = { numero: number; nombre: string | null; tipo: "facialista" | "vip" | "libre"; facialista_id: string | null; facialista: string | null;
  dias_descanso: number[]; descansa: boolean; bloqueos: Bloqueo[] };
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const diaMX = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
// Tramo del bloqueo dentro del día que se está viendo, en minutos
const tramo = (b: Bloqueo, dia: string): [number, number] => [
  diaMX(b.desde) < dia ? 0 : minutosMX(b.desde),
  diaMX(b.hasta) > dia ? 24 * 60 : minutosMX(b.hasta)];
// Cómo está una cabina en un horario: cerrada · solo_isla · vip · normal
const estadoEn = (c: CabDia | undefined, dia: string, ini: number, fin: number) => {
  if (!c) return "normal";
  const choca = (m: string) => c.bloqueos.some((b) => b.modo === m && tramo(b, dia)[0] < fin && tramo(b, dia)[1] > ini);
  if (choca("cerrada")) return "cerrada";
  if (choca("solo_isla") || c.descansa) return "solo_isla";
  return c.tipo === "vip" ? "vip" : "normal";
};
const FONDO: Record<string, string> = { solo_isla: "bg-[#fbefd6]", vip: "bg-[#f3ece0]", cerrada: "bg-stone-200", normal: "" };

const HORA_INI = 10, HORA_FIN = 21, PASO = 30;
const SLOTS = Array.from({ length: ((HORA_FIN - HORA_INI) * 60) / PASO }, (_, i) => HORA_INI * 60 + i * PASO);
const minutosMX = (iso: string) => {
  const [h, m] = new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit" }).split(":").map(Number);
  return h * 60 + m;
};
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const espacioBase = (u: Ubic | undefined, n: number) => (u?.tipo === "isla" ? (u.cabinas > 1 ? `Facial ${n}` : "Facial") : `Cabina ${n}`);
let NOMBRES: Record<number, string> = {};
const espacio = (u: Ubic | undefined, n: number) => NOMBRES[n] || espacioBase(u, n);
const sumarDias = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const ESTATUS: Record<string, { txt: string; cls: string }> = {
  agendada: { txt: "Agendada", cls: "bg-crema border-oro-claro text-carbon" },
  confirmada: { txt: "Confirmada", cls: "bg-[#efe6d3] border-oro text-carbon" },
  asistio: { txt: "Asistió", cls: "bg-[#e3eadf] border-[#8aa37b] text-[#2f4a24]" },
  no_asistio: { txt: "No asistió", cls: "bg-[#f6e4df] border-[#c98a7a] text-[#7a2e22]" },
  cancelada: { txt: "Cancelada", cls: "bg-stone-100 border-stone-300 text-stone-400 line-through" },
};

export default function Agenda() {
  const { ubicacion, usuario } = useSesion();
  const [ubics, setUbics] = useState<Ubic[]>([]);
  const [ubicId, setUbicId] = useState<number | null>(null);
  const [dia, setDia] = useState(hoyMX());
  const [citas, setCitas] = useState<Cita[]>([]);
  const [servicios, setServicios] = useState<string[]>([]);
  const [facialistas, setFacialistas] = useState<{ id: string; nombre: string }[]>([]);
  const [nueva, setNueva] = useState<{ cabina: number; min: number } | null>(null);
  const [sel, setSel] = useState<Cita | null>(null);
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);
  const [verCanceladas, setVerCanceladas] = useState(false);
  const [cabs, setCabs] = useState<CabDia[]>([]);
  const [config, setConfig] = useState(false);
  const [cortesia, setCortesia] = useState<CortesiaPend | null>(null);
  const [verCort, setVerCort] = useState(0);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("ubicaciones").select("id,nombre,cabinas,tipo").gt("cabinas", 0).eq("activa", true).order("id");
      const u = (data as Ubic[]) || [];
      setUbics(u);
      setUbicId((prev) => prev ?? (u.find((x) => x.id === ubicacion?.id)?.id ?? u[0]?.id ?? null));
      const { data: ps } = await supabase.from("productos").select("nombre").ilike("nombre", "%facial%").eq("activo", true).order("nombre");
      setServicios([...new Set((ps || []).map((p) => p.nombre))]);
      const { data: us } = await supabase.from("usuarios").select("id,nombre").eq("activo", true).order("nombre");
      setFacialistas(us || []);
    })();
  }, [ubicacion]);

  const cargar = useCallback(async () => {
    if (!ubicId) return;
    const ini = new Date(`${dia}T00:00:00-06:00`).toISOString(), fin = new Date(`${dia}T23:59:59-06:00`).toISOString();
    const [{ data }, { data: cd }] = await Promise.all([
      supabase.from("citas").select(COLS).eq("ubicacion_id", ubicId).gte("inicio", ini).lte("inicio", fin).order("inicio"),
      supabase.rpc("agenda_cabinas", { p_ubic: ubicId, p_dia: dia })]);
    const cc = (cd as CabDia[]) || [];
    NOMBRES = Object.fromEntries(cc.filter((c) => c.nombre).map((c) => [c.numero, c.nombre as string]));
    setCabs(cc);
    setCitas((data as Cita[]) || []);
  }, [ubicId, dia]);
  useEffect(() => { cargar(); setSel(null); setNueva(null); }, [cargar]);

  const ubic = ubics.find((u) => u.id === ubicId);
  const visibles = useMemo(() => citas.filter((c) => verCanceladas || c.estatus !== "cancelada"), [citas, verCanceladas]);
  const resumen = useMemo(() => ({
    total: citas.filter((c) => c.estatus !== "cancelada").length,
    confirmadas: citas.filter((c) => c.estatus === "confirmada").length,
    asistio: citas.filter((c) => c.estatus === "asistio").length,
    noAsistio: citas.filter((c) => c.estatus === "no_asistio").length,
  }), [citas]);

  if (ubics.length === 0) return <Aviso tipo="info">Ninguna sucursal tiene cabinas configuradas. Un administrador las da de alta en Administración → Configuración → Sucursales y recibo.</Aviso>;

  const fechaLarga = new Date(dia + "T12:00:00Z").toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">Agenda de faciales</h1>
          <p className="capitalize text-stone-500">{fechaLarga}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className={inputBase + " w-48"} value={ubicId ?? ""} onChange={(e) => setUbicId(Number(e.target.value))}>
            {ubics.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
          <Btn tipo="secundario" onClick={() => setDia(sumarDias(dia, -1))}>‹</Btn>
          <Btn tipo="secundario" onClick={() => setDia(hoyMX())}>Hoy</Btn>
          <Btn tipo="secundario" onClick={() => setDia(sumarDias(dia, 1))}>›</Btn>
          <input type="date" className={inputBase + " w-44"} value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} />
          {usuario?.encargada_cabinas && ubic?.tipo !== "isla" && <Btn tipo="secundario" onClick={() => { setConfig(!config); setSel(null); setNueva(null); }}>Cabinas y bloqueos</Btn>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Citas", resumen.total], ["Confirmadas", resumen.confirmadas], ["Asistieron", resumen.asistio], ["No asistieron", resumen.noAsistio]].map(([t, v]) => (
          <div key={t} className="rounded-2xl border border-linea bg-white px-4 py-3">
            <div className="font-serif text-3xl font-semibold">{v}</div><div className="text-xs uppercase tracking-wider text-stone-500">{t}</div>
          </div>
        ))}
      </div>

      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}

      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <Tarjeta titulo={ubic?.nombre} accion={<label className="text-sm text-stone-500"><input type="checkbox" checked={verCanceladas} onChange={(e) => setVerCanceladas(e.target.checked)} /> Ver canceladas</label>}>
          <div className="overflow-x-auto">
            <div className="grid min-w-[480px]" style={{ gridTemplateColumns: `64px repeat(${ubic?.cabinas || 1}, minmax(160px,1fr))`, gridTemplateRows: `52px repeat(${SLOTS.length}, 34px)` }}>
              <div />
              {Array.from({ length: ubic?.cabinas || 0 }, (_, i) => {
                const c = cabs.find((x) => x.numero === i + 1);
                const sub = !c ? "" : c.descansa ? `Descansa ${c.facialista} · la atiende isla` : c.tipo === "facialista" ? (c.facialista || "Sin facialista asignada") : c.tipo === "vip" ? "VIP · dobles y venta fuerte" : "";
                return (
                  <div key={i} className={`border-b border-linea pb-1 text-center ${c?.descansa ? FONDO.solo_isla : c?.tipo === "vip" ? FONDO.vip : ""} rounded-t-lg`} style={{ gridColumn: i + 2, gridRow: 1 }}>
                    <div className="font-serif text-lg font-semibold leading-tight">{espacio(ubic, i + 1)}</div>
                    {sub && <div className="truncate px-1 text-[11px] text-stone-500">{sub}</div>}
                  </div>);
              })}
              {SLOTS.map((m, r) => (
                <div key={m} className={`pr-2 text-right text-xs text-stone-400 ${m % 60 === 0 ? "" : "opacity-0"}`} style={{ gridColumn: 1, gridRow: r + 2 }}>{hhmm(m)}</div>
              ))}
              {Array.from({ length: ubic?.cabinas || 0 }, (_, c) => SLOTS.map((m, r) => {
                const est = estadoEn(cabs.find((x) => x.numero === c + 1), dia, m, m + PASO);
                return (
                  <button key={`${c}-${m}`} title={est === "cerrada" ? "Cabina bloqueada" : `Agendar ${hhmm(m)} · ${espacio(ubic, c + 1)}`}
                    onClick={() => { setSel(null); setConfig(false);
                      if (est === "cerrada") return setMsg({ t: "error", m: `${espacio(ubic, c + 1)} está bloqueada a esa hora.` });
                      setMsg(null); setNueva({ cabina: c + 1, min: m }); }}
                    className={`border-l border-linea transition hover:bg-oro/10 ${FONDO[est]} ${est === "cerrada" ? "cursor-not-allowed" : ""} ${m % 60 === 0 ? "border-t border-t-linea" : "border-t border-t-crema border-dashed"}`}
                    style={{ gridColumn: c + 2, gridRow: r + 2 }} />);
              }))}
              {cabs.flatMap((c) => c.bloqueos.map((b) => {
                const [a, z] = tramo(b, dia);
                const f0 = Math.max(0, Math.floor((a - HORA_INI * 60) / PASO)), f1 = Math.min(SLOTS.length, Math.ceil((z - HORA_INI * 60) / PASO));
                if (f1 <= f0) return null;
                return (
                  <div key={`b${b.id}`} className={`pointer-events-none z-0 m-0.5 flex items-start justify-center rounded-lg border border-dashed px-2 py-1 text-center text-[11px] ${b.modo === "cerrada" ? "border-stone-400 text-stone-600" : "border-[#d2a85a] text-[#7a5a1e]"}`}
                    style={{ gridColumn: c.numero + 1, gridRow: `${f0 + 2} / ${f1 + 2}` }}>
                    {b.modo === "cerrada" ? "Bloqueada" : "Sin facialista · isla"} · {b.motivo}
                  </div>);
              }))}
              {visibles.map((ct) => {
                const ini = minutosMX(ct.inicio);
                const fila = Math.floor((ini - HORA_INI * 60) / PASO);
                if (fila < 0 || fila >= SLOTS.length) return null;
                const span = Math.max(1, Math.round(ct.duracion_min / PASO));
                const e = ESTATUS[ct.estatus];
                return (
                  <button key={ct.id} onClick={() => { setNueva(null); setSel(ct); setMsg(null); }}
                    className={`z-10 m-0.5 overflow-hidden rounded-lg border-l-4 px-2 py-1 text-left text-xs shadow-sm ${e.cls} ${sel?.id === ct.id ? "ring-2 ring-oro" : ""}`}
                    style={{ gridColumn: ct.cabina + 1, gridRow: `${fila + 2} / span ${span}` }}>
                    <div className="font-semibold">{hhmm(ini)} · {ct.cliente_nombre}</div>
                    {span > 1 && <div className="truncate opacity-80">{ct.servicio || "Facial"}</div>}
                    {span > 2 && <div className="opacity-70">{e.txt}</div>}
                  </button>
                );
              })}
            </div>
          </div>
          {ubic?.tipo !== "isla" && <div className="mt-3 flex flex-wrap gap-3 text-xs text-stone-600">
            <span className="flex items-center gap-1.5"><i className="inline-block h-3 w-3 rounded border border-linea bg-white" /> Con facialista</span>
            <span className="flex items-center gap-1.5"><i className={`inline-block h-3 w-3 rounded ${FONDO.solo_isla}`} /> Sin facialista: la atienden asesores de isla</span>
            <span className="flex items-center gap-1.5"><i className={`inline-block h-3 w-3 rounded ${FONDO.vip}`} /> VIP: dobles, venta fuerte o cuando las otras están llenas</span>
            <span className="flex items-center gap-1.5"><i className={`inline-block h-3 w-3 rounded ${FONDO.cerrada}`} /> Bloqueada</span>
          </div>}
          <p className="mt-2 text-xs text-stone-500">Toca un espacio vacío para agendar. Toca una cita para confirmarla, marcar asistencia o cancelarla.</p>
        </Tarjeta>

        <div className="space-y-4">
          {config && ubic && <ConfigCabinas ubic={ubic} dia={dia} cabs={cabs} facialistas={facialistas} onCerrar={() => setConfig(false)}
            onCambio={async (m) => { if (m) setMsg({ t: "ok", m }); await cargar(); }} onError={(m) => setMsg({ t: "error", m })} />}
          {nueva && ubic && <NuevaCita ubic={ubic} dia={dia} slot={nueva} servicios={servicios} facialistas={facialistas} cabs={cabs}
            cortesia={cortesia} onCancel={() => setNueva(null)} onOk={async (m) => { setNueva(null); setCortesia(null); setVerCort((n) => n + 1); setMsg({ t: "ok", m }); await cargar(); }} onError={(m) => setMsg({ t: "error", m })} />}
          {sel && <DetalleCita cita={sel} ubic={ubic} facialistas={facialistas} esGerente={esGerenteRol(usuario?.rol || "")}
            onCambio={async (c) => { setSel(c); setVerCort((n) => n + 1); await cargar(); }} onError={(m) => setMsg({ t: "error", m })} onCerrar={() => setSel(null)} />}
          {cortesia && !nueva && <Aviso tipo="info">Toca un espacio libre para el facial de <b>{cortesia.cliente}</b>{cortesia.doble ? " (doble)" : ""}. Puedes cambiar de día arriba. <button className="underline" onClick={() => setCortesia(null)}>Cancelar</button></Aviso>}
          {ubicId && !nueva && !sel && !config && <Cortesias ubicId={ubicId} ver={verCort} elegida={cortesia?.id ?? null} onError={(m) => setMsg({ t: "error", m })}
            onAgendar={(c) => { setMsg(null); setCortesia(c); if (c.fecha_tentativa && c.fecha_tentativa >= hoyMX()) setDia(c.fecha_tentativa); }} />}
          {!nueva && !sel && !config && (
            <Tarjeta titulo="Citas del día">
              <ul className="divide-y divide-crema">
                {visibles.map((c) => (
                  <li key={c.id}><button className="flex w-full items-center justify-between py-2 text-left" onClick={() => setSel(c)}>
                    <span><b>{hhmm(minutosMX(c.inicio))}</b> {c.cliente_nombre}<span className="block text-xs text-stone-500">{espacio(ubic, c.cabina)} · {c.servicio || "Facial"}</span></span>
                    <span className={`rounded-full border px-2 py-0.5 text-xs ${ESTATUS[c.estatus].cls}`}>{ESTATUS[c.estatus].txt}</span>
                  </button></li>
                ))}
                {visibles.length === 0 && <li className="py-6 text-center text-stone-500">Sin citas este día</li>}
              </ul>
            </Tarjeta>
          )}
        </div>
      </div>
    </div>
  );
}

function NuevaCita({ cortesia, ubic, dia, slot, servicios, facialistas, cabs, onCancel, onOk, onError }: {
  ubic: Ubic; dia: string; slot: { cabina: number; min: number }; servicios: string[]; facialistas: { id: string; nombre: string }[]; cabs: CabDia[]; cortesia: CortesiaPend | null;
  onCancel: () => void; onOk: (m: string) => void; onError: (m: string) => void }) {
  const [cliente, setCliente] = useState<Cliente | null>(cortesia ? { id: cortesia.cliente_id, nombre: cortesia.cliente, telefono: cortesia.telefono } : null);
  const [cabina, setCabina] = useState(slot.cabina);
  const [hora, setHora] = useState(hhmm(slot.min));
  const [dur, setDur] = useState(60);
  const [servicio, setServicio] = useState("");
  const [facialista, setFacialista] = useState("");
  const [notas, setNotas] = useState(cortesia ? `Cortesía de la venta ${cortesia.codigo}${cortesia.doble ? ", facial doble" : ""}` : "");
  const [guardando, setGuardando] = useState(false);
  const [vip, setVip] = useState(false);
  useEffect(() => { setCabina(slot.cabina); setHora(hhmm(slot.min)); setVip(false); }, [slot]);
  const [hh, mm] = hora.split(":").map(Number); const ini = hh * 60 + mm;
  const cab = cabs.find((c) => c.numero === cabina);
  const est = estadoEn(cab, dia, ini, ini + dur);
  const cabVip = cabs.find((c) => c.tipo === "vip");
  // La facialista de la cabina queda sugerida cuando trabaja ese día
  useEffect(() => { setFacialista(cab && cab.tipo === "facialista" && !cab.descansa && est !== "solo_isla" ? cab.facialista_id || "" : ""); }, [cabina, est]); // eslint-disable-line react-hooks/exhaustive-deps

  const guardar = async () => {
    if (!cliente) return onError("Elige o da de alta al cliente");
    setGuardando(true);
    const { data: nuevaCita, error } = await supabase.from("citas").insert({
      ubicacion_id: ubic.id, cabina, inicio: new Date(`${dia}T${hora}:00-06:00`).toISOString(), duracion_min: dur,
      cliente_id: cliente.id, cliente_nombre: cliente.nombre, servicio: servicio || null,
      facialista_id: facialista || null, notas: notas || null, ...(cortesia && cliente.id === cortesia.cliente_id ? { cortesia_id: cortesia.id } : {}) }).select("id").single();
    setGuardando(false);
    if (error) return onError(errorTexto(error));
    if (nuevaCita) avisar("cita_nueva", nuevaCita.id);
    onOk(`Cita agendada: ${cliente.nombre}, ${hora} · ${espacio(ubic, cabina)}`);
  };

  return (
    <Tarjeta titulo="Nueva cita" accion={<button className="text-sm text-stone-500" onClick={onCancel}>Cerrar</button>}>
      <div className="space-y-3">
        <Campo label="Cliente"><BuscarCliente valor={cliente} onElegir={setCliente} /></Campo>
        <div className="grid grid-cols-3 gap-2">
          <Campo label="Hora"><input type="time" step={900} className={inputCls} value={hora} onChange={(e) => setHora(e.target.value)} /></Campo>
          <Campo label="Duración">
            <select className={inputCls} value={dur} onChange={(e) => setDur(Number(e.target.value))}>{[30, 45, 60, 90, 120].map((d) => <option key={d} value={d}>{d} min</option>)}</select>
          </Campo>
          <Campo label={ubic.tipo === "isla" ? "Espacio" : "Cabina"}>
            <select className={inputCls} value={cabina} onChange={(e) => setCabina(Number(e.target.value))}>{Array.from({ length: ubic.cabinas }, (_, i) => <option key={i} value={i + 1}>{espacio(ubic, i + 1)}</option>)}</select>
          </Campo>
        </div>
        {cabVip && <label className="flex items-start gap-2 rounded-xl border border-linea bg-[#f3ece0] p-2 text-sm">
          <input type="checkbox" className="mt-1" checked={vip} onChange={(e) => { setVip(e.target.checked); if (e.target.checked) setCabina(cabVip.numero); }} />
          <span>Facial doble o con intención de venta fuerte<span className="block text-xs text-stone-500">Se agenda en {espacio(ubic, cabVip.numero)} y la facialista se mueve a esa cabina.</span></span>
        </label>}
        {est === "cerrada" && <Aviso tipo="error">Esa cabina está bloqueada a esa hora. Elige otra.</Aviso>}
        {est === "solo_isla" && <Aviso tipo="info">{cab?.descansa ? `${cab.facialista} descansa ese día: ` : "Cabina sin facialista a esa hora: "}esta cita la atiende un asesor de isla.</Aviso>}
        <Campo label="Servicio">
          <select className={inputCls} value={servicio} onChange={(e) => setServicio(e.target.value)}>
            <option value="">Facial</option>{servicios.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Campo>
        <Campo label="Facialista (opcional)">
          <select className={inputCls} value={facialista} onChange={(e) => setFacialista(e.target.value)}>
            <option value="">Sin asignar</option>{facialistas.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
          </select>
        </Campo>
        <Campo label="Notas"><input className={inputCls} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Ej. piel sensible, viene con su mamá…" /></Campo>
        <Btn className="w-full py-3" onClick={guardar} disabled={guardando || est === "cerrada"}>{guardando ? "Guardando…" : "Agendar"}</Btn>
      </div>
    </Tarjeta>
  );
}

function DetalleCita({ cita, ubic, facialistas, esGerente, onCambio, onError, onCerrar }: {
  cita: Cita; ubic: Ubic | undefined; facialistas: { id: string; nombre: string }[]; esGerente: boolean;
  onCambio: (c: Cita) => void; onError: (m: string) => void; onCerrar: () => void }) {
  const [notas, setNotas] = useState(cita.notas || "");
  useEffect(() => setNotas(cita.notas || ""), [cita]);
  const actualizar = async (campos: Partial<Cita>) => {
    const { data, error } = await supabase.from("citas").update(campos).eq("id", cita.id).select(COLS).single();
    if (error) return onError(errorTexto(error));
    if (campos.estatus === "no_asistio") avisar("no_asistio", cita.id);
    onCambio(data as Cita);
  };
  const ini = minutosMX(cita.inicio);
  // Completo solo para administración, operaciones y call center; en la sucursal, los últimos 4 dígitos
  const [cont, setCont] = useState<{ telefono: string | null; tapado: string | null } | null>(null);
  useEffect(() => { setCont(null); supabase.rpc("telefono_de_cita", { p_cita: cita.id }).then(({ data }) => setCont(data as typeof cont)); }, [cita.id]);
  const tel = cont?.telefono?.replace(/\D/g, "");
  return (
    <Tarjeta titulo={cita.cliente_nombre} accion={<button className="text-sm text-stone-500" onClick={onCerrar}>Cerrar</button>}>
      <div className="space-y-1 text-sm">
        <div><b>{hhmm(ini)} – {hhmm(ini + cita.duracion_min)}</b> · {espacio(ubic, cita.cabina)}</div>
        <div>{cita.servicio || "Facial"}</div>
        {cita.facialista_id && <div className="text-stone-500">Facialista: {facialistas.find((f) => f.id === cita.facialista_id)?.nombre}</div>}
        {tel && <div className="flex gap-3"><a className="underline" href={`tel:${tel}`}>{tel}</a>
          <a className="text-oro-oscuro underline" target="_blank" rel="noreferrer" href={`https://wa.me/52${tel.slice(-10)}`}>WhatsApp</a></div>}
        {!tel && cont?.tapado && <div className="text-stone-500">Tel. {cont.tapado}</div>}
        <div className="pt-1"><span className={`rounded-full border px-2 py-0.5 text-xs ${ESTATUS[cita.estatus].cls}`}>{ESTATUS[cita.estatus].txt}</span></div>
      </div>
      {(() => {
        const bloqueada = ["asistio", "no_asistio"].includes(cita.estatus) && !esGerente;
        return (
          <>
            <div className="mt-4 text-xs font-medium uppercase tracking-wider text-stone-500">Asistencia del cliente</div>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <Btn tipo={cita.estatus === "asistio" ? "primario" : "secundario"} disabled={bloqueada} onClick={() => actualizar({ estatus: "asistio" })}>✓ Asistió</Btn>
              <Btn tipo={cita.estatus === "no_asistio" ? "primario" : "secundario"} disabled={bloqueada} onClick={() => actualizar({ estatus: "no_asistio" })}>✕ No asistió</Btn>
            </div>
            {bloqueada && <p className="mt-1 text-xs text-stone-500">La asistencia ya quedó marcada. Solo un gerente puede cambiarla.</p>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Btn tipo="secundario" disabled={bloqueada} onClick={() => actualizar({ estatus: "confirmada" })}>Confirmada</Btn>
              <Btn tipo="peligro" disabled={bloqueada} onClick={() => actualizar({ estatus: "cancelada" })}>Cancelar</Btn>
            </div>
          </>
        );
      })()}
      <div className="mt-3 flex gap-2">
        <input className={inputCls} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Notas" />
        <Btn tipo="secundario" onClick={() => actualizar({ notas: notas || null })}>Guardar</Btn>
      </div>
    </Tarjeta>
  );
}

function ConfigCabinas({ ubic, dia, cabs, facialistas, onCerrar, onCambio, onError }: {
  ubic: Ubic; dia: string; cabs: CabDia[]; facialistas: { id: string; nombre: string }[];
  onCerrar: () => void; onCambio: (m?: string) => void; onError: (m: string) => void }) {
  const [bloqueos, setBloqueos] = useState<(Bloqueo & { numero: number })[]>([]);
  const cargarB = useCallback(async () => {
    const { data } = await supabase.from("cabina_bloqueos").select("id,numero,desde,hasta,modo,motivo").eq("ubicacion_id", ubic.id).gte("hasta", new Date().toISOString()).order("desde");
    setBloqueos((data as (Bloqueo & { numero: number })[]) || []);
  }, [ubic.id]);
  useEffect(() => { cargarB(); }, [cargarB, cabs]);
  const [b, setB] = useState({ numero: 1, desde: dia, hIni: "", hasta: dia, hFin: "", modo: "solo_isla", motivo: "" });
  useEffect(() => setB((x) => ({ ...x, desde: dia, hasta: dia })), [dia]);
  const [ocupado, setOcupado] = useState(false);

  const bloquear = async () => {
    if (!b.motivo.trim()) return onError("Escribe el motivo del bloqueo");
    const desde = new Date(`${b.desde}T${b.hIni || "00:00"}:00-06:00`).toISOString();
    const hasta = b.hFin ? new Date(`${b.hasta}T${b.hFin}:00-06:00`).toISOString() : new Date(new Date(`${b.hasta}T00:00:00-06:00`).getTime() + 864e5).toISOString();
    setOcupado(true);
    const { data, error } = await supabase.rpc("bloquear_cabina", { p_ubic: ubic.id, p_num: b.numero, p_desde: desde, p_hasta: hasta, p_modo: b.modo, p_motivo: b.motivo });
    setOcupado(false);
    if (error) return onError(errorTexto(error));
    const citas = (data as { citas: { cliente: string; inicio: string }[] }).citas || [];
    setB({ ...b, motivo: "" });
    await cargarB();
    onCambio(citas.length ? `Cabina bloqueada. Ojo: ya había ${citas.length} cita(s) en ese horario (${citas.map((c) => `${c.cliente} ${hhmm(minutosMX(c.inicio))}`).join(", ")}). Muévelas a otra cabina.` : "Cabina bloqueada");
  };
  const quitar = async (id: number) => {
    const { error } = await supabase.rpc("quitar_bloqueo", { p_id: id });
    if (error) return onError(errorTexto(error));
    await cargarB(); onCambio("Bloqueo quitado");
  };
  const fmt = (iso: string) => new Date(iso).toLocaleString("es-MX", { timeZone: "America/Mexico_City", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <Tarjeta titulo="Cabinas y bloqueos" accion={<button className="text-sm text-stone-500" onClick={onCerrar}>Cerrar</button>}>
      <div className="space-y-4">
        <p className="text-sm text-stone-600">Las citas se acomodan solas en este orden: primero las cabinas con facialista, luego la que atiende isla y al final la VIP.</p>
        {Array.from({ length: ubic.cabinas }, (_, i) => <CabinaFila key={i} ubic={ubic} numero={i + 1} cab={cabs.find((c) => c.numero === i + 1)} facialistas={facialistas} onCambio={onCambio} onError={onError} />)}

        <div className="rounded-xl border border-linea p-3">
          <div className="mb-2 font-medium">Bloquear una cabina</div>
          <div className="grid grid-cols-2 gap-2">
            <Campo label="Cabina"><select className={inputCls} value={b.numero} onChange={(e) => setB({ ...b, numero: Number(e.target.value) })}>
              {Array.from({ length: ubic.cabinas }, (_, i) => <option key={i} value={i + 1}>{espacio(ubic, i + 1)}</option>)}</select></Campo>
            <Campo label="Tipo"><select className={inputCls} value={b.modo} onChange={(e) => setB({ ...b, modo: e.target.value })}>
              <option value="solo_isla">La atiende isla</option><option value="cerrada">Cerrada</option></select></Campo>
            <Campo label="Desde"><input type="date" className={inputCls} value={b.desde} onChange={(e) => setB({ ...b, desde: e.target.value, hasta: e.target.value > b.hasta ? e.target.value : b.hasta })} /></Campo>
            <Campo label="Hora (opcional)"><input type="time" step={900} className={inputCls} value={b.hIni} onChange={(e) => setB({ ...b, hIni: e.target.value })} /></Campo>
            <Campo label="Hasta"><input type="date" className={inputCls} value={b.hasta} min={b.desde} onChange={(e) => setB({ ...b, hasta: e.target.value })} /></Campo>
            <Campo label="Hora (opcional)"><input type="time" step={900} className={inputCls} value={b.hFin} onChange={(e) => setB({ ...b, hFin: e.target.value })} /></Campo>
          </div>
          <input className={inputCls + " mt-2"} placeholder="Motivo: vacaciones, incapacidad, mantenimiento…" value={b.motivo} onChange={(e) => setB({ ...b, motivo: e.target.value })} />
          <p className="mt-1 text-xs text-stone-500">Sin horas se bloquea el día completo.</p>
          <Btn className="mt-2 w-full" disabled={ocupado} onClick={bloquear}>{ocupado ? "Guardando…" : "Bloquear"}</Btn>
        </div>

        <div>
          <div className="mb-1 text-xs font-medium uppercase tracking-wider text-stone-500">Bloqueos vigentes</div>
          <ul className="divide-y divide-crema text-sm">
            {bloqueos.map((x) => (
              <li key={x.id} className="flex items-start justify-between gap-2 py-2">
                <span><b>{espacio(ubic, x.numero)}</b> · {x.modo === "cerrada" ? "Cerrada" : "Sin facialista"} · {x.motivo}
                  <span className="block text-xs text-stone-500">{fmt(x.desde)} → {fmt(x.hasta)}</span></span>
                <button className="shrink-0 text-xs text-[#7a2e22] underline" onClick={() => quitar(x.id)}>Quitar</button>
              </li>))}
            {bloqueos.length === 0 && <li className="py-3 text-stone-500">Sin bloqueos</li>}
          </ul>
        </div>
      </div>
    </Tarjeta>
  );
}

function CabinaFila({ ubic, numero, cab, facialistas, onCambio, onError }: {
  ubic: Ubic; numero: number; cab: CabDia | undefined; facialistas: { id: string; nombre: string }[]; onCambio: (m?: string) => void; onError: (m: string) => void }) {
  const [nombre, setNombre] = useState(cab?.nombre || "");
  const [tipo, setTipo] = useState<string>(cab?.tipo || "libre");
  const [fac, setFac] = useState(cab?.facialista_id || "");
  const [descanso, setDescanso] = useState<string>(cab?.dias_descanso?.[0] != null ? String(cab.dias_descanso[0]) : "");
  useEffect(() => { setNombre(cab?.nombre || ""); setTipo(cab?.tipo || "libre"); setFac(cab?.facialista_id || ""); setDescanso(cab?.dias_descanso?.[0] != null ? String(cab.dias_descanso[0]) : ""); }, [cab]);
  const guardar = async () => {
    if (tipo === "facialista" && !fac) return onError(`Elige la facialista de ${espacioBase(ubic, numero)}`);
    const { error } = await supabase.rpc("guardar_cabina", { p_ubic: ubic.id, p_num: numero, p_nombre: nombre, p_tipo: tipo, p_facialista: tipo === "facialista" ? fac : null,
      p_descanso: descanso === "" ? [] : [Number(descanso)] });
    if (error) return onError(errorTexto(error));
    onCambio(`${nombre || espacioBase(ubic, numero)} guardada`);
  };
  return (
    <div className="rounded-xl border border-linea p-3">
      <div className="grid grid-cols-2 gap-2">
        <Campo label={`Cabina ${numero}`}><input className={inputCls} value={nombre} placeholder={espacioBase(ubic, numero)} onChange={(e) => setNombre(e.target.value)} /></Campo>
        <Campo label="Uso"><select className={inputCls} value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="facialista">Facialista fija</option><option value="vip">VIP</option><option value="libre">Libre</option></select></Campo>
        {tipo === "facialista" && <>
          <Campo label="Facialista"><select className={inputCls} value={fac} onChange={(e) => setFac(e.target.value)}>
            <option value="">Elige…</option>{facialistas.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}</select></Campo>
          <Campo label="Descansa"><select className={inputCls} value={descanso} onChange={(e) => setDescanso(e.target.value)}>
            <option value="">No descansa</option>{[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{DIAS[d]}</option>)}</select></Campo>
        </>}
      </div>
      {tipo === "facialista" && <p className="mt-1 text-xs text-stone-500">El día que descansa, la cabina se pinta y la atienden asesores de isla; las citas se mandan primero a la otra cabina.</p>}
      <Btn tipo="secundario" className="mt-2 w-full" onClick={guardar}>Guardar</Btn>
    </div>
  );
}
