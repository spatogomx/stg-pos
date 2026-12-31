"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { $, fecha, hoyMX } from "@/lib/fmt";
import { Tarjeta, Aviso, inputBase, Btn } from "@/components/ui";
import DetalleVenta, { VentaRow } from "@/components/DetalleVenta";
import Comparativo from "./Comparativo";
import { Cortes, Asistencia, Bitacora } from "./Control";

type Fila = VentaRow & { telefono: string | null; asesores: string | null; de_masterpos: boolean };
type Resumen = { tickets: number; ventas: number; apartados: number; canceladas: number; total: number; pagado: number; por_cobrar: number };
const POR_PAGINA = 50;

const etiqueta = (f: Fila) =>
  f.estatus === "cancelada" ? ["Cancelada", "bg-stone-200 text-stone-600"]
    : f.tipo === "apartado" ? (f.estatus === "abierta" ? ["Apartado abierto", "bg-amber-100 text-amber-800"] : ["Apartado liquidado", "bg-emerald-50 text-emerald-800"])
      : ["Venta", "bg-crema text-oro-oscuro"];

// La sesión de la caja la usan varias personas: solo administración ve ventas aquí.
// Cada asesor ve las suyas en Mi STG, con su propia contraseña (la base de datos también lo exige).
export default function Ventas() {
  const { usuario } = useSesion();
  if (!usuario) return null;
  if (usuario.rol !== "admin") return (
    <div className="mx-auto max-w-md"><Tarjeta titulo="Tus ventas están en Mi STG">
      <p className="mb-4 text-sm text-stone-600">Para que nadie más las vea, tus ventas ahora se consultan con tu usuario y contraseña. Las ventas de hoy de la sucursal están en Recibos.</p>
      <div className="grid gap-2 text-center font-medium sm:grid-cols-2">
        <Link href="/mi-stg" className="rounded-xl bg-carbon py-3 text-oro-claro">Ir a Mi STG</Link>
        <Link href="/recibos" className="rounded-xl border border-linea py-3 hover:border-oro">Ver Recibos</Link>
      </div></Tarjeta></div>);
  return <VentasAdmin />;
}

function VentasAdmin() {
  const { usuario } = useSesion();
  const hoy = hoyMX();
  const [vista, setVista] = useState<"lista" | "comparativo" | "cortes" | "asistencia" | "bitacora">("lista");
  const [desde, setDesde] = useState(hoy.slice(0, 8) + "01");
  const [hasta, setHasta] = useState(hoy);
  const [ubic, setUbic] = useState("");
  const [asesor, setAsesor] = useState("");
  const [tipo, setTipo] = useState("");
  const [texto, setTexto] = useState("");
  const [buscar, setBuscar] = useState("");
  const [pagina, setPagina] = useState(0);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [res, setRes] = useState<Resumen | null>(null);
  const [sel, setSel] = useState<Fila | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [rev, setRev] = useState(0);
  const [ubicaciones, setUbicaciones] = useState<{ id: number; nombre: string; activa: boolean }[]>([]);
  const [asesores, setAsesores] = useState<{ id: string; nombre: string; activo: boolean }[]>([]);

  useEffect(() => {
    supabase.from("ubicaciones").select("id,nombre,activa").neq("tipo", "bodega").order("nombre").then(({ data }) => setUbicaciones(data || []));
    supabase.from("usuarios").select("id,nombre,activo").order("nombre").then(({ data }) => setAsesores(data || []));
  }, []);

  const filtros = useMemo(() => {
    const [t, e] = tipo === "abierta" ? ["apartado", "abierta"] : tipo === "cancelada" ? [null, "cancelada"] : [tipo || null, null];
    return { p_desde: desde, p_hasta: hasta, p_ubicacion: ubic ? Number(ubic) : null, p_asesor: asesor || null, p_tipo: t, p_estatus: e, p_texto: buscar || null };
  }, [desde, hasta, ubic, asesor, tipo, buscar]);

  useEffect(() => { setPagina(0); }, [filtros]);
  useEffect(() => {
    if (!usuario || vista !== "lista") return;
    setCargando(true);
    supabase.rpc("buscar_ventas", { ...filtros, p_limite: POR_PAGINA, p_offset: pagina * POR_PAGINA }).then(({ data, error }) => {
      setCargando(false);
      if (error) return setError(error.message);
      setError(""); setFilas((data?.filas as Fila[]) || []); setRes(data?.resumen as Resumen);
    });
  }, [filtros, pagina, usuario, vista, rev]);

  async function exportar() {
    const { data, error } = await supabase.rpc("buscar_ventas", { ...filtros, p_limite: 20000, p_offset: 0 });
    if (error) return setError(error.message);
    const rows = (data?.filas as Fila[]) || [];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = ["Código,Fecha,Sucursal,Cliente,Teléfono,Asesores,Tipo,Estatus,Total,Pagado,Comentarios",
      ...rows.map((r) => [r.codigo, fecha(r.fecha), r.ubicaciones?.nombre, r.cliente_nombre, r.telefono, r.asesores, r.tipo, r.estatus, r.total, r.pagado, r.comentarios].map(esc).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `ventas_${desde}_a_${hasta}.csv`; a.click();
  }

  const paginas = res ? Math.max(1, Math.ceil(Number(res.tickets) / POR_PAGINA)) : 1;
  const rango = (d: string, h: string) => { setDesde(d); setHasta(h); };
  const y = Number(hoy.slice(0, 4));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <div><h1 className="font-serif text-4xl">Ventas</h1></div>
        <div className="flex flex-wrap rounded-full border border-linea bg-white p-1 text-sm">
          {([["lista", "Historial de ventas"], ["comparativo", "Comparativos"], ["cortes", "Cortes de caja"], ["asistencia", "Asistencia"], ["bitacora", "Bitácora"]] as const).map(([k, t]) => (
            <button key={k} onClick={() => setVista(k)} className={`rounded-full px-3.5 py-1.5 ${vista === k ? "bg-carbon text-oro-claro" : "text-stone-600"}`}>{t}</button>))}
        </div>
      </div>

      {vista === "comparativo" ? <Comparativo /> : vista === "cortes" ? <Cortes /> : vista === "asistencia" ? <Asistencia /> : vista === "bitacora" ? <Bitacora /> : <>
        <Tarjeta>
          <div className="flex flex-wrap items-end gap-2 text-sm">
            <label className="grid gap-1"><span className="text-xs text-stone-500">Desde</span><input type="date" className={inputBase + " w-40"} value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
            <label className="grid gap-1"><span className="text-xs text-stone-500">Hasta</span><input type="date" className={inputBase + " w-40"} value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
            <label className="grid gap-1"><span className="text-xs text-stone-500">Sucursal</span>
              <select className={inputBase + " w-48"} value={ubic} onChange={(e) => setUbic(e.target.value)}>
                <option value="">Todas</option>
                {ubicaciones.filter((u) => u.activa).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                <optgroup label="Cerradas">{ubicaciones.filter((u) => !u.activa).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</optgroup>
              </select></label>
            <label className="grid gap-1"><span className="text-xs text-stone-500">Asesor</span>
              <select className={inputBase + " w-44"} value={asesor} onChange={(e) => setAsesor(e.target.value)}>
                <option value="">Todos</option>
                {asesores.filter((u) => u.activo).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
                <optgroup label="Ya no están">{asesores.filter((u) => !u.activo).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</optgroup>
              </select></label>
            <label className="grid gap-1"><span className="text-xs text-stone-500">Tipo</span>
              <select className={inputBase + " w-44"} value={tipo} onChange={(e) => setTipo(e.target.value)}>
                <option value="">Todo</option><option value="venta">Ventas</option><option value="apartado">Apartados</option>
                <option value="abierta">Apartados abiertos</option><option value="cancelada">Canceladas</option>
              </select></label>
            <form className="flex flex-1 items-end gap-2" onSubmit={(e) => { e.preventDefault(); setBuscar(texto); }}>
              <label className="grid flex-1 gap-1"><span className="text-xs text-stone-500">Buscar</span>
                <input className={inputBase + " min-w-48"} placeholder="Código, cliente, teléfono, producto o comentario" value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
              <Btn type="submit">Buscar</Btn>
            </form>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <Btn tipo="secundario" onClick={() => rango(hoy, hoy)}>Hoy</Btn>
            <Btn tipo="secundario" onClick={() => rango(hoy.slice(0, 8) + "01", hoy)}>Este mes</Btn>
            <Btn tipo="secundario" onClick={() => rango(`${y}-01-01`, hoy)}>Este año</Btn>
            <Btn tipo="secundario" onClick={() => rango(`${y - 1}-01-01`, `${y - 1}-12-31`)}>{y - 1}</Btn>
            <Btn tipo="secundario" onClick={() => rango("2016-01-01", hoy)}>Todo el historial</Btn>
            <span className="flex-1" />
            <Btn tipo="secundario" onClick={exportar}>Descargar Excel (CSV)</Btn>
          </div>
        </Tarjeta>

        {error && <Aviso tipo="error">{error}</Aviso>}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[["Vendido", $(res?.total), `${res?.tickets ?? "–"} tickets`], ["Cobrado", $(res?.pagado), "lo que entró en esos tickets"],
            ["Ventas", res?.ventas ?? "–", "de contado"], ["Apartados", res?.apartados ?? "–", `${$(res?.por_cobrar)} por cobrar`],
            ["Canceladas", res?.canceladas ?? "–", "no suman al vendido"]].map(([t, v, s]) => (
            <div key={String(t)} className="rounded-2xl border border-linea bg-white px-4 py-3">
              <div className="text-xs uppercase tracking-wider text-stone-500">{t}</div>
              <div className="font-serif text-2xl font-semibold">{v}</div>
              <div className="text-xs text-stone-500">{s}</div>
            </div>))}
        </div>

        <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
          <Tarjeta titulo="Tickets" accion={<span className="text-xs text-stone-500">{cargando ? "Cargando…" : `Página ${pagina + 1} de ${paginas}`}</span>}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Ticket</th><th>Sucursal</th><th>Cliente</th><th>Asesor(es)</th><th className="text-right">Total</th><th className="text-right">Pagado</th></tr></thead>
                <tbody>{filas.map((f) => {
                  const [txt, cls] = etiqueta(f);
                  return (
                    <tr key={f.id} onClick={() => setSel(f)} className={`cursor-pointer border-t border-crema hover:bg-marfil ${sel?.id === f.id ? "bg-crema" : ""}`}>
                      <td className="py-1.5"><div className="font-mono text-xs">{f.codigo}</div>
                        <div className="text-xs text-stone-500">{fecha(f.fecha)} <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] ${cls}`}>{txt}</span></div></td>
                      <td className="text-xs">{f.ubicaciones?.nombre}</td>
                      <td><div>{f.cliente_nombre || <span className="text-stone-400">Sin cliente</span>}</div><div className="text-xs text-stone-500">{f.telefono}</div></td>
                      <td className="text-xs">{f.asesores || <span className="text-stone-400">–</span>}</td>
                      <td className={`text-right font-semibold ${f.estatus === "cancelada" ? "text-stone-400 line-through" : ""}`}>{$(f.total)}</td>
                      <td className="text-right">{$(f.pagado)}</td>
                    </tr>);
                })}
                  {!cargando && filas.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-stone-500">No hay ventas con esos filtros</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center justify-between text-sm">
              <Btn tipo="secundario" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>← Anteriores</Btn>
              <span className="text-stone-500">{res ? `${Number(res.tickets).toLocaleString("es-MX")} tickets` : ""}</span>
              <Btn tipo="secundario" disabled={pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)}>Siguientes →</Btn>
            </div>
          </Tarjeta>
          <div className="xl:sticky xl:top-4 xl:self-start">
            {sel ? <Tarjeta titulo={`Ticket ${sel.codigo}`}><DetalleVenta key={sel.id} venta={sel} editarAsesores onCambio={() => setRev((r) => r + 1)} />
              {sel.de_masterpos && <p className="mt-3 text-xs text-stone-500">Venta importada de MasterPOS.</p>}</Tarjeta>
              : <Tarjeta><p className="py-8 text-center text-sm text-stone-500">Elige un ticket para ver productos, pagos, asesores y comentarios.</p></Tarjeta>}
          </div>
        </div>
      </>}
    </div>
  );
}
