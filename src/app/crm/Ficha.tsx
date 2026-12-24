"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, errorTexto, hoyMX } from "@/lib/fmt";
import { avisar } from "@/lib/avisar";
import { Aviso, Btn, Campo, Tarjeta, inputCls } from "@/components/ui";
import { CIERRES, ETAPAS, EMBUDOS, Fila, Persona, Plantilla, RESULTADOS, Sucursal, diaCorto, diaDe, diaLargo, fechaCorta, hora, llenar, masDias, plantillaSugerida, toca } from "./comun";

type Det = {
  actividades: { id: number; fecha: string; canal: string; resultado: string; plantilla: string | null; nota: string | null; usuario: string }[];
  compras: { id: number; codigo: string; fecha: string; sucursal: string; tipo: string; estatus: string; total: number; pagado: number; comentarios: string | null; asesores: string | null; items: { id: number; n: string; q: number }[] }[];
  resumen: { compras: number; total: number; primera: string | null; debe: number }; quejas: number;
};
type Control = { completo?: string; instrucciones?: string; explicacion?: string; molestia?: string; piel?: string };
const PREGUNTAS: { k: "completo" | "instrucciones" | "explicacion" | "molestia"; t: string; mal: string }[] = [
  { k: "completo", t: "¿Recibió todo?", mal: "no" }, { k: "instrucciones", t: "¿Tiene las instrucciones?", mal: "no" },
  { k: "explicacion", t: "¿Le explicaron bien?", mal: "no" }, { k: "molestia", t: "¿Alguna molestia?", mal: "si" }];

export default function Ficha({ f, plantillas, sucursales, equipo, jefe, modoInicial = "", onCambio, onCerrar }: {
  f: Fila; modoInicial?: "" | "agendar" | "llamada"; plantillas: Plantilla[]; sucursales: Sucursal[]; equipo: Persona[]; jefe: boolean; onCambio: (m: string, cerrado: boolean) => void; onCerrar: () => void }) {
  const [det, setDet] = useState<Det | null>(null);
  const [err, setErr] = useState("");
  const [modo, setModo] = useState<"" | "llamada" | "whatsapp" | "agendar" | "nota">("");
  const [ocupado, setOcupado] = useState(false);
  const [nota, setNota] = useState("");
  const [sig, setSig] = useState(""); const [hr, setHr] = useState("");
  const [ctl, setCtl] = useState<Control>({}); const [queja, setQueja] = useState("");

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.rpc("crm_ficha", { p_op: f.id });
    if (error) setErr(errorTexto(error)); else setDet(data as Det);
  }, [f.id]);
  useEffect(() => { setModo(modoInicial); setNota(""); setSig(""); setHr(""); setCtl({}); setQueja(""); setErr(""); setDet(null); cargar(); }, [f.id, cargar, modoInicial]);

  const registrar = async (canal: string, resultado: string, extra: Record<string, unknown> = {}, callar = false) => {
    if (ocupado) return false;
    setOcupado(true); setErr("");
    const hayControl = canal !== "nota" && Object.keys(ctl).length > 0;
    const { data, error } = await supabase.rpc("crm_registrar", { p: { op: f.id, canal, resultado, nota, siguiente: resultado === "contesto" || resultado === "no_contesto" ? sig : "", hora: hr, control: hayControl ? ctl : null, queja_detalle: queja, ...extra } });
    setOcupado(false);
    if (error) { setErr(errorTexto(error)); return false; }
    const r = data as { cierre?: string | null; siguiente?: string | null };
    if (hayControl && (ctl.completo === "no" || ctl.instrucciones === "no" || ctl.explicacion === "no" || ctl.molestia === "si")) avisar("queja", f.id);
    if (callar) return true;
    setNota(""); setSig(""); setHr(""); setCtl({}); setQueja(""); setModo("");
    cargar();
    onCambio(resultado === "nota" ? "Nota guardada" : `${f.nombre}: ${RESULTADOS[resultado].toLowerCase()}. ${r.cierre ? `Seguimiento cerrado (${CIERRES[r.cierre].toLowerCase()}).` : r.siguiente ? `Siguiente paso: ${fechaCorta(r.siguiente)}.` : ""}`, !!r.cierre);
    return true;
  };

  // Un toque: abre WhatsApp con el mensaje sugerido y registra el mensaje y la llamada sin respuesta
  const noContestoWhats = async () => {
    const clave = conCita ? (diaDe(f.cita_inicio!) === hoyMX() ? "recordatorio" : "confirmacion") : "no_localizado";
    const p = plantillas.find((x) => x.clave === clave && x.activa);
    const texto = p ? llenar(p.texto, f, "") : `Hola ${f.nombre.split(" ")[0]}, te buscamos de Spa To Go. ¿Nos regalas un momento?`;
    window.open(`https://wa.me/52${f.telefono}?text=${encodeURIComponent(texto)}`, "_blank");
    if (await registrar("whatsapp", "enviado", { plantilla: p ? clave : "propio" }, true)) await registrar("llamada", "no_contesto");
  };
  const ult = det?.compras[0];
  const hayMal = ctl.completo === "no" || ctl.instrucciones === "no" || ctl.explicacion === "no" || ctl.molestia === "si";
  const conCita = f.etapa === "cita" && !!f.cita_inicio;
  const pasada = conCita && diaDe(f.cita_inicio!) <= hoyMX();
  const pestana = (m: typeof modo, t: string) => (
    <button onClick={() => { setModo(modo === m ? "" : m); setErr(""); }} className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition ${modo === m ? "border-carbon bg-carbon text-oro-claro" : "border-linea bg-white hover:border-oro"}`}>{t}</button>);

  const asistencia = async (estatus: string) => {
    const { error } = await supabase.from("citas").update({ estatus }).eq("id", f.cita_id);
    if (error) return setErr(errorTexto(error));
    if (estatus === "no_asistio" && f.cita_id) avisar("no_asistio", f.cita_id);
    onCambio(`${f.nombre}: ${estatus === "asistio" ? "asistió" : "no asistió"}`, false);
  };

  return (
    <Tarjeta titulo={f.nombre} accion={<button className="px-2 py-1 text-sm text-stone-500 underline" onClick={onCerrar}>Cerrar</button>}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {f.telefono ? <a className="text-lg font-semibold underline decoration-oro underline-offset-4" href={`tel:+52${f.telefono}`}>{f.telefono}</a> : <span className="text-[#7a2e22]">Sin teléfono válido</span>}
          <span className="text-stone-500">{EMBUDOS[f.embudo]} · {ETAPAS[f.etapa]}</span>
        </div>
        <div className="rounded-xl bg-crema px-4 py-3 text-sm"><b>{toca(f)}</b>
          {f.cita_inicio && conCita && <div className="mt-0.5">Facial: {diaLargo(f.cita_inicio)}, {hora(f.cita_inicio)} en {f.cita_sucursal}{f.cita_estatus === "confirmada" ? " (confirmada)" : ""}</div>}
          {f.siguiente_hora && <div className="mt-0.5">Marcar a las {f.siguiente_hora.slice(0, 5)}</div>}
        </div>
        {jefe && !!det?.quejas && <Aviso tipo="error">Tiene {det.quejas} queja{det.quejas > 1 ? "s" : ""} sin resolver.</Aviso>}
        {err && <Aviso tipo="error">{err}</Aviso>}

        {pasada && (
          <div className="grid grid-cols-2 gap-2">
            <Btn tipo="secundario" onClick={() => asistencia("asistio")}>Asistió</Btn>
            <Btn tipo="secundario" onClick={() => asistencia("no_asistio")}>No asistió</Btn>
          </div>)}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {pestana("llamada", "Llamada")}{pestana("whatsapp", "WhatsApp")}{pestana("agendar", conCita ? "Reagendar" : "Agendar")}{pestana("nota", "Nota")}
        </div>

        {modo === "llamada" && (
          <div className="space-y-3 rounded-xl border border-linea p-3">
            {f.embudo === "reciente" && f.etapa.startsWith("contacto") && (
              <div className="space-y-2">
                {PREGUNTAS.map((p) => (
                  <div key={p.k} className="flex items-center justify-between gap-2 text-sm">
                    <span>{p.t}</span>
                    <span className="flex gap-1">{["si", "no"].map((v) => (
                      <button key={v} aria-pressed={ctl[p.k] === v} onClick={() => { const n = { ...ctl }; if (n[p.k] === v) delete n[p.k]; else n[p.k] = v; setCtl(n); }}
                        className={`min-w-12 rounded-lg border px-3 py-1.5 ${ctl[p.k] === v ? (v === p.mal ? "border-[#7a2e22] bg-[#7a2e22] text-white" : "border-carbon bg-carbon text-oro-claro") : "border-linea"}`}>{v === "si" ? "Sí" : "No"}</button>))}</span>
                  </div>))}
                {ctl.molestia === "si" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ctl.piel === "si"} onChange={(e) => setCtl({ ...ctl, piel: e.target.checked ? "si" : undefined })} /> Es irritación o reacción en la piel</label>}
                {hayMal && <><textarea className={inputCls} rows={2} placeholder="Qué pasó, en palabras del cliente" value={queja} onChange={(e) => setQueja(e.target.value)} />
                  <p className="text-xs text-[#7a2e22]">Al guardar se le avisa a la gerente de call center en la pestaña Quejas.</p></>}
              </div>)}
            <input className={inputCls} placeholder="Nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <Campo label="Volver a marcar el"><input type="date" min={hoyMX()} className={inputCls} value={sig} onChange={(e) => setSig(e.target.value)} /></Campo>
              <Campo label="Hora"><input type="time" className={inputCls} value={hr} onChange={(e) => setHr(e.target.value)} /></Campo>
            </div>
            <div className="text-xs font-medium uppercase tracking-wider text-stone-500">¿Cómo terminó la llamada?</div>
            <div className="grid grid-cols-2 gap-2">
              <Btn tipo="secundario" disabled={ocupado} onClick={() => registrar("llamada", "no_contesto")}>No contestó</Btn>
              {f.telefono && <Btn className="col-span-2" tipo="secundario" disabled={ocupado} onClick={noContestoWhats}>No contestó + mandar WhatsApp</Btn>}
              <Btn tipo="secundario" disabled={ocupado} onClick={() => registrar("llamada", "contesto")}>Contestó, sin cita</Btn>
              {conCita ? <><Btn disabled={ocupado} onClick={() => registrar("llamada", "confirmo")}>Confirmó la cita</Btn>
                <Btn tipo="secundario" disabled={ocupado} onClick={() => registrar("llamada", "cancelo")}>Canceló la cita</Btn></>
                : <Btn className="col-span-2" disabled={ocupado} onClick={() => setModo("agendar")}>Aceptó: agendar facial</Btn>}
              <Btn tipo="secundario" disabled={ocupado} onClick={() => registrar("llamada", "no_interesa")}>No le interesa</Btn>
              <Btn tipo="secundario" disabled={ocupado} onClick={() => registrar("llamada", "telefono_invalido")}>Teléfono inválido</Btn>
            </div>
            <button className="py-1 text-sm text-[#7a2e22] underline" disabled={ocupado} onClick={() => window.confirm("¿El cliente pidió que no lo contactemos más? Ya no aparecerá en ninguna cartera.") && registrar("llamada", "no_contactar")}>Pidió que no lo contactemos</button>
          </div>)}

        {modo === "whatsapp" && <WhatsApp f={f} det={det} plantillas={plantillas} ocupado={ocupado} conCita={conCita} nota={nota} setNota={setNota} registrar={registrar} />}
        {modo === "agendar" && <Agendar f={f} sucursales={sucursales} onError={setErr} onOk={(m) => { setModo(""); cargar(); onCambio(m, false); }} />}
        {modo === "nota" && (
          <div className="flex gap-2"><input className={inputCls} placeholder="Escribe la nota" value={nota} onChange={(e) => setNota(e.target.value)} />
            <Btn disabled={ocupado || !nota.trim()} onClick={() => registrar("nota", "nota")}>Guardar</Btn></div>)}

        {jefe && (
          <Campo label="Lo atiende"><select className={inputCls} value={f.asignado_a || ""} onChange={async (e) => {
            const { error } = await supabase.rpc("crm_asignar", { p_op: f.id, p_usuario: e.target.value || null });
            if (error) setErr(errorTexto(error)); else onCambio("Seguimiento reasignado", false);
          }}><option value="">Nadie</option>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></Campo>)}

        {!det && !err && <p className="text-sm text-stone-500">Cargando compras…</p>}
        {det && (
          <>
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-stone-500">Última compra</h3>
              {ult ? (
                <div className="rounded-xl border border-linea p-3 text-sm">
                  <div className="flex items-baseline justify-between gap-2"><b>{diaCorto(ult.fecha)} · {ult.sucursal}</b><b>{$(ult.total)}</b></div>
                  <div className={ult.tipo === "apartado" && ult.estatus === "abierta" ? "font-medium text-[#7a2e22]" : "text-stone-600"}>
                    {ult.tipo === "apartado" ? (ult.estatus === "abierta" ? `Apartado: pagó ${$(ult.pagado)}, debe ${$(Number(ult.total) - Number(ult.pagado))}` : "Apartado liquidado") : "Pagada completa"}</div>
                  {ult.asesores && <div className="text-stone-600">Asesor(es): {ult.asesores}</div>}
                  <ul className="mt-1">{ult.items.map((i, k) => <li key={k}>{i.q} × {i.n.replace(/^[A-Z]{1,4}\s?-\s?/, "")}</li>)}</ul>
                  {ult.comentarios && <p className="mt-2 rounded-lg bg-[#efe6d3] px-3 py-2"><b>Comentario del ticket:</b> {ult.comentarios}</p>}
                </div>) : <p className="text-sm text-stone-500">Sin compras registradas</p>}
              {det.resumen.compras > 1 && <p className="mt-1 text-sm text-stone-600">{det.resumen.compras} compras por {$(det.resumen.total)}{det.resumen.primera ? `, cliente desde ${diaCorto(det.resumen.primera)}` : ""}{det.resumen.debe > 0 ? `. Debe ${$(det.resumen.debe)} en apartados` : ""}</p>}
              {det.compras.length > 1 && <details className="mt-1 text-sm"><summary className="cursor-pointer py-1 text-oro-oscuro">Ver compras anteriores</summary>
                <ul className="divide-y divide-crema">{det.compras.slice(1).map((v) => <li key={v.id} className="py-1.5"><div className="flex justify-between gap-2"><span>{diaCorto(v.fecha)} · {v.sucursal}</span><span>{$(v.total)}</span></div>
                  <div className="text-stone-500">{v.items.map((i) => i.n.replace(/^[A-Z]{1,4}\s?-\s?/, "")).join(", ")}</div>{v.comentarios && <div className="italic text-stone-600">{v.comentarios}</div>}</li>)}</ul></details>}
            </div>
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-stone-500">Seguimiento</h3>
              {det.actividades.length === 0 ? <p className="text-sm text-stone-500">Todavía nadie lo ha contactado</p> : (
                <ul className="divide-y divide-crema text-sm">{det.actividades.map((a) => <li key={a.id} className="py-1.5">
                  <div className="flex justify-between gap-2"><span>{a.resultado === "enviado" ? `WhatsApp: ${plantillas.find((p) => p.clave === a.plantilla)?.nombre || "mensaje"}` : `${RESULTADOS[a.resultado]}${a.canal === "whatsapp" ? " (WhatsApp)" : ""}`}</span>
                    <span className="shrink-0 text-stone-500">{diaCorto(a.fecha)} {hora(a.fecha)}</span></div>
                  <div className="text-stone-500">{a.usuario}{a.nota ? `: ${a.resultado === "movio" ? a.nota.split(">").map((x) => ETAPAS[x] || x).join(" → ") : a.nota}` : ""}</div></li>)}</ul>)}
            </div>
          </>)}
      </div>
    </Tarjeta>
  );
}

function WhatsApp({ f, det, plantillas, ocupado, conCita, nota, setNota, registrar }: { f: Fila; det: Det | null; plantillas: Plantilla[]; ocupado: boolean; conCita: boolean; nota: string; setNota: (s: string) => void;
  registrar: (c: string, r: string, e?: Record<string, unknown>) => Promise<boolean> }) {
  const activas = plantillas.filter((p) => p.activa && (conCita || !["confirmacion", "recordatorio"].includes(p.clave)));
  const [clave, setClave] = useState(() => { const s = plantillaSugerida(f); return activas.some((p) => p.clave === s) ? s : ""; });
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [falta, setFalta] = useState("");
  useEffect(() => { (async () => {
    setFalta(""); setAbierto(false);
    const p = plantillas.find((x) => x.clave === clave);
    if (!p) return setTexto(`Hola ${f.nombre.split(" ")[0]}, te escribimos de Spa To Go. `);
    let ins = "";
    if (p.texto.includes("{instrucciones}") && det?.compras[0]) {
      const { data } = await supabase.from("productos").select("nombre,modo_uso").in("id", det.compras[0].items.map((i) => i.id));
      ins = (data || []).filter((x) => x.modo_uso?.trim()).map((x) => `*${x.nombre.replace(/^[A-Z]{1,4}\s?-\s?/, "")}*\n${x.modo_uso!.trim()}`).join("\n\n");
      if (!ins) setFalta("Estos productos no tienen “Modo de uso” capturado en Administración. Escríbelo en el mensaje antes de mandarlo.");
    }
    setTexto(llenar(p.texto, f, ins || "[indicaciones de uso]"));
  })(); }, [clave, det, f, plantillas]);
  const incompleto = /\[[^\]]+\]|\{\w+\}/.test(texto);
  if (!f.telefono) return <Aviso tipo="error">Este cliente no tiene un teléfono válido.</Aviso>;
  return (
    <div className="space-y-3 rounded-xl border border-linea p-3">
      <Campo label="Mensaje"><select className={inputCls} value={clave} onChange={(e) => setClave(e.target.value)}>
        <option value="">Escribir uno propio</option>{activas.map((p) => <option key={p.clave} value={p.clave}>{p.nombre}</option>)}</select></Campo>
      <textarea aria-label="Texto del mensaje" className={inputCls} rows={7} value={texto} onChange={(e) => setTexto(e.target.value)} />
      {falta && <p className="text-sm text-[#7a2e22]">{falta}</p>}
      {!falta && incompleto && <p className="text-sm text-[#7a2e22]">Completa lo que está entre corchetes antes de mandarlo.</p>}
      <a aria-disabled={incompleto || !texto.trim()} target="_blank" rel="noreferrer" href={incompleto || !texto.trim() ? undefined : `https://wa.me/52${f.telefono}?text=${encodeURIComponent(texto)}`} onClick={(e) => { if (incompleto || !texto.trim()) e.preventDefault(); else setAbierto(true); }}
        className={`block rounded-xl bg-carbon px-5 py-2.5 text-center font-medium text-oro-claro ${incompleto || !texto.trim() ? "opacity-35" : ""}`}>1. Abrir WhatsApp</a>
      <Btn className="w-full" tipo={abierto ? "primario" : "secundario"} disabled={ocupado || !abierto} onClick={() => registrar("whatsapp", "enviado", { plantilla: clave || "propio" })}>2. Ya lo mandé</Btn>
      <details className="text-sm"><summary className="cursor-pointer py-1 text-oro-oscuro">El cliente respondió</summary>
        <div className="mt-2 space-y-2"><input className={inputCls} placeholder="Nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            {conCita && <><Btn tipo="secundario" disabled={ocupado} onClick={() => registrar("whatsapp", "confirmo")}>Confirmó la cita</Btn><Btn tipo="secundario" disabled={ocupado} onClick={() => registrar("whatsapp", "cancelo")}>Canceló la cita</Btn></>}
            <Btn tipo="secundario" disabled={ocupado} onClick={() => registrar("whatsapp", "contesto")}>Respondió, sin cita</Btn>
            <Btn tipo="secundario" disabled={ocupado} onClick={() => registrar("whatsapp", "no_interesa")}>No por ahora</Btn>
          </div></div></details>
    </div>
  );
}

function Agendar({ f, sucursales, onOk, onError }: { f: Fila; sucursales: Sucursal[]; onOk: (m: string) => void; onError: (m: string) => void }) {
  const [ubic, setUbic] = useState(() => sucursales.find((s) => s.nombre === (f.cita_sucursal || f.sucursal))?.id ?? 0);
  const [dia, setDia] = useState(masDias(hoyMX(), 1)); const [hr, setHr] = useState("12:00"); const [dur, setDur] = useState(60);
  const [canal, setCanal] = useState("llamada"); const [nota, setNota] = useState(""); const [ocupado, setOcupado] = useState(false);
  const [asesor, setAsesor] = useState(""); const [asesores, setAsesores] = useState<Persona[]>([]);
  const [ocupadas, setOcupadas] = useState<{ inicio: string; cliente_nombre: string }[]>([]);
  const [huecos, setHuecos] = useState<{ dia: string; libres: string[]; sin_facialista?: string[] }[]>([]); const [manual, setManual] = useState(false); const [vip, setVip] = useState(false);
  useEffect(() => { if (!ubic) return setHuecos([]);
    supabase.rpc("crm_huecos", { p_ubic: ubic, p_desde: hoyMX(), p_dias: 7, p_dur: dur }).then(({ data }) => {
      const h = (data as { dia: string; libres: string[]; sin_facialista?: string[] }[]) || []; setHuecos(h);
      const primero = h.find((x) => x.libres.length); if (primero && !h.some((x) => x.dia === dia && x.libres.includes(hr))) { setDia(primero.dia); setHr(primero.libres[0]); }
    }); }, [ubic, dur]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { supabase.from("usuarios").select("id,nombre").eq("activo", true).order("nombre").then(({ data }) => setAsesores((data as Persona[]) || [])); }, []);
  useEffect(() => { if (!ubic || !dia) return setOcupadas([]);
    supabase.from("citas").select("inicio,cliente_nombre").eq("ubicacion_id", ubic).neq("estatus", "cancelada").gte("inicio", new Date(`${dia}T00:00:00-06:00`).toISOString()).lte("inicio", new Date(`${dia}T23:59:59-06:00`).toISOString()).order("inicio")
      .then(({ data }) => setOcupadas(data || [])); }, [ubic, dia]);
  const quien = asesores.find((a) => a.nombre.toLowerCase() === asesor.trim().toLowerCase());
  const guardar = async () => {
    onError("");
    if (!ubic) return onError("Elige la sucursal");
    if (asesor.trim() && !quien) return onError("Elige al asesor de la lista o deja el campo vacío");
    setOcupado(true);
    const { data, error } = await supabase.rpc("crm_agendar", { p: { op: f.id, canal, ubicacion_id: ubic, fecha: dia, hora: hr, duracion: dur, facialista: quien?.id || "", nota, vip } });
    setOcupado(false);
    if (error) return onError(errorTexto(error));
    const id = (data as { cita_id: number }).cita_id; if (id) avisar("cita_nueva", id);
    onOk(`${f.nombre}: facial agendado para el ${fechaCorta(dia)} a las ${hr}`);
  };
  const s = sucursales.find((x) => x.id === ubic);
  return (
    <div className="space-y-3 rounded-xl border border-linea p-3">
      <Campo label="Sucursal"><select className={inputCls} value={ubic} onChange={(e) => setUbic(Number(e.target.value))}><option value={0}>Elige…</option>{sucursales.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></Campo>
      {ubic > 0 && huecos.length > 0 && !manual && <div className="space-y-2">
        <div className="flex gap-1.5 overflow-x-auto pb-1">{huecos.map((h) => (
          <button key={h.dia} type="button" onClick={() => { setDia(h.dia); if (h.libres[0]) setHr(h.libres[0]); }} disabled={!h.libres.length}
            className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-xs ${dia === h.dia ? "border-carbon bg-carbon text-oro-claro" : "border-linea bg-white disabled:opacity-40"}`}>
            {fechaCorta(h.dia)}<div className="text-[10px] opacity-75">{h.libres.length ? `${h.libres.length} libres` : "lleno"}</div></button>))}</div>
        <div className="flex flex-wrap gap-1.5">{(huecos.find((h) => h.dia === dia)?.libres || []).map((t) => {
          const isla = huecos.find((h) => h.dia === dia)?.sin_facialista?.includes(t);
          return <button key={t} type="button" onClick={() => setHr(t)} title={isla ? "Solo queda cabina sin facialista o la VIP" : undefined}
            className={`rounded-lg border px-2.5 py-1.5 text-sm tabular-nums ${hr === t ? "border-carbon bg-carbon text-oro-claro" : isla ? "border-[#d2a85a] bg-[#fbefd6] hover:border-oro" : "border-linea bg-white hover:border-oro"}`}>{t}</button>; })}</div>
        {(huecos.find((h) => h.dia === dia)?.sin_facialista?.length ?? 0) > 0 && <p className="text-xs text-stone-500">En amarillo: a esa hora no hay facialista libre; la atiende un asesor de isla o va a la VIP. Mejor ofrece primero los blancos.</p>}
        <button type="button" className="text-xs text-stone-500 underline" onClick={() => setManual(true)}>Otra fecha u hora</button>
      </div>}
      <div className="grid grid-cols-2 gap-2">
        {(manual || !huecos.length) && <><Campo label="Día"><input type="date" min={hoyMX()} className={inputCls} value={dia} onChange={(e) => setDia(e.target.value)} /></Campo>
        <Campo label="Hora"><input type="time" step={900} className={inputCls} value={hr} onChange={(e) => setHr(e.target.value)} /></Campo></>}
        <Campo label="Duración"><select className={inputCls} value={dur} onChange={(e) => setDur(Number(e.target.value))}>{[30, 45, 60, 90, 120].map((d) => <option key={d} value={d}>{d} min</option>)}</select></Campo>
        <Campo label="Se agendó por"><select className={inputCls} value={canal} onChange={(e) => setCanal(e.target.value)}><option value="llamada">Llamada</option><option value="whatsapp">WhatsApp</option></select></Campo>
      </div>
      {s && (manual || !huecos.length) && <p className="text-sm text-stone-600">{ocupadas.length === 0 ? "Sin citas ese día." : `Ocupado: ${ocupadas.map((o) => hora(o.inicio)).join(", ")}.`} {s.cabinas > 1 ? `Caben ${s.cabinas} a la vez.` : "Cabe una a la vez."}</p>}
      {s && s.cabinas > 2 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={vip} onChange={(e) => setVip(e.target.checked)} /> Facial doble o con intención de venta fuerte (cabina VIP)</label>}
      <Campo label="Asesor (opcional)"><input list="crm-asesores" className={inputCls} placeholder="Escribe el nombre" value={asesor} onChange={(e) => setAsesor(e.target.value)} /></Campo>
      <datalist id="crm-asesores">{asesores.map((a) => <option key={a.id} value={a.nombre} />)}</datalist>
      <input className={inputCls} placeholder="Nota para la sucursal (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
      <Btn className="w-full" disabled={ocupado || !dia || !hr} onClick={guardar}>{ocupado ? "Guardando…" : `Guardar facial · ${fechaCorta(dia)} ${hr}`}</Btn>
    </div>
  );
}
