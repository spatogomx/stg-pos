"use client";
import { useEffect, useMemo, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $, fecha, hoyMX, masDias, errorTexto } from "@/lib/fmt";
import { Tarjeta, Aviso, Btn, inputCls } from "@/components/ui";
import DetalleVenta, { VentaRow } from "@/components/DetalleVenta";

// Recibos de todas las sucursales, simplificados para dar seguimiento (call center, operaciones, administración)
type Fila = { id: number; codigo: string; fecha: string; sucursal: string; tipo: string; estatus: string; total: number; pagado: number; saldo: number;
  cliente_id: number | null; cliente: string | null; telefono: string | null; productos: string | null; asesores: string | null;
  comentarios: string | null; fecha_limite: string | null; origen: string };

const ESTADO: Record<string, string> = { pagada: "Pagada", liquidada: "Liquidada", abierta: "Abierto", cancelada: "Cancelada" };
const wa = (t: string) => `https://wa.me/52${t.replace(/\D/g, "").slice(-10)}`;

export default function SeguimientoRecibos() {
  const { ubicaciones } = useSesion();
  const [desde, setDesde] = useState(masDias(-7));
  const [hasta, setHasta] = useState(hoyMX());
  const [ubic, setUbic] = useState("");
  const [tipo, setTipo] = useState("");
  const [saldo, setSaldo] = useState(false);
  const [q, setQ] = useState("");
  const [buscar, setBuscar] = useState("");
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState("");
  const [sel, setSel] = useState<Fila | null>(null);

  useEffect(() => {
    let vivo = true;
    setFilas(null); setError("");
    supabase.rpc("recibos_seguimiento", { p_desde: desde, p_hasta: hasta, p_ubic: ubic ? Number(ubic) : null, p_q: buscar || null, p_tipo: tipo || null, p_solo_saldo: saldo })
      .then(({ data, error }) => { if (!vivo) return; if (error) { setError(errorTexto(error)); setFilas([]); } else setFilas((data as Fila[]) || []); });
    return () => { vivo = false; };
  }, [desde, hasta, ubic, tipo, saldo, buscar]);

  const tot = useMemo(() => {
    const f = (filas || []).filter((x) => x.estatus !== "cancelada");
    return { n: f.length, ventas: f.filter((x) => x.tipo === "venta").reduce((s, x) => s + Number(x.total), 0),
      apartados: f.filter((x) => x.tipo === "apartado").length, saldo: f.reduce((s, x) => s + (x.tipo === "apartado" && x.estatus === "abierta" ? Number(x.saldo) : 0), 0),
      sinAsesor: f.filter((x) => !x.asesores).length };
  }, [filas]);

  const descargar = () => {
    const cols = ["Fecha", "Sucursal", "Código", "Tipo", "Estado", "Cliente", "Teléfono", "Productos", "Total", "Pagado", "Saldo", "Asesor(es)", "Fecha límite", "Comentarios", "Origen"];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lineas = (filas || []).map((f) => [fecha(f.fecha), f.sucursal, f.codigo, f.tipo, ESTADO[f.estatus] || f.estatus, f.cliente, f.telefono, f.productos, f.total, f.pagado, f.saldo, f.asesores, f.fecha_limite, f.comentarios, f.origen].map(esc).join(","));
    const blob = new Blob(["\ufeff" + [cols.join(","), ...lineas].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `recibos_${desde}_a_${hasta}.csv`; a.click();
  };

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">Recibos para seguimiento</h1>
      <Tarjeta titulo="Filtros">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
          <label className="text-xs text-stone-500">Desde<input type="date" className={inputCls} value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label className="text-xs text-stone-500">Hasta<input type="date" className={inputCls} value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
          <label className="text-xs text-stone-500">Sucursal
            <select className={inputCls} value={ubic} onChange={(e) => setUbic(e.target.value)}>
              <option value="">Todas</option>
              {ubicaciones.filter((u) => u.tipo !== "bodega").map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select></label>
          <label className="text-xs text-stone-500">Tipo
            <select className={inputCls} value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="">Ventas y apartados</option><option value="venta">Solo ventas</option><option value="apartado">Solo apartados</option>
            </select></label>
          <form className="lg:col-span-2" onSubmit={(e) => { e.preventDefault(); setBuscar(q.trim()); }}>
            <label className="text-xs text-stone-500">Cliente, teléfono o código
              <div className="flex gap-2"><input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ej. Andrea, 5512…, 1668-2190" /><Btn type="submit">Buscar</Btn></div></label>
          </form>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saldo} onChange={(e) => setSaldo(e.target.checked)} /> Solo apartados con saldo pendiente</label>
          <Btn tipo="secundario" onClick={descargar} disabled={!filas?.length}>Descargar Excel (CSV)</Btn>
        </div>
      </Tarjeta>

      {error && <Aviso tipo="error">{error}</Aviso>}
      {filas && (
        <div className="grid gap-2 sm:grid-cols-4">
          {[["Recibos", String(tot.n)], ["Vendido (ventas)", $(tot.ventas)], ["Apartados", `${tot.apartados} · saldo ${$(tot.saldo)}`], ["Sin asesor", String(tot.sinAsesor)]].map(([t, v]) => (
            <div key={t} className="rounded-2xl border border-linea bg-white p-3"><div className="text-xs uppercase tracking-wide text-stone-500">{t}</div><div className="font-serif text-2xl">{v}</div></div>
          ))}
        </div>
      )}

      <div className={sel ? "grid gap-4 xl:grid-cols-[1fr_420px]" : ""}>
        <div className="overflow-x-auto rounded-2xl border border-linea bg-white">
          {!filas ? <p className="p-4 text-sm text-stone-500">Cargando…</p> : !filas.length ? <p className="p-4 text-sm text-stone-500">No hay recibos con estos filtros.</p> : (
            <table className="w-full text-sm">
              <thead className="bg-crema text-left text-xs uppercase tracking-wide text-stone-500">
                <tr><th className="p-2">Fecha</th><th className="p-2">Sucursal</th><th className="p-2">Cliente</th><th className="p-2">Productos</th><th className="p-2 text-right">Total</th><th className="p-2 text-right">Saldo</th><th className="p-2">Asesor(es)</th><th className="p-2">Estado</th></tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.id} onClick={() => setSel(f)} className={`cursor-pointer border-t border-linea hover:bg-crema/60 ${sel?.id === f.id ? "bg-crema" : ""} ${f.estatus === "cancelada" ? "text-stone-400 line-through" : ""}`}>
                    <td className="whitespace-nowrap p-2">{fecha(f.fecha)}<div className="text-xs text-stone-400">{f.codigo}</div></td>
                    <td className="p-2">{f.sucursal}</td>
                    <td className="p-2">{f.cliente || "—"}{f.telefono && <div className="text-xs text-stone-500">{f.telefono}</div>}</td>
                    <td className="max-w-[16rem] truncate p-2" title={f.productos || ""}>{f.productos || "—"}</td>
                    <td className="whitespace-nowrap p-2 text-right">{$(f.total)}</td>
                    <td className={`whitespace-nowrap p-2 text-right ${f.saldo > 0 && f.estatus === "abierta" ? "font-medium text-[#7a2e22]" : "text-stone-400"}`}>{f.saldo > 0 && f.estatus === "abierta" ? $(f.saldo) : "—"}</td>
                    <td className="p-2">{f.asesores || <span className="text-[#7a2e22]">Sin asesor</span>}</td>
                    <td className="whitespace-nowrap p-2">{f.tipo === "apartado" ? "Apartado " : "Venta "}<span className="text-stone-500">{(ESTADO[f.estatus] || f.estatus).toLowerCase()}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {filas && filas.length >= 3000 && <p className="p-3 text-xs text-stone-500">Se muestran los primeros 3,000. Acorta las fechas o filtra por sucursal.</p>}
        </div>
        {sel && (
          <div className="space-y-2">
            <Tarjeta titulo={`${sel.cliente || "Sin cliente"} · ${sel.sucursal}`} accion={<button className="text-sm text-stone-500 underline" onClick={() => setSel(null)}>Cerrar</button>}>
              {sel.telefono && <a className="mb-2 inline-block rounded-xl bg-[#25D366] px-4 py-2 text-sm font-medium text-white" href={wa(sel.telefono)} target="_blank" rel="noreferrer">WhatsApp {sel.telefono}</a>}
              {sel.fecha_limite && sel.estatus === "abierta" && <p className="mb-2 text-sm">Fecha límite para liquidar: <b>{sel.fecha_limite}</b></p>}
              <DetalleVenta venta={{ id: sel.id, codigo: sel.codigo, fecha: sel.fecha, tipo: sel.tipo, estatus: sel.estatus, total: sel.total, pagado: sel.pagado, cliente_nombre: sel.cliente, comentarios: sel.comentarios, ubicaciones: { nombre: sel.sucursal } } as VentaRow} />
            </Tarjeta>
          </div>
        )}
      </div>
    </div>
  );
}
