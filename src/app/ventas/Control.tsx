"use client";
/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $, hoyMX } from "@/lib/fmt";
import { Tarjeta, Aviso, inputBase } from "@/components/ui";

export const hoy = () => hoyMX();
export const haceDias = (n: number) => { const d = new Date(hoyMX() + "T12:00:00"); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
const hora = (s: string | null) => (s ? new Date(s).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" }) : "—");
const dia = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });

export function Rango({ desde, hasta, setDesde, setHasta }: { desde: string; hasta: string; setDesde: (s: string) => void; setHasta: (s: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <input type="date" className={inputBase + " w-40"} value={desde} onChange={(e) => setDesde(e.target.value)} /> a
      <input type="date" className={inputBase + " w-40"} value={hasta} onChange={(e) => setHasta(e.target.value)} />
    </div>);
}

type Corte = { id: number; fecha: string; sucursal: string; abierto: string; cerrado: string | null; abrio: string | null; cerro: string | null;
  efectivo_inicial: number; efectivo_contado: number | null; efectivo_sistema: number | null; diferencia: number | null; retiro: number; notas: string | null; tarjeta: number; transferencia: number };

export function Cortes() {
  const [desde, setDesde] = useState(haceDias(7)); const [hasta, setHasta] = useState(hoy());
  const [rows, setRows] = useState<Corte[]>([]); const [error, setError] = useState("");
  useEffect(() => { supabase.rpc("cortes_caja", { p_desde: desde, p_hasta: hasta }).then(({ data, error }) => { if (error) setError(error.message); else { setError(""); setRows((data as Corte[]) || []); } }); }, [desde, hasta]);
  const dif = rows.reduce((s, r) => s + Number(r.diferencia || 0), 0);
  return (
    <Tarjeta titulo="Cortes de caja (arqueo ciego)" accion={<Rango desde={desde} hasta={hasta} setDesde={setDesde} setHasta={setHasta} />}>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <p className="mb-2 text-sm text-stone-500">Quien cierra cuenta el efectivo sin ver cuánto debería haber. Diferencia acumulada del periodo: <b className={dif < -0.9 ? "text-red-700" : ""}>{$(dif)}</b></p>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Día</th><th>Sucursal</th><th>Abrió / cerró</th><th className="text-right">Inicial</th><th className="text-right">Debía haber</th><th className="text-right">Contaron</th><th className="text-right">Diferencia</th><th className="text-right">Retiro</th><th className="text-right">Tarjeta</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className={`border-t border-crema ${r.diferencia !== null && Math.abs(r.diferencia) >= 1 ? "bg-red-50/50" : ""}`}>
            <td className="py-1.5">{dia(r.fecha)}</td><td>{r.sucursal}</td>
            <td className="text-xs">{r.abrio} {hora(r.abierto)}<br />{r.cerrado ? `${r.cerro} ${hora(r.cerrado)}` : <span className="text-amber-700">Abierto</span>}</td>
            <td className="text-right">{$(r.efectivo_inicial)}</td>
            <td className="text-right">{r.efectivo_sistema !== null ? $(r.efectivo_sistema) : "—"}</td>
            <td className="text-right">{r.efectivo_contado !== null ? $(r.efectivo_contado) : "—"}</td>
            <td className={`text-right font-semibold ${r.diferencia !== null && r.diferencia < -0.9 ? "text-red-700" : r.diferencia !== null && r.diferencia > 0.9 ? "text-amber-700" : ""}`}>{r.diferencia !== null ? $(r.diferencia) : "—"}</td>
            <td className="text-right">{$(r.retiro)}</td><td className="text-right">{$(r.tarjeta)}</td>
          </tr>))}
          {rows.length === 0 && <tr><td colSpan={9} className="py-6 text-center text-stone-500">Sin cortes en estas fechas</td></tr>}
        </tbody></table></div>
    </Tarjeta>);
}

type Asis = { nombre: string; dia: string; sucursal: string | null; entrada: string | null; salida: string | null; horas_brutas: number | null; foto_entrada: string | null; foto_salida: string | null; descansos: number };

export function Asistencia() {
  const [desde, setDesde] = useState(haceDias(7)); const [hasta, setHasta] = useState(hoy());
  const [rows, setRows] = useState<Asis[]>([]); const [error, setError] = useState(""); const [foto, setFoto] = useState("");
  useEffect(() => { supabase.rpc("reporte_asistencia", { p_desde: desde, p_hasta: hasta }).then(({ data, error }) => { if (error) setError(error.message); else { setError(""); setRows((data as Asis[]) || []); } }); }, [desde, hasta]);
  const ver = async (ruta: string | null) => { if (!ruta) return; const { data } = await supabase.storage.from("asistencia").createSignedUrl(ruta, 300); if (data) setFoto(data.signedUrl); };
  const totales = Object.values(rows.reduce((m, r) => { (m[r.nombre] ||= { nombre: r.nombre, dias: 0, horas: 0 }).dias++; m[r.nombre].horas += Number(r.horas_brutas || 0); return m; }, {} as Record<string, { nombre: string; dias: number; horas: number }>));
  return (
    <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
      <Tarjeta titulo="Checador" accion={<Rango desde={desde} hasta={hasta} setDesde={setDesde} setHasta={setHasta} />}>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Día</th><th>Persona</th><th>Sucursal</th><th>Entrada</th><th>Salida</th><th className="text-right">Horas</th></tr></thead>
          <tbody>{rows.map((r, k) => (
            <tr key={k} className="border-t border-crema">
              <td className="py-1.5">{dia(r.dia)}</td><td>{r.nombre}</td><td className="text-xs">{r.sucursal}</td>
              <td><button className="underline decoration-dotted" onClick={() => ver(r.foto_entrada)}>{hora(r.entrada)}</button></td>
              <td>{r.salida ? <button className="underline decoration-dotted" onClick={() => ver(r.foto_salida)}>{hora(r.salida)}</button> : <span className="text-amber-700">Sin salida</span>}</td>
              <td className="text-right">{r.horas_brutas ?? "—"}{r.descansos > 0 && <span className="text-xs text-stone-500"> ({r.descansos} desc.)</span>}</td>
            </tr>))}
            {rows.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-stone-500">Nadie ha checado en estas fechas</td></tr>}
          </tbody></table></div>
        <p className="mt-2 text-xs text-stone-500">Toca la hora para ver la foto. Las horas son de la entrada a la salida, con descansos incluidos.</p>
      </Tarjeta>
      <div className="space-y-4">
        {foto && <Tarjeta titulo="Foto"><img src={foto} alt="Foto del checador" className="w-full rounded-xl" /></Tarjeta>}
        <Tarjeta titulo="Resumen por persona">
          <table className="w-full text-sm"><tbody>{totales.sort((a, b) => b.horas - a.horas).map((t) => (
            <tr key={t.nombre} className="border-t border-crema"><td className="py-1.5">{t.nombre}</td><td className="text-right">{t.dias} días</td><td className="text-right">{t.horas.toFixed(1)} h</td></tr>))}</tbody></table>
        </Tarjeta>
      </div>
    </div>);
}

type Bit = { id: number; fecha: string; accion: string; referencia: string | null; detalle: Record<string, unknown> | null; usuario: string | null; sucursal: string | null };
const ACCIONES: Record<string, string> = {
  cancelacion: "Canceló una venta", venta_bajo_minimo: "Vendió abajo del mínimo (autorizado)", autorizacion_aprobada: "Autorizó", autorizacion_rechazada: "Rechazó autorización",
  quito_asesor: "Quitó un asesor de una venta", ajuste_inventario: "Ajustó inventario", precio_producto: "Cambió precio o costo", usuario: "Cambió rol o baja de usuario",
  cierre_con_diferencia: "Cerró caja con diferencia", apertura_dia: "Abrió el día", cierre_dia: "Cerró el día",
  recepcion_mercancia: "Recibió mercancía", traspaso_con_diferencias: "Recibió traspaso con diferencias",
};

export function Bitacora() {
  const { ubicaciones } = useSesion();
  const [desde, setDesde] = useState(haceDias(7)); const [hasta, setHasta] = useState(hoy()); const [accion, setAccion] = useState("");
  const [ubic, setUbic] = useState(""); const [quien, setQuien] = useState(""); const [gente, setGente] = useState<{ id: string; nombre: string }[]>([]);
  const [rows, setRows] = useState<Bit[]>([]); const [error, setError] = useState("");
  useEffect(() => { supabase.from("usuarios").select("id,nombre").eq("activo", true).order("nombre").then(({ data }) => setGente((data as { id: string; nombre: string }[]) || [])); }, []);
  useEffect(() => { supabase.rpc("ver_bitacora", { p_desde: desde, p_hasta: hasta, p_accion: accion || null, p_ubic: ubic ? Number(ubic) : null, p_usuario: quien || null })
    .then(({ data, error }) => { if (error) setError(error.message); else { setError(""); setRows((data as Bit[]) || []); } }); }, [desde, hasta, accion, ubic, quien]);
  const resumen = (b: Bit) => {
    const d = (b.detalle || {}) as Record<string, unknown>;
    switch (b.accion) {
      case "cancelacion": return `${$(d.total as number)} · ${d.motivo}`;
      case "venta_bajo_minimo": return `Total ${$(d.total as number)} vs mínimo ${$(d.minimo as number)}`;
      case "cierre_con_diferencia": return `Contado ${$(d.contado as number)} · sistema ${$(d.sistema as number)} · diferencia ${$(d.diferencia as number)}`;
      case "apertura_dia": return `Fondo inicial ${$(d.efectivo as number)}`;
      case "cierre_dia": return `Contado ${$(d.contado as number)} · sobre ${$(d.retiro as number)}`;
      case "recepcion_mercancia": return `${d.piezas} pzas desde ${d.origen}${Number(d.diferencias) > 0 ? ` · ${d.diferencias} con diferencia` : ""}`;
      case "quito_asesor": return `${d.asesor} (${d.porcentaje}%)`;
      case "ajuste_inventario": return `${d.tipo}: ${Number(d.cambio) > 0 ? "+" : ""}${d.cambio} pzas${d.comentario ? ` · ${d.comentario}` : ""}`;
      case "precio_producto": { const f = (k: string) => (d[k] as number[]); return `${d.producto} · mínimo ${f("minimo")?.join(" → ")} · lista ${f("lista")?.join(" → ")} · costo ${f("costo")?.join(" → ")}`; }
      default: return JSON.stringify(d).slice(0, 140);
    }
  };
  return (
    <Tarjeta titulo="Bitácora" accion={<div className="flex flex-wrap gap-2"><Rango desde={desde} hasta={hasta} setDesde={setDesde} setHasta={setHasta} />
      <select className={inputBase + " w-48 text-sm"} value={ubic} onChange={(e) => setUbic(e.target.value)}><option value="">Todas las sucursales</option>{ubicaciones.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
      <select className={inputBase + " w-56 text-sm"} value={accion} onChange={(e) => setAccion(e.target.value)}><option value="">Todo tipo de movimiento</option>{Object.entries(ACCIONES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      <select className={inputBase + " w-44 text-sm"} value={quien} onChange={(e) => setQuien(e.target.value)}><option value="">Todas las personas</option>{gente.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}</select></div>}>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <div className="divide-y text-sm">{rows.map((b) => (
        <div key={b.id} className="py-2">
          <div className="flex flex-wrap justify-between gap-2 text-xs text-stone-500"><span>{new Date(b.fecha).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })} · {b.sucursal || "Corporativo"}</span><span>{b.usuario || "Sistema"}</span></div>
          <div><b>{ACCIONES[b.accion] || b.accion}</b>{b.referencia && <span className="font-mono text-xs"> · {b.referencia}</span>}</div>
          <div className="text-xs text-stone-600">{resumen(b)}</div>
        </div>))}
        {rows.length === 0 && <p className="py-6 text-center text-stone-500">Sin movimientos registrados</p>}
      </div>
    </Tarjeta>);
}

type Ap = { id: number; fecha: string; sucursal: string; abierto: string; cerrado: string | null; abrio: string | null; cerro: string | null;
  efectivo_inicial: number; efectivo_contado: number | null; diferencia: number | null; retiro: number; cobrado: number };

// Administración: quién abrió y quién cerró cada punto de venta, con su Reporte X
export function AperturasCierres() {
  const { ubicaciones } = useSesion();
  const [desde, setDesde] = useState(haceDias(7)); const [hasta, setHasta] = useState(hoy()); const [ubic, setUbic] = useState("");
  const [rows, setRows] = useState<Ap[]>([]); const [error, setError] = useState("");
  useEffect(() => { supabase.rpc("aperturas_cierres", { p_desde: desde, p_hasta: hasta, p_ubic: ubic ? Number(ubic) : null })
    .then(({ data, error }) => { if (error) setError(error.message); else { setError(""); setRows((data as Ap[]) || []); } }); }, [desde, hasta, ubic]);
  return (
    <Tarjeta titulo="Aperturas y cierres" accion={<div className="flex flex-wrap gap-2"><Rango desde={desde} hasta={hasta} setDesde={setDesde} setHasta={setHasta} />
      <select className={inputBase + " w-48 text-sm"} value={ubic} onChange={(e) => setUbic(e.target.value)}><option value="">Todas las sucursales</option>{ubicaciones.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></div>}>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Día</th><th>Sucursal</th><th>Abrió</th><th>Cerró</th><th className="text-right">Fondo</th><th className="text-right">Cobrado</th><th className="text-right">Contado</th><th className="text-right">Diferencia</th><th className="text-right">Sobre</th><th></th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className="border-t border-crema">
            <td className="py-1.5">{dia(r.fecha)}</td><td>{r.sucursal}</td>
            <td>{r.abrio || "—"} <span className="text-xs text-stone-500">{hora(r.abierto)}</span></td>
            <td>{r.cerrado ? <>{r.cerro || "—"} <span className="text-xs text-stone-500">{hora(r.cerrado)}</span></> : <span className="text-amber-700">Sigue abierto</span>}</td>
            <td className="text-right">{$(r.efectivo_inicial)}</td><td className="text-right">{$(r.cobrado)}</td>
            <td className="text-right">{r.efectivo_contado === null ? "—" : $(r.efectivo_contado)}</td>
            <td className={`text-right ${r.diferencia !== null && Math.abs(r.diferencia) >= 1 ? "font-semibold text-[#7a2e22]" : ""}`}>{r.diferencia === null ? "—" : $(r.diferencia)}</td>
            <td className="text-right">{$(r.retiro)}</td>
            <td className="text-right"><Link href={`/reporte-dia/${r.id}`} className="text-xs text-oro-oscuro underline">Reporte X</Link></td>
          </tr>))}
          {rows.length === 0 && <tr><td colSpan={10} className="py-6 text-center text-stone-500">Sin aperturas en estas fechas</td></tr>}
        </tbody></table></div>
    </Tarjeta>);
}
