"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorTexto } from "@/lib/fmt";
import { Aviso, Btn, Tarjeta, inputBase } from "@/components/ui";
import Ficha from "./Ficha";
import { EMBUDOS, Fila, Guion, Persona, Plantilla, Sucursal, diaDe, guionDe, hora, llenar, masDias } from "./comun";
import { hoyMX } from "@/lib/fmt";

type Dia = { meta: number; llamadas: number; contestaron: number; agendadas: number; whatsapps: number; pendientes: number };
const n = (x: number) => Number(x || 0).toLocaleString("es-MX");

// Cola de llamadas: un cliente a la vez, lo más urgente primero
export default function Cola({ activo, plantillas, guiones, sucursales, equipo, jefe }: { activo: boolean; plantillas: Plantilla[]; guiones: Guion[]; sucursales: Sucursal[]; equipo: Persona[]; jefe: boolean }) {
  const [embudo, setEmbudo] = useState(""); const [ubic, setUbic] = useState("");
  const [f, setF] = useState<Fila | null>(null); const [vacia, setVacia] = useState(false);
  const [dia, setDia] = useState<Dia | null>(null);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [cargando, setCargando] = useState(false); const [vuelta, setVuelta] = useState(0);
  const saltados = useRef<number[]>([]);

  useEffect(() => { try { const g = JSON.parse(localStorage.getItem("stg_cola") || "{}"); setEmbudo(g.embudo || ""); setUbic(g.ubic || ""); } catch {} }, []);
  const guardar = (e: string, u: string) => { setEmbudo(e); setUbic(u); try { localStorage.setItem("stg_cola", JSON.stringify({ embudo: e, ubic: u })); } catch {} };

  const cargarDia = useCallback(async () => { const { data } = await supabase.rpc("crm_mi_dia"); if (data) setDia(data as Dia); }, []);
  useEffect(() => { if (activo) cargarDia(); }, [activo, cargarDia]);
  // Al salir de la cola, el cliente que tenía tomado queda libre para los demás
  useEffect(() => () => { supabase.rpc("crm_soltar"); }, []);

  const traer = async (id: number) => {
    const { data } = await supabase.rpc("crm_lista", { p: { id: String(id), vence: false, limite: 1 } });
    return ((data as { filas: Fila[] } | null)?.filas || [])[0] || null;
  };
  const siguiente = async () => {
    setCargando(true); setVacia(false);
    const { data, error } = await supabase.rpc("crm_siguiente", { p: { embudo, ubic, excluir: saltados.current } });
    if (error) { setCargando(false); return setMsg({ t: "error", m: errorTexto(error) }); }
    const id = (data as { id: number } | null)?.id;
    const fila = id ? await traer(id) : null;
    setCargando(false); setF(fila); setVacia(!fila); setVuelta((v) => v + 1); cargarDia();
  };
  const terminar = async () => { await supabase.rpc("crm_soltar"); setF(null); saltados.current = []; setVacia(false); };

  const [vista, setVista] = useState<"cola" | "confirmar">("cola");
  const pct = dia ? Math.min(100, Math.round((dia.llamadas / Math.max(1, dia.meta)) * 100)) : 0;
  const g = f ? guiones.find((x) => x.clave === guionDe(f)) : null;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-linea bg-white p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><div className="text-xs uppercase tracking-wider text-stone-500">Llamadas de hoy</div>
            <div className="font-serif text-4xl font-semibold">{n(dia?.llamadas ?? 0)} <span className="text-xl font-normal text-stone-500">de {n(dia?.meta ?? 100)}</span></div></div>
          <div className="flex flex-wrap gap-5 text-sm">
            <div><div className="text-stone-500">Contestaron</div><b className="text-lg">{n(dia?.contestaron ?? 0)}</b></div>
            <div><div className="text-stone-500">Citas agendadas</div><b className="text-lg">{n(dia?.agendadas ?? 0)}</b></div>
            <div><div className="text-stone-500">WhatsApp</div><b className="text-lg">{n(dia?.whatsapps ?? 0)}</b></div>
            <div><div className="text-stone-500">Pendientes</div><b className="text-lg">{n(dia?.pendientes ?? 0)}</b></div>
          </div>
        </div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-crema"><div className={`h-full rounded-full ${pct >= 100 ? "bg-[#3d6b4f]" : "bg-oro"}`} style={{ width: `${pct}%` }} /></div>
      </div>

      <div className="flex rounded-full border border-linea bg-white p-1 text-sm w-fit">
        {([["cola", "Cola de llamadas"], ["confirmar", "Confirmar citas de mañana"]] as const).map(([k, t]) => (
          <button key={k} onClick={() => { setVista(k); if (k === "confirmar") terminar(); }} className={`rounded-full px-4 py-1.5 ${vista === k ? "bg-carbon text-oro-claro" : "text-stone-600"}`}>{t}</button>))}
      </div>
      {vista === "confirmar" ? <ConfirmarManana plantillas={plantillas} onHecho={cargarDia} /> : <>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Cartera" className={inputBase} value={embudo} onChange={(e) => guardar(e.target.value, ubic)}><option value="">Todas las carteras</option>{Object.entries(EMBUDOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <select aria-label="Sucursal" className={inputBase} value={ubic} onChange={(e) => guardar(embudo, e.target.value)}><option value="">Todas las sucursales</option>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
        <Btn disabled={cargando} onClick={() => { saltados.current = []; siguiente(); }}>{cargando ? "Buscando…" : f ? "Siguiente cliente" : "Empezar a llamar"}</Btn>
        {f && <Btn tipo="secundario" disabled={cargando} onClick={() => { saltados.current.push(f.id); siguiente(); }}>Saltar este</Btn>}
        {f && <button className="px-2 text-sm text-stone-500 underline" onClick={terminar}>Terminar</button>}
      </div>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      {vacia && <Aviso tipo="ok">No hay más clientes pendientes para hoy con estos filtros.{jefe ? " Puedes cargar más desde Carteras." : ""}</Aviso>}
      {!f && !vacia && <p className="rounded-2xl border border-dashed border-linea p-10 text-center text-stone-500">Dale a <b>Empezar a llamar</b>: te sale un cliente a la vez, lo más urgente primero (confirmaciones de cita, por reagendar, post venta, activación y reactivación). Mientras lo tienes en pantalla nadie más lo toma.</p>}

      {f && (
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_440px]">
          <Tarjeta titulo={g ? `Guion · ${g.nombre}` : "Guion"}>
            <p className="whitespace-pre-line text-[15px] leading-relaxed">{g ? llenar(g.texto, f, "") : "Sin guion para este caso."}</p>
            <p className="mt-3 text-xs text-stone-500">Lo que está entre [corchetes] lo completas tú. La gerente de call center edita los guiones en la pestaña Mensajes.</p>
          </Tarjeta>
          <Ficha key={`${f.id}-${vuelta}`} f={f} modoInicial="llamada" plantillas={plantillas} sucursales={sucursales.filter((s) => s.cabinas > 0)} equipo={equipo} jefe={jefe}
            onCambio={async (m, cerrado) => {
              setMsg({ t: "ok", m }); cargarDia();
              if (m.startsWith("Nota") || m.startsWith("Seguimiento reasignado")) { const x = await traer(f.id); if (x) setF(x); return; }
              if (!cerrado && /asistió|no asistió/.test(m)) { const x = await traer(f.id); if (x) setF(x); return; }
              siguiente();
            }}
            onCerrar={terminar} />
        </div>)}
      </>}
    </div>
  );
}

// Confirmación rápida: todas las citas de mañana, una por una con su WhatsApp listo
function ConfirmarManana({ plantillas, onHecho }: { plantillas: Plantilla[]; onHecho: () => void }) {
  const manana = masDias(hoyMX(), 1);
  const [filas, setFilas] = useState<Fila[]>([]); const [cargando, setCargando] = useState(true);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null); const [enviado, setEnviado] = useState<Record<number, boolean>>({});
  const cargar = useCallback(async () => {
    const { data } = await supabase.rpc("crm_lista", { p: { etapa: "cita", vence: false, limite: 200 } });
    setFilas((((data as { filas: Fila[] } | null)?.filas) || []).filter((f) => f.cita_inicio && diaDe(f.cita_inicio) === manana)
      .sort((a, b) => (a.cita_estatus === "confirmada" ? 1 : 0) - (b.cita_estatus === "confirmada" ? 1 : 0) || a.cita_inicio!.localeCompare(b.cita_inicio!)));
    setCargando(false);
  }, [manana]);
  useEffect(() => { cargar(); }, [cargar]);
  const registrar = async (f: Fila, canal: string, resultado: string, plantilla?: string) => {
    const { error } = await supabase.rpc("crm_registrar", { p: { op: f.id, canal, resultado, plantilla: plantilla || "" } });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: `${f.nombre}: ${resultado === "confirmo" ? "confirmó" : resultado === "cancelo" ? "canceló" : "WhatsApp registrado"}` }); onHecho(); cargar();
  };
  const whats = (f: Fila) => {
    const p = plantillas.find((x) => x.clave === "confirmacion" && x.activa);
    const texto = p ? llenar(p.texto, f, "") : `Hola ${f.nombre.split(" ")[0]}, te escribimos de Spa To Go para confirmar tu facial de mañana a las ${hora(f.cita_inicio!)}. ¿Nos confirmas?`;
    window.open(`https://wa.me/52${f.telefono}?text=${encodeURIComponent(texto)}`, "_blank");
    setEnviado((e) => ({ ...e, [f.id]: true })); registrar(f, "whatsapp", "enviado", p ? "confirmacion" : "propio");
  };
  const pendientes = filas.filter((f) => f.cita_estatus !== "confirmada").length;
  return (
    <Tarjeta titulo={`Citas de mañana · ${filas.length}`} accion={<span className="text-sm text-stone-500">{pendientes} sin confirmar</span>}>
      {msg && <div className="mb-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
      {cargando ? <p className="text-sm text-stone-500">Cargando…</p> : filas.length === 0 ? <p className="py-6 text-center text-sm text-stone-500">No hay faciales agendados para mañana desde el CRM.</p> : (
        <ul className="divide-y divide-crema">{filas.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1"><div className="font-medium">{f.nombre} <span className="font-normal text-stone-500">· {hora(f.cita_inicio!)} · {f.cita_sucursal}</span></div>
              <div className="text-sm">{f.cita_estatus === "confirmada" ? <span className="text-[#3d6b4f]">Confirmada</span> : <span className="text-[#7a2e22]">Sin confirmar</span>}{f.telefono && <> · <a className="underline" href={`tel:+52${f.telefono}`}>{f.telefono}</a></>}</div></div>
            {f.cita_estatus !== "confirmada" && <>
              {f.telefono && <Btn tipo={enviado[f.id] ? "secundario" : "primario"} onClick={() => whats(f)}>{enviado[f.id] ? "Reenviar" : "WhatsApp"}</Btn>}
              <Btn tipo="secundario" onClick={() => registrar(f, "whatsapp", "confirmo")}>Confirmó</Btn>
              <Btn tipo="secundario" onClick={() => window.confirm(`¿${f.nombre} canceló su facial?`) && registrar(f, "whatsapp", "cancelo")}>Canceló</Btn></>}
          </li>))}</ul>)}
    </Tarjeta>
  );
}
