"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, hoyMX, fecha } from "@/lib/fmt";
import { Tarjeta, Aviso, inputBase } from "@/components/ui";
import { REGIMENES, USOS } from "@/components/SolicitarFactura";

const haceDias = (n: number) => { const d = new Date(hoyMX() + "T12:00:00"); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
const dia = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });
const nombreDe = (lista: [string, string][], c: string) => lista.find(([k]) => k === c)?.[1] ?? c;

type Sol = { id: number; venta_id: number; estatus: string; origen: string; solicitada: string; uso_cfdi: string; email: string | null; uuid_sat: string | null; nota: string | null; pdf_path: string | null;
  datos_fiscales: { rfc: string; razon_social: string; regimen: string; cp: string } | null;
  ventas: { codigo: string; total: number; fecha: string; ubicaciones: { nombre: string } | null } | null };
type Fila = { dia: string; ubicacion_id: number; sucursal: string; tickets: number; total: number; subtotal: number; iva: number; por_metodo: Record<string, number> };

export default function Facturacion() {
  const [tab, setTab] = useState<"sol" | "global">("sol");
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Facturación</h1>
      <div className="flex gap-2 text-sm">
        {([["sol", "Facturas solicitadas"], ["global", "Corte para factura global"]] as const).map(([k, t]) =>
          <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 ${tab === k ? "bg-carbon text-oro-claro" : "border border-stone-300 bg-white"}`}>{t}</button>)}
      </div>
      {tab === "sol" ? <Solicitudes /> : <Global />}
    </div>
  );
}

async function subir(f: File | null, carpeta: string) {
  if (!f) return null;
  const ruta = `${carpeta}/${Date.now()}-${f.name.replace(/[^\w.-]/g, "_")}`;
  const { error } = await supabase.storage.from("facturas").upload(ruta, f);
  if (error) throw new Error("No se subió " + f.name + ": " + error.message);
  return ruta;
}

function Solicitudes() {
  const [ver, setVer] = useState<"solicitada" | "emitida" | "rechazada">("solicitada");
  const [rows, setRows] = useState<Sol[]>([]); const [err, setErr] = useState("");
  const cargar = useCallback(() => {
    supabase.from("facturas").select("id,venta_id,estatus,origen,solicitada,uso_cfdi,email,uuid_sat,nota,pdf_path,datos_fiscales(rfc,razon_social,regimen,cp),ventas(codigo,total,fecha,ubicaciones(nombre))")
      .eq("estatus", ver).order("solicitada", { ascending: ver === "solicitada" }).limit(200)
      .then(({ data, error }) => { if (error) setErr(error.message); else { setErr(""); setRows((data as never) || []); } });
  }, [ver]);
  useEffect(cargar, [cargar]);
  const csv = () => {
    const enc = ["Ticket", "Fecha", "Sucursal", "Total", "RFC", "Razón social", "Régimen", "CP", "Uso CFDI", "Correo"];
    const l = rows.map((r) => [r.ventas?.codigo, r.ventas?.fecha?.slice(0, 10), r.ventas?.ubicaciones?.nombre, r.ventas?.total, r.datos_fiscales?.rfc, r.datos_fiscales?.razon_social, r.datos_fiscales?.regimen, r.datos_fiscales?.cp, r.uso_cfdi, r.email]
      .map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(","));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + [enc.join(","), ...l].join("\n")], { type: "text/csv" })); a.download = `facturas_${ver}_${hoyMX()}.csv`; a.click();
  };
  return (
    <Tarjeta titulo="Facturas que pidieron los clientes" accion={
      <div className="flex gap-2 text-sm">
        <select className={inputBase + " w-40"} value={ver} onChange={(e) => setVer(e.target.value as never)}>
          <option value="solicitada">Por emitir</option><option value="emitida">Emitidas</option><option value="rechazada">Rechazadas</option></select>
        <button onClick={csv} className="rounded-lg border border-linea px-3 py-1.5">Descargar CSV</button>
      </div>}>
      {err && <Aviso tipo="error">{err}</Aviso>}
      <p className="mb-3 text-sm text-stone-500">Las piden los asesores en caja o el cliente desde la liga de su recibo. Mientras no se conecte el timbrado automático, se emiten en el portal del proveedor y aquí se registra el folio fiscal con el PDF y XML.</p>
      {rows.length === 0 && <p className="text-sm text-stone-500">No hay nada aquí.</p>}
      <div className="space-y-3">{rows.map((r) => <SolicitudFila key={r.id} r={r} listo={cargar} />)}</div>
    </Tarjeta>
  );
}

function SolicitudFila({ r, listo }: { r: Sol; listo: () => void }) {
  const [uuid, setUuid] = useState(""); const [folio, setFolio] = useState(""); const [pdf, setPdf] = useState<File | null>(null); const [xml, setXml] = useState<File | null>(null);
  const [err, setErr] = useState(""); const [abierto, setAbierto] = useState(false);
  const df = r.datos_fiscales; const copiar = (t: string) => navigator.clipboard.writeText(t);
  const emitir = async () => {
    setErr("");
    try {
      const [p, x] = await Promise.all([subir(pdf, `ventas/${r.venta_id}`), subir(xml, `ventas/${r.venta_id}`)]);
      const { error } = await supabase.rpc("registrar_factura", { p_id: r.id, p_uuid: uuid.trim(), p_folio: folio, p_pdf: p, p_xml: x, p_nota: null });
      if (error) setErr(error.message); else listo();
    } catch (e) { setErr((e as Error).message); }
  };
  const rechazar = async () => {
    const m = prompt("¿Por qué se rechaza? (el cliente podrá volver a pedirla)"); if (!m) return;
    const { error } = await supabase.rpc("rechazar_factura", { p_id: r.id, p_motivo: m }); if (error) setErr(error.message); else listo();
  };
  const abrirPdf = async () => { if (!r.pdf_path) return; const { data } = await supabase.storage.from("facturas").createSignedUrl(r.pdf_path, 300); if (data) window.open(data.signedUrl); };
  return (
    <div className="rounded-xl border border-linea p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div><b>{r.ventas?.codigo}</b> · {r.ventas?.ubicaciones?.nombre} · {r.ventas?.fecha ? fecha(r.ventas.fecha) : ""} · <b>{$(r.ventas?.total || 0)}</b></div>
        <div className="text-xs text-stone-500">Pedida {fecha(r.solicitada)} · {r.origen === "cliente" ? "por el cliente" : r.origen === "caja" ? "en caja" : "por administración"}</div>
      </div>
      {df && <div className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
        {([["RFC", df.rfc], ["Razón social", df.razon_social], ["Régimen", `${df.regimen} · ${nombreDe(REGIMENES, df.regimen)}`], ["C.P.", df.cp], ["Uso CFDI", `${r.uso_cfdi} · ${nombreDe(USOS, r.uso_cfdi)}`], ["Correo", r.email || "—"]] as const)
          .map(([k, v]) => <div key={k}><span className="text-stone-500">{k}: </span><button className="text-left hover:underline" title="Copiar" onClick={() => copiar(v.split(" · ")[0])}>{v}</button></div>)}
      </div>}
      {r.uuid_sat && <div className="mt-2 text-xs">Folio fiscal: {r.uuid_sat} {r.pdf_path && <button onClick={abrirPdf} className="ml-2 underline">Ver PDF</button>}</div>}
      {r.nota && <div className="mt-1 text-xs text-stone-500">Nota: {r.nota}</div>}
      {r.estatus === "solicitada" && (abierto ? (
        <div className="mt-3 space-y-2 rounded-lg bg-crema/50 p-2">
          <input className={inputBase} placeholder="Folio fiscal (UUID) de la factura emitida" value={uuid} onChange={(e) => setUuid(e.target.value)} />
          <input className={inputBase} placeholder="Serie y folio (opcional)" value={folio} onChange={(e) => setFolio(e.target.value)} />
          <label className="block text-xs">PDF <input type="file" accept="application/pdf" onChange={(e) => setPdf(e.target.files?.[0] || null)} /></label>
          <label className="block text-xs">XML <input type="file" accept=".xml,text/xml" onChange={(e) => setXml(e.target.files?.[0] || null)} /></label>
          {err && <Aviso tipo="error">{err}</Aviso>}
          <div className="flex gap-2"><button onClick={emitir} className="rounded-lg bg-carbon px-3 py-1.5 text-oro-claro">Marcar como emitida</button>
            <button onClick={() => setAbierto(false)} className="rounded-lg border border-linea px-3 py-1.5">Cancelar</button></div>
        </div>
      ) : <div className="mt-3 flex gap-2"><button onClick={() => setAbierto(true)} className="rounded-lg bg-carbon px-3 py-1.5 text-oro-claro">Registrar factura emitida</button>
        <button onClick={rechazar} className="rounded-lg border border-linea px-3 py-1.5">Rechazar</button>{err && <span className="text-xs text-red-700">{err}</span>}</div>)}
    </div>
  );
}

function Global() {
  const [desde, setDesde] = useState(haceDias(1)); const [hasta, setHasta] = useState(haceDias(1));
  const [ubic, setUbic] = useState<string>(""); const [ubics, setUbics] = useState<{ id: number; nombre: string }[]>([]);
  const [rows, setRows] = useState<Fila[]>([]); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [uuid, setUuid] = useState(""); const [folio, setFolio] = useState(""); const [pdf, setPdf] = useState<File | null>(null); const [xml, setXml] = useState<File | null>(null);
  const [hechas, setHechas] = useState<{ id: number; creada: string; desde: string; hasta: string; total: number; uuid_sat: string | null; serie_folio: string | null; ubicaciones: { nombre: string } | null }[]>([]);
  useEffect(() => { supabase.from("ubicaciones").select("id,nombre").eq("activa", true).order("nombre").then(({ data }) => setUbics(data || [])); }, []);
  const cargar = useCallback(() => {
    supabase.rpc("corte_facturacion", { p_desde: desde, p_hasta: hasta, p_ubic: ubic ? Number(ubic) : null })
      .then(({ data, error }) => { if (error) setErr(error.message); else { setErr(""); setRows((data as Fila[]) || []); } });
    supabase.from("facturas_globales").select("id,creada,desde,hasta,total,uuid_sat,serie_folio,ubicaciones(nombre)").order("creada", { ascending: false }).limit(20)
      .then(({ data }) => setHechas((data as never) || []));
  }, [desde, hasta, ubic]);
  useEffect(cargar, [cargar]);
  const t = rows.reduce((s, r) => ({ tickets: s.tickets + r.tickets, total: s.total + Number(r.total), subtotal: s.subtotal + Number(r.subtotal), iva: s.iva + Number(r.iva) }), { tickets: 0, total: 0, subtotal: 0, iva: 0 });
  const metodos = rows.reduce<Record<string, number>>((s, r) => { for (const [m, v] of Object.entries(r.por_metodo || {})) s[m] = (s[m] || 0) + Number(v); return s; }, {});
  const registrar = async () => {
    setErr(""); setOk("");
    if (!confirm(`Se marcarán ${t.tickets} tickets por ${$(t.total)} como incluidos en la factura global. ¿Continuar?`)) return;
    try {
      const [p, x] = await Promise.all([subir(pdf, "global"), subir(xml, "global")]);
      const { data, error } = await supabase.rpc("registrar_factura_global", { p_desde: desde, p_hasta: hasta, p_ubic: ubic ? Number(ubic) : null, p_uuid: uuid.trim() || null, p_folio: folio, p_pdf: p, p_xml: x, p_nota: null });
      if (error) setErr(error.message); else { setOk(`Factura global registrada por ${$((data as { total: number }).total)}.`); setUuid(""); setFolio(""); cargar(); }
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="space-y-4">
      <Tarjeta titulo="Ventas sin factura (público en general)" accion={
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input type="date" className={inputBase + " w-40"} value={desde} onChange={(e) => setDesde(e.target.value)} /> a
          <input type="date" className={inputBase + " w-40"} value={hasta} onChange={(e) => setHasta(e.target.value)} />
          <select className={inputBase + " w-44"} value={ubic} onChange={(e) => setUbic(e.target.value)}><option value="">Todas las sucursales</option>{ubics.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
        </div>}>
        {err && <Aviso tipo="error">{err}</Aviso>}{ok && <Aviso tipo="ok">{ok}</Aviso>}
        <p className="mb-2 text-sm text-stone-500">Lo cobrado que no tiene factura individual ni está ya en una global. Es la base para la factura global con RFC XAXX010101000 con la periodicidad que indiquen los contadores (diaria, semanal, quincenal o mensual).</p>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Día</th><th>Sucursal</th><th className="text-right">Tickets</th><th className="text-right">Subtotal</th><th className="text-right">IVA</th><th className="text-right">Total</th><th>Formas de pago</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.dia + r.ubicacion_id} className="border-t border-crema"><td className="py-1.5">{dia(r.dia)}</td><td>{r.sucursal}</td><td className="text-right">{r.tickets}</td>
              <td className="text-right">{$(r.subtotal)}</td><td className="text-right">{$(r.iva)}</td><td className="text-right font-medium">{$(r.total)}</td>
              <td className="text-xs text-stone-500">{Object.entries(r.por_metodo || {}).map(([m, v]) => `${m.replace("_", " ")} ${$(v)}`).join(" · ")}</td></tr>))}
            {rows.length > 0 && <tr className="border-t-2 border-carbon font-semibold"><td className="py-1.5" colSpan={2}>Total</td><td className="text-right">{t.tickets}</td><td className="text-right">{$(t.subtotal)}</td><td className="text-right">{$(t.iva)}</td><td className="text-right">{$(t.total)}</td>
              <td className="text-xs font-normal text-stone-500">{Object.entries(metodos).map(([m, v]) => `${m.replace("_", " ")} ${$(v)}`).join(" · ")}</td></tr>}
          </tbody></table></div>
        {rows.length === 0 && !err && <p className="mt-2 text-sm text-stone-500">Todo lo cobrado en ese periodo ya está facturado.</p>}
        <p className="mt-2 text-xs text-stone-400">Subtotal e IVA calculados a 16% sobre lo cobrado; el desglose fino por producto lo hará el timbrado automático.</p>
      </Tarjeta>
      {rows.length > 0 && <Tarjeta titulo="Registrar la factura global emitida">
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={inputBase} placeholder="Folio fiscal (UUID)" value={uuid} onChange={(e) => setUuid(e.target.value)} />
          <input className={inputBase} placeholder="Serie y folio" value={folio} onChange={(e) => setFolio(e.target.value)} />
          <label className="text-xs">PDF <input type="file" accept="application/pdf" onChange={(e) => setPdf(e.target.files?.[0] || null)} /></label>
          <label className="text-xs">XML <input type="file" accept=".xml,text/xml" onChange={(e) => setXml(e.target.files?.[0] || null)} /></label>
        </div>
        <button onClick={registrar} className="mt-3 rounded-lg bg-carbon px-4 py-2 text-sm text-oro-claro">Marcar {t.tickets} tickets como facturados ({$(t.total)})</button>
      </Tarjeta>}
      {hechas.length > 0 && <Tarjeta titulo="Facturas globales registradas">
        <table className="w-full text-sm"><tbody>{hechas.map((h) => <tr key={h.id} className="border-t border-crema"><td className="py-1.5">{dia(h.desde)}{h.hasta !== h.desde ? ` a ${dia(h.hasta)}` : ""}</td>
          <td>{h.ubicaciones?.nombre || "Todas"}</td><td className="text-right">{$(h.total)}</td><td className="text-xs text-stone-500">{h.serie_folio || ""} {h.uuid_sat || ""}</td></tr>)}</tbody></table>
      </Tarjeta>}
    </div>
  );
}
