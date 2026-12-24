"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, hoyMX } from "@/lib/fmt";
import { Tarjeta, inputBase, Aviso } from "@/components/ui";
import { useSesion } from "@/lib/sesion";

type Det = { dia: string; sucursal: string; venta: number; base: number; porcentaje: number; comision: number };
type Fila = { usuario_id: string; nombre: string; nivel: string; esquema: string; fecha_ingreso: string | null; venta: number; comision: number;
  apoyo: number; etiqueta_apoyo: string | null; ajustes: number; lista_ajustes: { id: number; concepto: string; monto: number }[]; total: number; detalle: Det[];
  descuentos?: { codigo: string; fecha: string; sucursal: string; total: number; minimo: number; bajo_minimo: number; msi: number | null; pct_msi: number; porcentaje: number; cobrado: number; quitado: number }[]; venta_quitada?: number };
type Nomina = { cerrada: boolean; cerrada_el?: string; cerrada_por?: string; filas: Fila[] };
type Tramo = { esquema: string; nivel: string; desde: number; porcentaje: number };

const ESQ: Record<string, string> = { islas_diario: "Isla (diario)", tienda_semanal: "Tienda (semanal)", especial_semanal: "Especial (semanal)", hibrido_medio_iva: "Híbrido ÷1.08" };
const lunesDe = (iso: string) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const mas = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const corto = (iso: string) => new Date(iso.slice(0, 10) + "T12:00:00Z").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default function Comisiones() {
  const { usuario } = useSesion();
  const [tab, setTab] = useState<"nomina" | "escalas">("nomina");
  if (!usuario) return null;
  if (usuario.rol !== "admin" && !usuario.ve_comisiones) return <Aviso tipo="info">Las comisiones del equipo solo las ven administración, RRHH y facturación. Tus propias comisiones están en <b>Mi STG</b>.</Aviso>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-serif text-4xl">Comisiones</h1>
        <div className="flex rounded-full border border-linea bg-white p-1 text-sm">
          {([["nomina", "Nómina semanal"], ["escalas", "Escalas y niveles"]] as const).map(([k, t]) =>
            <button key={k} onClick={() => setTab(k)} className={`rounded-full px-3.5 py-1.5 ${tab === k ? "bg-carbon text-oro-claro" : "text-stone-600"}`}>{t}</button>)}
        </div>
      </div>
      {tab === "nomina" ? <NominaSemanal esAdmin={usuario.rol === "admin"} /> : <Escalas esAdmin={usuario.rol === "admin"} />}
    </div>
  );
}

function NominaSemanal({ esAdmin }: { esAdmin: boolean }) {
  const [lunes, setLunes] = useState(mas(lunesDe(hoyMX()), -7));
  const [n, setN] = useState<Nomina | null>(null); const [err, setErr] = useState(""); const [abierto, setAbierto] = useState<string | null>(null);
  const [aj, setAj] = useState<{ usuario: string; concepto: string; monto: string }>({ usuario: "", concepto: "", monto: "" });
  const [todos, setTodos] = useState<{ id: string; nombre: string }[]>([]);
  const cargar = useCallback(() => {
    supabase.rpc("nomina_semana", { p_lunes: lunes }).then(({ data, error }) => { if (error) { setErr(error.message); setN(null); } else { setErr(""); setN(data as Nomina); } });
  }, [lunes]);
  useEffect(cargar, [cargar]);
  useEffect(() => { supabase.from("usuarios").select("id,nombre").eq("activo", true).order("nombre").then(({ data }) => setTodos(data || [])); }, []);
  const filas = useMemo(() => n?.filas || [], [n]);
  const tot = filas.reduce((s, f) => ({ venta: s.venta + Number(f.venta), comision: s.comision + Number(f.comision), apoyo: s.apoyo + Number(f.apoyo), ajustes: s.ajustes + Number(f.ajustes), total: s.total + Number(f.total) }),
    { venta: 0, comision: 0, apoyo: 0, ajustes: 0, total: 0 });
  const terminada = mas(lunes, 6) < hoyMX();

  const agregar = async () => {
    const { error } = await supabase.rpc("agregar_ajuste_nomina", { p_lunes: lunes, p_usuario: aj.usuario, p_concepto: aj.concepto, p_monto: Number(aj.monto) });
    if (error) setErr(error.message); else { setAj({ usuario: "", concepto: "", monto: "" }); cargar(); }
  };
  const borrar = async (id: number) => { const { error } = await supabase.rpc("borrar_ajuste_nomina", { p_id: id }); if (error) setErr(error.message); else cargar(); };
  const cerrar = async () => {
    if (!confirm(`Se cerrará la nómina del ${corto(lunes)} al ${corto(mas(lunes, 6))} por ${$(tot.total)}. Ya no cambiará aunque se muevan ventas o escalas. ¿Cerrar?`)) return;
    const { error } = await supabase.rpc("cerrar_nomina", { p_lunes: lunes }); if (error) setErr(error.message); else cargar();
  };
  const reabrir = async () => { if (!confirm("¿Reabrir esta semana? Se volverá a calcular con los datos actuales.")) return;
    const { error } = await supabase.rpc("reabrir_nomina", { p_lunes: lunes }); if (error) setErr(error.message); else cargar(); };
  const csv = () => {
    const enc = ["Asesor", "Nivel", "Esquema", "Ingreso", "Venta cobrada", "Comisión", "Apoyo nuevos", "Etiqueta apoyo", "Ajustes", "Conceptos de ajuste", "Total a pagar"];
    const l = filas.map((f) => [f.nombre, f.nivel, ESQ[f.esquema] || f.esquema, f.fecha_ingreso || "", f.venta, f.comision, f.apoyo, f.etiqueta_apoyo || "", f.ajustes,
      f.lista_ajustes.map((a) => `${a.concepto} ${a.monto}`).join(" / "), f.total].map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(","));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + [enc.join(","), ...l].join("\n")], { type: "text/csv" }));
    a.download = `nomina_${lunes}.csv`; a.click();
  };

  return (
    <>
      <Tarjeta titulo={`Semana del ${corto(lunes)} al ${corto(mas(lunes, 6))}`} accion={
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button onClick={() => setLunes(mas(lunes, -7))} className="rounded-lg border border-linea px-3 py-1.5">‹ Anterior</button>
          <input type="date" className={inputBase + " w-40"} value={lunes} onChange={(e) => e.target.value && setLunes(lunesDe(e.target.value))} />
          <button onClick={() => setLunes(mas(lunes, 7))} className="rounded-lg border border-linea px-3 py-1.5">Siguiente ›</button>
          <button onClick={csv} className="rounded-lg border border-linea px-3 py-1.5">Descargar CSV</button>
        </div>}>
        {err && <div className="mb-3"><Aviso tipo="error">{err}</Aviso></div>}
        {n?.cerrada ? <div className="mb-3"><Aviso tipo="ok">Semana cerrada {n.cerrada_el ? `el ${new Date(n.cerrada_el).toLocaleString("es-MX")}` : ""}{n.cerrada_por ? ` por ${n.cerrada_por}` : ""}. Estos montos ya no cambian.
          {esAdmin && <button onClick={reabrir} className="ml-2 underline">Reabrir</button>}</Aviso></div>
          : <p className="mb-3 text-sm text-stone-500">Se calcula con lo cobrado de lunes a domingo (ventas y abonos), según el nivel y esquema de cada asesor. Islas sobre el total con IVA; tiendas sobre ÷1.16 (Brandon y LeoM ÷1.08). Apoyo a nuevos: semanas 1–8 $500, desde la 9 y hasta 4 meses $1,000. Ventas debajo del mínimo: lo que faltó se resta de la venta (cobró $4,500 con mínimo de $5,000 → se paga sobre $4,000). Ventas a MSI sin el extra: se resta el % que administración ponga en Escalas.{!terminada && <b> La semana sigue en curso.</b>}</p>}
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Asesor</th><th>Nivel</th><th>Esquema</th><th className="text-right">Venta cobrada</th><th className="text-right">Comisión</th><th className="text-right">Apoyo nuevos</th><th className="text-right">Ajustes</th><th className="text-right">Total</th></tr></thead>
          <tbody>{filas.map((f) => (<Fragment key={f.usuario_id}>
            <tr className="cursor-pointer border-t border-crema hover:bg-crema/40" onClick={() => setAbierto(abierto === f.usuario_id ? null : f.usuario_id)}>
              <td className="py-1.5 font-medium">{abierto === f.usuario_id ? "▾" : "▸"} {f.nombre}</td><td>{f.nivel}</td><td className="text-xs">{ESQ[f.esquema] || f.esquema}</td>
              <td className="text-right">{$(f.venta)}{f.venta_quitada ? <div className="text-xs text-red-700">−{$(f.venta_quitada)} por descuentos</div> : null}</td><td className="text-right">{$(f.comision)}</td>
              <td className="text-right">{f.apoyo ? <>{$(f.apoyo)} <span className="text-xs text-stone-500">{f.etiqueta_apoyo}</span></> : "—"}</td>
              <td className={`text-right ${f.ajustes < 0 ? "text-red-700" : ""}`}>{f.ajustes ? $(f.ajustes) : "—"}</td>
              <td className="text-right font-semibold">{$(f.total)}</td>
            </tr>
            {abierto === f.usuario_id && <tr className="bg-crema/30"><td colSpan={8} className="px-3 py-2 text-xs">
              {f.detalle.length === 0 && <div className="text-stone-500">Sin venta esta semana.</div>}
              {f.detalle.map((d, i) => <div key={i}>{corto(d.dia)} · {d.sucursal}: venta {$(d.venta)} · base {$(d.base)} × {d.porcentaje ?? 0}% = <b>{$(d.comision ?? 0)}</b></div>)}
              {(f.descuentos || []).length > 0 && <div className="mt-2 rounded-lg bg-[#fbf1ee] px-2 py-1.5"><b className="text-[#7a2e22]">Ventas con descuento en la base</b>
                {(f.descuentos || []).map((d, i) => <div key={i}>{corto(d.fecha)} · {d.codigo} · {d.sucursal}: cobró {$(d.total)}{Number(d.bajo_minimo) > 0 && <> · {$(d.bajo_minimo)} debajo del mínimo ({$(d.minimo)})</>}{Number(d.pct_msi) > 0 && <> · {d.msi} MSI sin el extra: −{d.pct_msi}%</>}{Number(d.porcentaje) < 100 && <> · le toca {d.porcentaje}%</>} → se le quitan <b>{$(d.quitado)}</b> de la venta</div>)}</div>}
              {f.lista_ajustes.map((a) => <div key={a.id} className="mt-1">Ajuste: {a.concepto} <b>{$(a.monto)}</b>{!n?.cerrada && <button onClick={() => borrar(a.id)} className="ml-2 text-red-700 underline">quitar</button>}</div>)}
            </td></tr>}
          </Fragment>))}
          {filas.length === 0 && !err && <tr><td colSpan={8} className="py-4 text-center text-stone-500">Sin comisiones esta semana.</td></tr>}
          </tbody>
          {filas.length > 0 && <tfoot><tr className="border-t-2 border-carbon font-semibold"><td className="py-2" colSpan={3}>Total ({filas.length} personas)</td>
            <td className="text-right">{$(tot.venta)}</td><td className="text-right">{$(tot.comision)}</td><td className="text-right">{$(tot.apoyo)}</td><td className="text-right">{$(tot.ajustes)}</td><td className="text-right">{$(tot.total)}</td></tr></tfoot>}
        </table></div>
      </Tarjeta>

      {!n?.cerrada && <Tarjeta titulo="Bonos y descuentos de la semana">
        <p className="mb-2 text-sm text-stone-500">Para lo que no sale de la venta: bonos de gerente de pod, faltantes de caja, préstamos, etc. Usa monto negativo para descuentos.</p>
        <div className="grid gap-2 sm:grid-cols-[1fr_1.5fr_8rem_auto]">
          <select className={inputBase} value={aj.usuario} onChange={(e) => setAj({ ...aj, usuario: e.target.value })}><option value="">Persona…</option>{todos.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
          <input className={inputBase} placeholder="Concepto" value={aj.concepto} onChange={(e) => setAj({ ...aj, concepto: e.target.value })} />
          <input className={inputBase} placeholder="Monto" inputMode="decimal" value={aj.monto} onChange={(e) => setAj({ ...aj, monto: e.target.value.replace(/[^\d.-]/g, "") })} />
          <button disabled={!aj.usuario || !aj.concepto || !Number(aj.monto)} onClick={agregar} className="rounded-lg bg-carbon px-4 py-2 text-sm text-oro-claro disabled:opacity-40">Agregar</button>
        </div>
        <div className="mt-4 border-t border-crema pt-3">
          <button disabled={!terminada} onClick={cerrar} className="rounded-lg bg-carbon px-4 py-2 text-sm text-oro-claro disabled:opacity-40">Cerrar nómina de la semana</button>
          {!terminada && <span className="ml-2 text-xs text-stone-500">Se puede cerrar cuando termine el domingo.</span>}
        </div>
      </Tarjeta>}
    </>
  );
}

function Escalas({ esAdmin }: { esAdmin: boolean }) {
  const [tramos, setTramos] = useState<Tramo[]>([]); const [msg, setMsg] = useState("");
  const [us, setUs] = useState<{ id: string; nombre: string; nivel: string; esquema: string; fecha_ingreso: string | null; rol: string }[]>([]);
  const cargar = () => {
    supabase.from("comision_tramos").select("*").order("esquema").order("nivel").order("desde").then(({ data }) => setTramos((data as Tramo[]) || []));
    supabase.from("usuarios").select("id,nombre,nivel,esquema,fecha_ingreso,rol").eq("activo", true).order("nombre").then(({ data }) => setUs(data || []));
  };
  useEffect(cargar, []);
  const guardar = async (t: Tramo, campo: "desde" | "porcentaje", v: string) => {
    const { error } = await supabase.from("comision_tramos").update({ [campo]: Number(v) }).match({ esquema: t.esquema, nivel: t.nivel, desde: t.desde });
    setMsg(error ? "No se guardó: " + error.message : "Guardado"); cargar();
  };
  const grupos = tramos.reduce<Record<string, Tramo[]>>((m, t) => { const k = `${t.esquema}|${t.nivel}`; (m[k] = m[k] || []).push(t); return m; }, {});
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <DescuentosMSI esAdmin={esAdmin} />
      <Tarjeta titulo="Escalas de comisión">
        {msg && <div className="mb-2"><Aviso tipo={msg.startsWith("No") ? "error" : "ok"}>{msg}</Aviso></div>}
        <p className="mb-2 text-sm text-stone-500">El % aplica a toda la venta del periodo al alcanzar el escalón. Islas: venta del día; tienda y especial: venta de la semana.{esAdmin ? " Cambia un valor y sal de la casilla para guardarlo." : ""}</p>
        <table className="w-full text-sm"><tbody>{Object.entries(grupos).map(([k, ts]) => (
          <tr key={k} className="border-t border-crema"><td className="py-1.5 pr-2 text-xs">{ESQ[ts[0].esquema] || ts[0].esquema}<br /><b>{ts[0].nivel}</b></td>
            {ts.map((t) => <td key={t.desde} className="pr-2">
              {esAdmin ? <div className="flex items-center gap-1 text-xs">desde $<input className="w-20 rounded border border-linea px-1" defaultValue={t.desde} onBlur={(e) => Number(e.target.value) !== Number(t.desde) && guardar(t, "desde", e.target.value)} />
                <input className="w-12 rounded border border-linea px-1" defaultValue={t.porcentaje} onBlur={(e) => Number(e.target.value) !== Number(t.porcentaje) && guardar(t, "porcentaje", e.target.value)} />%</div>
                : <span className="text-xs">desde {$(t.desde)}: <b>{t.porcentaje}%</b></span>}
            </td>)}</tr>))}</tbody></table>
      </Tarjeta>
      <Tarjeta titulo="Nivel de cada persona">
        <p className="mb-2 text-sm text-stone-500">Se cambian en Administración → Configuración → Usuarios. Asesor sin nivel se paga como N1.</p>
        <table className="w-full text-sm"><thead><tr className="text-left text-xs text-stone-500"><th>Nombre</th><th>Nivel</th><th>Esquema</th><th>Ingreso</th></tr></thead>
          <tbody>{us.filter((u) => u.rol !== "admin").map((u) => <tr key={u.id} className="border-t border-crema"><td className="py-1">{u.nombre}</td><td>{u.nivel || "N1"}</td><td className="text-xs">{ESQ[u.esquema] || u.esquema}</td><td className="text-xs">{u.fecha_ingreso || "—"}</td></tr>)}</tbody></table>
      </Tarjeta>
    </div>
  );
}

// Descuento en la base de comisión por vender a MSI sin cobrar el extra (lo decide administración)
function DescuentosMSI({ esAdmin }: { esAdmin: boolean }) {
  const [c, setC] = useState<Record<string, number> | null>(null); const [msg, setMsg] = useState("");
  useEffect(() => { supabase.rpc("comision_msi_config", { p: null }).then(({ data, error }) => { if (!error) setC(data as Record<string, number>); }); }, []);
  const guardar = async (k: string, v: string) => {
    const n = { ...(c || {}), [k]: Number(v) || 0 };
    const { data, error } = await supabase.rpc("comision_msi_config", { p: n });
    setMsg(error ? "No se guardó: " + error.message : "Guardado"); if (!error) setC(data as Record<string, number>);
  };
  if (!c) return null;
  return (
    <Tarjeta titulo="Descuentos en la base de comisión">
      {msg && <div className="mb-2"><Aviso tipo={msg.startsWith("No") ? "error" : "ok"}>{msg}</Aviso></div>}
      <p className="mb-3 text-sm text-stone-600"><b>Debajo del mínimo:</b> lo que faltó para llegar al mínimo se resta de la venta. Si el mínimo era $5,000 y se cobró $4,500, la comisión se calcula sobre $4,000 en la escala que corresponda.</p>
      <p className="mb-3 text-sm text-stone-600"><b>Meses sin intereses:</b> si se cobró a meses y el extra sobre el mínimo no alcanzó a cubrir la comisión del banco (con las tasas del estado de resultados), se resta este % de la venta. En 0% no se descuenta.</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{["3", "6", "9", "12", "18", "24"].map((k) => (
        <label key={k} className="text-xs text-stone-500">{k} MSI
          {esAdmin ? <div className="flex items-center gap-1"><input className="w-full rounded border border-linea px-2 py-1.5 text-sm text-carbon" inputMode="decimal" defaultValue={c[k] ?? 0} onBlur={(e) => Number(e.target.value) !== Number(c[k] ?? 0) && guardar(k, e.target.value)} />%</div>
            : <div className="text-sm font-semibold text-carbon">{c[k] ?? 0}%</div>}
        </label>))}</div>
      <p className="mt-2 text-xs text-stone-500">Aplica a ventas cobradas en este POS (no a las de MasterPOS), proporcional a cada pago y al % de cada asesor. En la nómina se ve el detalle de cada venta.</p>
    </Tarjeta>
  );
}
