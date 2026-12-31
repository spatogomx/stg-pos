"use client";
import { Rescate, Recompra } from "./VenderMas";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { errorTexto, hoyMX } from "@/lib/fmt";
import { Aviso, Btn, Tarjeta, inputBase } from "@/components/ui";
import BuscarCliente from "@/components/BuscarCliente";
import Ficha from "./Ficha";
import Tablero from "./Tablero";
import { CargaDiaria, Carteras, Guiones, Mensajes, Numeros, Quejas, ReporteDiario, Resultados } from "./Paneles";
import Cola from "./Cola";
import { EMBUDOS, ETAPAS, Fila, Guion, Persona, Plantilla, Sucursal, diaCorto, fechaCorta, hora, toca } from "./comun";

type Filtros = { q: string; embudo: string; etapa: string; ubic: string; asignado: string; vence: boolean; vista: "tablero" | "lista" };
const VACIO: Filtros = { q: "", embudo: "", etapa: "", ubic: "", asignado: "", vence: true, vista: "tablero" };
const PAG = 50;

export default function CRM() {
  const { usuario } = useSesion();
  const [tab, setTab] = useState("llamar");
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t) setTab(t); }, []);
  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [guiones, setGuiones] = useState<Guion[]>([]);
  const cargarGuiones = useCallback(async () => { const { data } = await supabase.from("crm_guiones").select("*").order("orden"); setGuiones((data as Guion[]) || []); }, []);
  const [equipo, setEquipo] = useState<Persona[]>([]);
  const [sucursales, setSucursales] = useState<Sucursal[]>([]);
  const cargarPlantillas = useCallback(async () => {
    const { data } = await supabase.from("crm_plantillas").select("*").order("orden"); setPlantillas((data as Plantilla[]) || []);
  }, []);
  const puede = usuario?.rol === "admin" || !!usuario?.crm_rol;
  const { funciones } = useSesion();
  const jefe = usuario?.rol === "admin" || usuario?.crm_rol === "jefe";
  useEffect(() => { if (!puede) return; (async () => {
    cargarPlantillas(); cargarGuiones();
    const { data: e } = await supabase.rpc("crm_equipo"); setEquipo((e as Persona[]) || []);
    const { data: s } = await supabase.from("ubicaciones").select("id,nombre,cabinas").eq("activa", true).neq("tipo", "bodega").order("nombre"); setSucursales((s as Sucursal[]) || []);
  })(); }, [puede, cargarPlantillas, cargarGuiones]);

  if (!puede) return <Aviso tipo="info">El CRM lo usan call center y administración. Un administrador da el acceso en Administración → Configuración → Usuarios. Tus demos se registran en la pestaña <b>Piso</b>.</Aviso>;
  const tabs = [["llamar", "Llamar"], ...(funciones.rescate ? [["rescate", "Rescate de demos"]] : []), ...(funciones.recompra ? [["recompra", "Recompra"]] : []), ["embudo", "Embudo de clientes"], ...(jefe ? [["resultados", "Resultados"], ["reporte", "Reporte diario"], ["carteras", "Carteras"], ["quejas", "Quejas"]] : []), ["numeros", jefe ? "Actividad" : "Mis números"], ...(jefe ? [["mensajes", "Mensajes y guiones"]] : [])];
  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">CRM</h1>
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-linea">{tabs.map(([k, t]) => (
        <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm ${tab === k ? "border-oro font-semibold" : "border-transparent text-stone-500 hover:text-carbon"}`}>{t}</button>))}</div>
      {tab === "llamar" && <Cola activo plantillas={plantillas} guiones={guiones} sucursales={sucursales} equipo={equipo} jefe={jefe} />}
      {/* El embudo no se desmonta: al volver conserva filtros, página y cliente */}
      <div className={tab === "embudo" ? "" : "hidden"}><Seguimiento activo={tab === "embudo"} plantillas={plantillas} equipo={equipo} sucursales={sucursales} jefe={jefe} yo={usuario!.id} /></div>
      {tab === "carteras" && <div className="space-y-4"><CargaDiaria /><Carteras sucursales={sucursales} equipo={equipo} /></div>}
      {tab === "rescate" && funciones.rescate && <Rescate />}
      {tab === "recompra" && funciones.recompra && <Recompra />}
      {tab === "quejas" && <Quejas />}
      {tab === "numeros" && <Numeros jefe={jefe} />}
      {tab === "resultados" && <Resultados />}
      {tab === "reporte" && <ReporteDiario />}
      {tab === "mensajes" && <div className="space-y-4"><Guiones guiones={guiones} onCambio={cargarGuiones} /><Mensajes plantillas={plantillas} onCambio={cargarPlantillas} /></div>}
    </div>
  );
}

function Seguimiento({ activo, plantillas, equipo, sucursales, jefe, yo }: { activo: boolean; plantillas: Plantilla[]; equipo: Persona[]; sucursales: Sucursal[]; jefe: boolean; yo: string }) {
  const [fl, setFl] = useState<Filtros | null>(null);
  const [pag, setPag] = useState(0);
  const [filas, setFilas] = useState<Fila[]>([]); const [total, setTotal] = useState(0); const [etapas, setEtapas] = useState<Record<string, number>>({});
  const [sel, setSel] = useState<Fila | null>(null);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [cargando, setCargando] = useState(true); const [nuevo, setNuevo] = useState(false); const [modo, setModo] = useState<"" | "agendar">(""); const [vuelta, setVuelta] = useState(0);
  const turno = useRef(0); const panel = useRef<HTMLDivElement>(null);

  useEffect(() => { try { const g = localStorage.getItem("stg_crm_filtros"); setFl(g ? { ...VACIO, ...JSON.parse(g), q: "" } : VACIO); } catch { setFl(VACIO); } }, []);
  const cambiar = (c: Partial<Filtros>) => setFl((p) => { const n = { ...(p || VACIO), ...c }; try { localStorage.setItem("stg_crm_filtros", JSON.stringify(n)); } catch {} setPag(0); return n; });

  const cargar = useCallback(async () => {
    if (!fl || (fl.vista === "tablero" && !fl.q.trim())) return;
    const t = ++turno.current; setCargando(true);
    // Al buscar por nombre o teléfono se busca en todo, sin importar los filtros
    const p = fl.q.trim() ? { q: fl.q } : { ...fl, asignado: fl.asignado === "yo" ? yo : fl.asignado };
    const { data, error } = await supabase.rpc("crm_lista", { p: { ...p, limite: PAG, offset: pag * PAG } });
    if (t !== turno.current) return;
    setCargando(false);
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    const r = data as { total: number; etapas: Record<string, number>; filas: Fila[] };
    setFilas(r.filas); setTotal(r.total); setEtapas(r.etapas);
    setSel((s) => (s ? r.filas.find((x) => x.id === s.id) || s : s));
  }, [fl, pag, yo]);
  useEffect(() => { if (!activo) return; const h = setTimeout(cargar, 250); return () => clearTimeout(h); }, [cargar, activo]);

  const abrir = (f: Fila, m: "" | "agendar" = "") => { setSel(f); setModo(m); setMsg(null); if (window.innerWidth < 1024) setTimeout(() => panel.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); };
  const despues = async (m: string, cerrado: boolean) => {
    setMsg({ t: "ok", m }); if (cerrado) setSel(null);
    if (sel && !cerrado) {     // trae la ficha al día aunque ya no esté en la lista filtrada
      const { data } = await supabase.rpc("crm_lista", { p: { q: sel.telefono || sel.nombre, limite: 50 } });
      const x = (data as { filas: Fila[] } | null)?.filas.find((y) => y.id === sel.id); if (x) setSel(x);
    }
    cargar(); setVuelta((v) => v + 1);
  };
  const tablero = fl?.vista === "tablero" && !fl.q.trim();
  const hoy = hoyMX();
  if (!fl) return null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <input className={inputBase + " min-w-0 flex-1 basis-60"} placeholder="Busca por nombre o teléfono" value={fl.q} onChange={(e) => cambiar({ q: e.target.value })} />
        <select aria-label="Cartera" className={inputBase} value={fl.embudo} onChange={(e) => cambiar({ embudo: e.target.value })}><option value="">Todas las carteras</option>{Object.entries(EMBUDOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <select aria-label="Sucursal" className={inputBase} value={fl.ubic} onChange={(e) => cambiar({ ubic: e.target.value })}><option value="">Todas las sucursales</option>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
        <select aria-label="Quién atiende" className={inputBase} value={fl.asignado} onChange={(e) => cambiar({ asignado: e.target.value })}><option value="">De todo el equipo</option><option value="yo">Los míos</option><option value="nadie">Sin asignar</option>{equipo.filter((p) => p.id !== yo).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
        <Btn tipo="secundario" onClick={() => setNuevo(!nuevo)}>Abrir cliente</Btn>
      </div>
      {nuevo && <Tarjeta titulo="Abrir seguimiento a un cliente"><BuscarCliente valor={null} onElegir={async (c) => { if (!c) return;
        const { error } = await supabase.rpc("crm_abrir", { p_cliente: c.id }); if (error) return setMsg({ t: "error", m: errorTexto(error) });
        setNuevo(false);
        const { data } = await supabase.rpc("crm_lista", { p: { q: c.nombre, limite: 50 } });
        const x = (data as { filas: Fila[] } | null)?.filas.find((y) => y.cliente_id === c.id); if (x) abrir(x); cargar(); setVuelta((v) => v + 1);
      }} /></Tarjeta>}
      <div className="flex gap-2 overflow-x-auto pb-1">
        <Chip on={fl.vista === "tablero"} onClick={() => cambiar({ vista: "tablero" })} t="Tablero" /><Chip on={fl.vista === "lista"} onClick={() => cambiar({ vista: "lista" })} t="Lista" />
        <span className="mx-1 w-px shrink-0 bg-linea" />
        <Chip on={fl.vence} onClick={() => cambiar({ vence: !fl.vence })} t={fl.vence ? "Pendientes de hoy" : "Todos los abiertos"} />
        {!tablero && <span className="mx-1 w-px shrink-0 bg-linea" />}
        {!tablero && Object.entries(ETAPAS).map(([k, t]) => <Chip key={k} on={fl.etapa === k} onClick={() => cambiar({ etapa: fl.etapa === k ? "" : k })} t={fl.etapa && fl.etapa !== k ? t : `${t} ${etapas[k] || 0}`} />)}
      </div>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      {tablero && <Tablero activo={activo} filtros={{ embudo: fl.embudo, ubic: fl.ubic, asignado: fl.asignado === "yo" ? yo : fl.asignado, vence: fl.vence }} vuelta={vuelta} sel={sel?.id ?? null} onAbrir={abrir} onMsg={(t, m) => setMsg({ t, m })} />}
      {tablero && sel && (
        <div className="fixed inset-0 z-40 bg-carbon/40" onClick={(e) => { if (e.target === e.currentTarget) setSel(null); }}>
          <div role="dialog" aria-label={sel.nombre} className="ml-auto h-full w-full max-w-md overflow-y-auto bg-marfil p-3">
            <Ficha f={sel} modoInicial={modo} plantillas={plantillas} sucursales={sucursales.filter((s) => s.cabinas > 0)} equipo={equipo} jefe={jefe} onCambio={despues} onCerrar={() => setSel(null)} />
          </div></div>)}
      {!tablero && <div className="grid items-start gap-4 lg:grid-cols-[1fr_420px]">
        <div ref={panel} className={`scroll-mt-4 lg:order-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto ${sel ? "" : "hidden lg:block"}`}>
          {sel ? <Ficha f={sel} modoInicial={modo} plantillas={plantillas} sucursales={sucursales.filter((s) => s.cabinas > 0)} equipo={equipo} jefe={jefe} onCambio={despues} onCerrar={() => setSel(null)} />
            : <div className="rounded-2xl border border-dashed border-linea p-10 text-center text-stone-500">Elige un cliente para ver su compra y registrar la llamada</div>}
        </div>
        <Tarjeta titulo={fl.q.trim() ? "Resultados" : fl.vence ? "Pendientes de hoy" : "Seguimientos abiertos"} accion={<span className="text-sm text-stone-500">{cargando ? "Cargando…" : `${total.toLocaleString("es-MX")} clientes`}</span>}>
          <ul className="divide-y divide-crema">{filas.map((f) => {
            const atraso = f.siguiente && f.siguiente < hoy;
            return (
              <li key={f.id}><button onClick={() => abrir(f)} aria-current={sel?.id === f.id} className={`grid w-full grid-cols-[1fr_auto] gap-x-3 rounded-lg px-3 py-3 text-left text-sm hover:bg-crema/50 ${sel?.id === f.id ? "bg-crema" : ""}`}>
                <span className="font-medium">{f.nombre}</span>
                <span className={`text-right ${atraso ? "font-medium text-[#7a2e22]" : "text-stone-500"}`}>{f.siguiente ? (f.siguiente === hoy ? (f.siguiente_hora ? f.siguiente_hora.slice(0, 5) : "Hoy") : atraso ? `Desde ${fechaCorta(f.siguiente)}` : fechaCorta(f.siguiente)) : ""}</span>
                <span>{toca(f)}{f.etapa === "cita" && f.cita_inicio ? ` · ${diaCorto(f.cita_inicio)} ${hora(f.cita_inicio)}` : ""}</span>
                <span className="text-right text-stone-500">{f.asignado || "Sin asignar"}</span>
                <span className="col-span-2 text-stone-500">{[f.cita_sucursal && f.etapa === "cita" ? f.cita_sucursal : f.sucursal, f.ul_fecha && `compró ${diaCorto(f.ul_fecha)}`, f.ul_tipo === "apartado" && f.ul_estatus === "abierta" && "apartado con saldo", f.telefono].filter(Boolean).join(" · ")}</span>
              </button></li>);
          })}</ul>
          {!cargando && filas.length === 0 && <p className="py-8 text-center text-sm text-stone-500">{fl.q.trim() ? "No hay seguimiento abierto con ese nombre o teléfono. Usa “Abrir cliente” para buscarlo en toda la base." : jefe ? "No hay pendientes con estos filtros. Carga clientes desde la pestaña Carteras." : "No hay pendientes con estos filtros."}</p>}
          {total > PAG && <div className="mt-3 flex items-center justify-between text-sm"><Btn tipo="secundario" disabled={pag === 0} onClick={() => setPag(pag - 1)}>Anteriores</Btn><span className="text-stone-500">Página {pag + 1} de {Math.ceil(total / PAG)}</span><Btn tipo="secundario" disabled={(pag + 1) * PAG >= total} onClick={() => setPag(pag + 1)}>Siguientes</Btn></div>}
        </Tarjeta>
      </div>}
    </div>
  );
}
const Chip = ({ on, onClick, t }: { on: boolean; onClick: () => void; t: string }) => (
  <button aria-pressed={on} onClick={onClick} className={`whitespace-nowrap rounded-full border px-3.5 py-2 text-sm ${on ? "border-carbon bg-carbon text-oro-claro" : "border-linea bg-white hover:border-oro"}`}>{t}</button>);

