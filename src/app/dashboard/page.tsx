"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { $, hoyMX, METODOS } from "@/lib/fmt";
import { Tarjeta, Aviso, inputBase, Btn } from "@/components/ui";
import { Pastel } from "@/components/Graficas";
import Historico from "./Historico";
import Atajos from "@/components/Atajos";

type D = {
  por_sucursal: { nombre: string; zona: string; total: number; subtotal: number; tickets: number }[];
  periodo: { total: number; subtotal: number }; mes: { total: number; subtotal: number }; anio: { total: number; subtotal: number };
  pagos: Record<string, number>; conteo: { ventas: number; apartados: number; monto_ventas: number; monto_apartados: number };
  productos: { nombre: string; proveedor: string; piezas: number; importe: number }[];
  mermas: { nombre: string; tipo: string; piezas: number; costo: number }[];
  costo_vendido: { costo: number; venta: number };
  asesores: { nombre: string; venta: number; tickets: number; ultima: string }[];
  zonas: string[];
};

type Dia = { abierta: boolean; hora: string };

// Qué sucursales están abiertas en este momento: se vuelve a consultar cada minuto y al regresar a la pantalla.
// Si la consulta falla queda en null (sin puntos), para no marcar en rojo una sucursal que sí está abierta.
function useAbiertas(activo: boolean) {
  const { ubicaciones } = useSesion();
  const [turnos, setTurnos] = useState<{ ubicacion_id: number; abierto: string; cerrado: string | null }[] | null>(null);
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    const ver = async () => {
      if (document.visibilityState !== "visible") return;
      const { data, error } = await supabase.from("turnos").select("ubicacion_id,abierto,cerrado").or(`cerrado.is.null,fecha.eq.${hoyMX()}`).order("abierto");
      if (vivo) setTurnos(error ? null : data);
    };
    ver();
    const t = setInterval(ver, 60_000);
    window.addEventListener("focus", ver); document.addEventListener("visibilitychange", ver);
    return () => { vivo = false; clearInterval(t); window.removeEventListener("focus", ver); document.removeEventListener("visibilitychange", ver); };
  }, [activo]);
  if (!turnos) return null;
  const r: Record<string, Dia> = {};
  for (const u of ubicaciones) {
    const suyos = turnos.filter((t) => t.ubicacion_id === u.id);
    const abierto = suyos.find((t) => !t.cerrado); const ultimo = suyos[suyos.length - 1];
    r[u.nombre] = abierto ? { abierta: true, hora: abierto.abierto } : { abierta: false, hora: ultimo?.cerrado || "" };
  }
  return r;
}

const inicioMes = (d: string) => d.slice(0, 8) + "01";

export default function Dashboard() {
  const { usuario } = useSesion();
  const hoy = hoyMX();
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(hoy);
  const [zona, setZona] = useState("");
  const [d, setD] = useState<D | null>(null);
  const [error, setError] = useState("");
  const [vista, setVista] = useState<"periodo" | "historico">("periodo");

  const abiertas = useAbiertas(usuario?.rol === "admin");

  useEffect(() => {
    if (usuario?.rol !== "admin") return;
    (async () => {
      const { data, error } = await supabase.rpc("dashboard", { p_desde: desde, p_hasta: hasta, p_zona: zona || null });
      if (error) setError(error.message); else { setError(""); setD(data as D); }
    })();
  }, [desde, hasta, zona, usuario]);

  if (usuario?.rol !== "admin") return <Aviso tipo="info">El dashboard solo lo ve administración.</Aviso>;

  const Par = ({ t, v }: { t: string; v?: { total: number; subtotal: number } }) => (
    <div className="rounded-2xl border border-linea bg-white px-4 py-3">
      <div className="text-xs uppercase tracking-wider text-stone-500">{t}</div>
      <div className="font-serif text-3xl font-semibold">{$(v?.total)}</div>
      <div className="text-sm text-stone-500">Subtotal {$(v?.subtotal)}</div>
    </div>
  );
  const maxSuc = Math.max(1, ...(d?.por_sucursal || []).map((s) => Number(s.total)));
  // Costo y margen: solo Tom y Yuval
  const verMargen = !!usuario && ["tom", "yuval"].includes(usuario.usuario.toLowerCase());
  const margen = d && Number(d.costo_vendido.venta) > 0 ? 1 - Number(d.costo_vendido.costo) / Number(d.costo_vendido.venta) : null;
  const horaMX = (s: string) => new Date(s).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit" });
  const hoyEs = (s: string) => new Date(s).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }) === hoy;

  return (
    <div className="space-y-4">
      <Atajos compacto />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-serif text-4xl">Dashboard</h1>
          <div className="flex rounded-full border border-linea bg-white p-1 text-sm">
            {([["periodo", "Periodo"], ["historico", "Histórico y crecimiento"]] as const).map(([k, t]) => (
              <button key={k} onClick={() => setVista(k)} className={`rounded-full px-3.5 py-1.5 ${vista === k ? "bg-carbon text-oro-claro" : "text-stone-600"}`}>{t}</button>))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select className={inputBase + " w-48"} value={zona} onChange={(e) => setZona(e.target.value)}>
            <option value="">Toda la empresa</option>{(d?.zonas || []).map((z) => <option key={z}>{z}</option>)}
          </select>
          {vista === "periodo" && <>
          <input type="date" className={inputBase + " w-40"} value={desde} onChange={(e) => setDesde(e.target.value)} /> a
          <input type="date" className={inputBase + " w-40"} value={hasta} onChange={(e) => setHasta(e.target.value)} />
          <Btn tipo="secundario" onClick={() => { setDesde(hoy); setHasta(hoy); }}>Hoy</Btn>
          <Btn tipo="secundario" onClick={() => { setDesde(inicioMes(hoy)); setHasta(hoy); }}>Este mes</Btn>
          <Btn tipo="secundario" onClick={() => { setDesde(hoy.slice(0, 4) + "-01-01"); setHasta(hoy); }}>Este año</Btn>
          </>}
        </div>
      </div>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {vista === "historico" ? <Historico zona={zona} /> : <>

      <CallCenterAyer />

      <div className="grid gap-3 md:grid-cols-3">
        <Par t={desde === hasta ? "Venta del día" : "Venta del periodo"} v={d?.periodo} />
        <Par t="Venta del mes" v={d?.mes} />
        <Par t="Venta del año" v={d?.anio} />
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-2xl border border-linea bg-white px-4 py-3"><div className="text-xs uppercase tracking-wider text-stone-500">Ventas</div>
          <div className="font-serif text-3xl font-semibold">{d?.conteo.ventas ?? "–"}</div><div className="text-sm text-stone-500">{$(d?.conteo.monto_ventas)}</div></div>
        <div className="rounded-2xl border border-linea bg-white px-4 py-3"><div className="text-xs uppercase tracking-wider text-stone-500">Apartados nuevos</div>
          <div className="font-serif text-3xl font-semibold">{d?.conteo.apartados ?? "–"}</div><div className="text-sm text-stone-500">{$(d?.conteo.monto_apartados)} en valor</div></div>
        <div className="rounded-2xl border border-linea bg-white px-4 py-3 md:col-span-2"><div className="text-xs uppercase tracking-wider text-stone-500">Cobrado por método</div>
          <div className="mt-1 grid grid-cols-2 gap-x-4 text-sm">
            {["efectivo", "tarjeta_credito", "tarjeta_debito", "transferencia", ...(Number(d?.pagos?.migracion) ? ["migracion"] : [])].map((m) => (
              <div key={m} className="flex justify-between"><span>{METODOS[m]}</span><b>{$(d?.pagos?.[m])}</b></div>))}
          </div></div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
        <Tarjeta titulo="Venta por sucursal">
          {abiertas && d && <p className="mb-2 text-sm text-stone-600">Ahora: <b>{d.por_sucursal.filter((s) => abiertas[s.nombre]?.abierta).length} de {d.por_sucursal.length}</b> abiertas
            <span className="ml-3 inline-flex items-center gap-1 text-xs"><span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />Abierta</span>
            <span className="ml-2 inline-flex items-center gap-1 text-xs"><span className="h-2.5 w-2.5 rounded-full bg-red-600" />Cerrada</span></p>}
          <table className="w-full text-sm">
            <thead><tr className="text-left text-stone-500"><th>Sucursal</th><th>Zona</th><th className="text-right">Total</th><th className="text-right">Subtotal</th><th className="text-right">Tickets</th></tr></thead>
            <tbody>{(d?.por_sucursal || []).map((s) => (
              <tr key={s.nombre} className="border-t border-crema">
                <td className="py-1.5"><div className="flex items-center gap-2"><Punto dia={abiertas?.[s.nombre]} hora={horaMX} />{s.nombre}</div><div className="mt-1 h-1.5 rounded-full bg-oro/70" style={{ width: `${(Number(s.total) / maxSuc) * 100}%` }} /></td>
                <td className="text-xs text-stone-500">{s.zona}</td>
                <td className="text-right font-semibold">{$(s.total)}</td><td className="text-right">{$(s.subtotal)}</td><td className="text-right">{s.tickets}</td>
              </tr>))}</tbody>
          </table>
        </Tarjeta>
        <Tarjeta titulo="Ventas por asesor">
          <ul className="divide-y divide-crema text-sm">
            {(d?.asesores || []).map((a) => (
              <li key={a.nombre} className="flex items-center justify-between py-1.5">
                <span className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${hoyEs(a.ultima) ? "bg-emerald-600" : "bg-stone-300"}`} />{a.nombre}</span>
                <span className="text-right"><b>{$(a.venta)}</b> <span className="text-xs text-stone-500">· {a.tickets} · {hoyEs(a.ultima) ? `última ${horaMX(a.ultima)}` : ""}</span></span>
              </li>))}
            {d && d.asesores.length === 0 && <li className="py-4 text-center text-stone-500">Sin ventas en el periodo</li>}
          </ul>
          <p className="mt-2 text-xs text-stone-500">● verde: vendió hoy. La venta del asesor es su parte de lo cobrado.</p>
        </Tarjeta>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Tarjeta titulo="Productos vendidos">
          <table className="w-full text-sm"><tbody>{(d?.productos || []).map((p) => (
            <tr key={p.nombre} className="border-t border-crema"><td className="py-1">{p.nombre}</td><td className="text-right">{p.piezas} pz</td><td className="text-right font-medium">{$(p.importe)}</td></tr>))}
            {d && d.productos.length === 0 && <tr><td className="py-4 text-center text-stone-500">Sin productos vendidos</td></tr>}</tbody></table>
        </Tarjeta>
        <Tarjeta titulo="Testers abiertos">
          <table className="w-full text-sm"><tbody>{(d?.mermas || []).map((m) => (
            <tr key={m.nombre + m.tipo} className="border-t border-crema"><td className="py-1">{m.nombre}</td><td className="text-xs text-stone-500">{m.tipo === "tester" ? "Tester" : "Merma"}</td><td className="text-right">{m.piezas} pz</td><td className="text-right">{$(m.costo)}</td></tr>))}
            {d && d.mermas.length === 0 && <tr><td className="py-4 text-center text-stone-500">Sin testers</td></tr>}</tbody></table>
        </Tarjeta>
        {verMargen && <Tarjeta titulo="Costo de mercancía vendida">
          <div className="space-y-1 text-sm">
            <div className="flex justify-between"><span>Venta de mercancía entregada</span><b>{$(d?.costo_vendido.venta)}</b></div>
            <div className="flex justify-between"><span>Costo</span><b>{$(d?.costo_vendido.costo)}</b></div>
            <div className="flex justify-between border-t border-crema pt-1"><span>Margen bruto</span><b>{margen === null ? "–" : `${(margen * 100).toFixed(1)}%`}</b></div>
          </div>
          <p className="mt-2 text-xs text-stone-500">Cuenta las ventas del periodo y los apartados el día que se liquidan, para que no se pierda el costo.</p>
        </Tarjeta>}
      </div>

      <Tarjeta titulo="¿Cuánto representa cada sucursal?">
        <Pastel datos={(d?.por_sucursal || []).map((s) => ({ nombre: s.nombre, valor: Number(s.total) }))} />
      </Tarjeta>
      </>}
    </div>
  );
}

function Punto({ dia, hora }: { dia?: Dia; hora: (s: string) => string }) {
  if (!dia) return null;
  const t = dia.abierta ? `Abierta desde las ${hora(dia.hora)}` : dia.hora ? `Cerrada, cerró a las ${hora(dia.hora)}` : "Cerrada, hoy no ha abierto";
  return <span role="img" aria-label={t} title={t} className={`h-3 w-3 shrink-0 rounded-full ${dia.abierta ? "bg-emerald-600" : "bg-red-600"}`} />;
}

// Reporte diario del call center (se guarda solo cada noche)
function CallCenterAyer() {
  const ayer = (() => { const x = new Date(hoyMX() + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); })();
  const [r, setR] = useState<{ resumen: Record<string, number>; alertas: string[] } | null>(null);
  useEffect(() => { supabase.rpc("crm_reporte", { p_dia: ayer }).then(({ data }) => setR((data as typeof r) || null)); }, [ayer]);
  if (!r) return null;
  const s = r.resumen; const n = (x: number) => Number(x || 0).toLocaleString("es-MX");
  return (
    <a href="/crm?tab=reporte" className="block rounded-2xl border border-linea bg-white px-4 py-3 hover:border-oro">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-xs uppercase tracking-wider text-stone-500">Call center · ayer</div>
        <span className="text-sm text-oro-oscuro underline">Ver reporte completo</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span><b>{n(s.llamadas)}</b> llamadas</span><span><b>{n(s.agendadas)}</b> citas agendadas</span>
        <span><b>{n(s.asistieron)}</b> de {n(s.citas)} faciales asistieron</span>
        <span><b>{n(Number(s.compraron) + Number(s.sin_cita))}</b> compraron · <b>{$(Number(s.monto) + Number(s.monto_sin_cita))}</b></span>
      </div>
      {r.alertas.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm text-[#7a2e22]">{r.alertas.slice(0, 4).map((x) => <li key={x}>{x}</li>)}</ul>}
    </a>);
}
