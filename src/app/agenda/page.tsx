"use client";
import { esGerenteRol } from "@/lib/permisos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { hoyMX, errorTexto } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, inputCls, inputBase, Campo } from "@/components/ui";
import BuscarCliente, { Cliente } from "@/components/BuscarCliente";
import { avisar } from "@/lib/avisar";

type Ubic = { id: number; nombre: string; cabinas: number; tipo: string };
type Cita = { id: number; ubicacion_id: number; cabina: number; inicio: string; duracion_min: number; cliente_id: number | null; cliente_nombre: string;
  telefono: string | null; servicio: string | null; facialista_id: string | null; estatus: string; notas: string | null };

const HORA_INI = 10, HORA_FIN = 21, PASO = 30;
const SLOTS = Array.from({ length: ((HORA_FIN - HORA_INI) * 60) / PASO }, (_, i) => HORA_INI * 60 + i * PASO);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const minutosMX = (iso: string) => {
  const [h, m] = new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit" }).split(":").map(Number);
  return h * 60 + m;
};
const espacio = (u: Ubic | undefined, n: number) => (u?.tipo === "isla" ? (u.cabinas > 1 ? `Facial ${n}` : "Facial") : `Cabina ${n}`);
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
    const { data } = await supabase.from("citas").select("*").eq("ubicacion_id", ubicId).gte("inicio", ini).lte("inicio", fin).order("inicio");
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
            <div className="grid min-w-[480px]" style={{ gridTemplateColumns: `64px repeat(${ubic?.cabinas || 1}, minmax(160px,1fr))`, gridTemplateRows: `36px repeat(${SLOTS.length}, 34px)` }}>
              <div />
              {Array.from({ length: ubic?.cabinas || 0 }, (_, i) => (
                <div key={i} className="border-b border-linea pb-2 text-center font-serif text-lg font-semibold" style={{ gridColumn: i + 2, gridRow: 1 }}>{espacio(ubic, i + 1)}</div>
              ))}
              {SLOTS.map((m, r) => (
                <div key={m} className={`pr-2 text-right text-xs text-stone-400 ${m % 60 === 0 ? "" : "opacity-0"}`} style={{ gridColumn: 1, gridRow: r + 2 }}>{hhmm(m)}</div>
              ))}
              {Array.from({ length: ubic?.cabinas || 0 }, (_, c) => SLOTS.map((m, r) => (
                <button key={`${c}-${m}`} title={`Agendar ${hhmm(m)} · ${espacio(ubic, c + 1)}`}
                  onClick={() => { setSel(null); setMsg(null); setNueva({ cabina: c + 1, min: m }); }}
                  className={`border-l border-linea transition hover:bg-oro/10 ${m % 60 === 0 ? "border-t border-t-linea" : "border-t border-t-crema border-dashed"}`}
                  style={{ gridColumn: c + 2, gridRow: r + 2 }} />
              )))}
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
          <p className="mt-3 text-xs text-stone-500">Toca un espacio vacío para agendar. Toca una cita para confirmarla, marcar asistencia o cancelarla.</p>
        </Tarjeta>

        <div className="space-y-4">
          {nueva && ubic && <NuevaCita ubic={ubic} dia={dia} slot={nueva} servicios={servicios} facialistas={facialistas}
            onCancel={() => setNueva(null)} onOk={async (m) => { setNueva(null); setMsg({ t: "ok", m }); await cargar(); }} onError={(m) => setMsg({ t: "error", m })} />}
          {sel && <DetalleCita cita={sel} ubic={ubic} facialistas={facialistas} esGerente={esGerenteRol(usuario?.rol || "")}
            onCambio={async (c) => { setSel(c); await cargar(); }} onError={(m) => setMsg({ t: "error", m })} onCerrar={() => setSel(null)} />}
          {!nueva && !sel && (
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

function NuevaCita({ ubic, dia, slot, servicios, facialistas, onCancel, onOk, onError }: {
  ubic: Ubic; dia: string; slot: { cabina: number; min: number }; servicios: string[]; facialistas: { id: string; nombre: string }[];
  onCancel: () => void; onOk: (m: string) => void; onError: (m: string) => void }) {
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [cabina, setCabina] = useState(slot.cabina);
  const [hora, setHora] = useState(hhmm(slot.min));
  const [dur, setDur] = useState(60);
  const [servicio, setServicio] = useState("");
  const [facialista, setFacialista] = useState("");
  const [notas, setNotas] = useState("");
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { setCabina(slot.cabina); setHora(hhmm(slot.min)); }, [slot]);

  const guardar = async () => {
    if (!cliente) return onError("Elige o da de alta al cliente");
    setGuardando(true);
    const { data: nuevaCita, error } = await supabase.from("citas").insert({
      ubicacion_id: ubic.id, cabina, inicio: new Date(`${dia}T${hora}:00-06:00`).toISOString(), duracion_min: dur,
      cliente_id: cliente.id, cliente_nombre: cliente.nombre, telefono: cliente.telefono, servicio: servicio || null,
      facialista_id: facialista || null, notas: notas || null }).select("id").single();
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
        <Btn className="w-full py-3" onClick={guardar} disabled={guardando}>{guardando ? "Guardando…" : "Agendar"}</Btn>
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
    const { data, error } = await supabase.from("citas").update(campos).eq("id", cita.id).select("*").single();
    if (error) return onError(errorTexto(error));
    if (campos.estatus === "no_asistio") avisar("no_asistio", cita.id);
    onCambio(data as Cita);
  };
  const ini = minutosMX(cita.inicio);
  const tel = cita.telefono?.replace(/\D/g, "");
  return (
    <Tarjeta titulo={cita.cliente_nombre} accion={<button className="text-sm text-stone-500" onClick={onCerrar}>Cerrar</button>}>
      <div className="space-y-1 text-sm">
        <div><b>{hhmm(ini)} – {hhmm(ini + cita.duracion_min)}</b> · {espacio(ubic, cita.cabina)}</div>
        <div>{cita.servicio || "Facial"}</div>
        {cita.facialista_id && <div className="text-stone-500">Facialista: {facialistas.find((f) => f.id === cita.facialista_id)?.nombre}</div>}
        {tel && <div className="flex gap-3"><a className="underline" href={`tel:${tel}`}>{tel}</a>
          <a className="text-oro-oscuro underline" target="_blank" rel="noreferrer" href={`https://wa.me/52${tel.slice(-10)}`}>WhatsApp</a></div>}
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
