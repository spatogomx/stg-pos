"use client";
import { useState } from "react";

export const REGIMENES: [string, string][] = [
  ["601", "General de Ley Personas Morales"], ["603", "Personas Morales sin fines de lucro"], ["605", "Sueldos y salarios"],
  ["606", "Arrendamiento"], ["612", "Actividades empresariales y profesionales"], ["616", "Sin obligaciones fiscales"],
  ["621", "Incorporación fiscal"], ["625", "Plataformas tecnológicas"], ["626", "Régimen Simplificado de Confianza (RESICO)"],
];
export const USOS: [string, string][] = [
  ["G03", "Gastos en general"], ["G01", "Adquisición de mercancías"], ["D01", "Honorarios médicos y gastos hospitalarios"], ["S01", "Sin efectos fiscales"], ["CP01", "Pagos"],
];

export type DatosFiscales = { rfc: string; razon_social: string; regimen: string; cp: string; uso_cfdi: string; email: string };

// Formulario de datos fiscales. Lo usan la caja (asesor) y la liga pública del recibo (cliente).
export default function SolicitarFactura({ enviar, inicial }: { enviar: (d: DatosFiscales) => Promise<string | null>; inicial?: Partial<DatosFiscales> }) {
  const [d, setD] = useState<DatosFiscales>({ rfc: "", razon_social: "", regimen: "", cp: "", uso_cfdi: "G03", email: "", ...inicial });
  const [err, setErr] = useState(""); const [listo, setListo] = useState(false); const [enviando, setEnviando] = useState(false);
  const set = (k: keyof DatosFiscales, v: string) => setD((x) => ({ ...x, [k]: v }));
  const rfcOk = /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/.test(d.rfc);
  const ok = rfcOk && d.razon_social.trim() && d.regimen && /^\d{5}$/.test(d.cp) && /^\S+@\S+\.\S+$/.test(d.email);
  if (listo) return <div className="rounded-2xl border border-[#1f8a4c]/40 bg-[#1f8a4c]/5 p-3 text-sm">Solicitud recibida. La factura llegará al correo <b>{d.email}</b>.</div>;
  const campo = "w-full rounded-lg border border-linea px-2 py-1.5";
  return (
    <form className="space-y-2 rounded-2xl border border-linea bg-white p-3 text-sm" onSubmit={async (e) => {
      e.preventDefault(); setEnviando(true); setErr(""); const r = await enviar(d); setEnviando(false); if (r) setErr(r); else setListo(true);
    }}>
      <div className="font-medium">Datos para la factura</div>
      <p className="text-xs text-stone-500">Tal como aparecen en la Constancia de Situación Fiscal.</p>
      <input className={campo} placeholder="RFC" value={d.rfc} onChange={(e) => set("rfc", e.target.value.toUpperCase().replace(/\s/g, "").slice(0, 13))} />
      {d.rfc.length >= 12 && !rfcOk && <div className="text-xs text-red-700">Revisa el RFC.</div>}
      <input className={campo} placeholder="Nombre o razón social (sin S.A. de C.V.)" value={d.razon_social} onChange={(e) => set("razon_social", e.target.value)} />
      <select className={campo} value={d.regimen} onChange={(e) => set("regimen", e.target.value)}>
        <option value="">Régimen fiscal…</option>{REGIMENES.map(([c, t]) => <option key={c} value={c}>{c} · {t}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <input className={campo} inputMode="numeric" placeholder="C.P. fiscal" value={d.cp} onChange={(e) => set("cp", e.target.value.replace(/\D/g, "").slice(0, 5))} />
        <select className={campo} value={d.uso_cfdi} onChange={(e) => set("uso_cfdi", e.target.value)}>{USOS.map(([c, t]) => <option key={c} value={c}>{c} · {t}</option>)}</select>
      </div>
      <input className={campo} type="email" placeholder="Correo para recibir la factura" value={d.email} onChange={(e) => set("email", e.target.value.trim())} />
      {err && <div className="text-xs text-red-700">{err}</div>}
      <button disabled={!ok || enviando} className={`w-full rounded-xl px-3 py-2 ${ok ? "bg-carbon text-oro-claro" : "bg-stone-300 text-white"}`}>{enviando ? "Enviando…" : "Solicitar factura"}</button>
    </form>
  );
}
