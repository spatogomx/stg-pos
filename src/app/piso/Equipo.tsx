"use client";
import { Fragment, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { errorTexto, hoyMX } from "@/lib/fmt";
import { Aviso, Btn, Campo, Tarjeta, inputBase, inputCls } from "@/components/ui";
import { Catalogo, Dato, Demo, Dias, FilaDemo, Meta, Misiones, Opciones, Ranking, diaHora, duracion, hora, lunes, masDias, mesFin, mesIni, pct, pesos } from "./comun";

type Mini = { nombre: string; demos: number; ventas: number; monto: number };
type Ase = { id: string; nombre: string; nivel: string; dias: number; demos: number; ventas: number; monto: number; nuevos: number; segundo_si: number; segundo_no: number; telefonos: number; seguidas: number; vencidos: number; motivo: string | null; sucursales: Mini[] };
type Suc = Mini & { id: number; checkins: number; top: Mini[] };
type Eq = { kpis: { monto: number; ventas: number; demos: number; nuevos: number; segundo_si: number; segundo_no: number; personas: number; checkins: number; sucursales: number }; dias: { dia: string; demos: number; ventas: number; monto: number }[]; sucursales: Suc[]; asesores: Ase[];
  productos: { nombre: string; n: number; ventas: number }[]; motivos: { motivo: string; n: number }[]; motivos_segundo: { motivo: string; n: number }[] };
type Persona = { id: string; nombre: string; sucursal: string | null; descanso: boolean | null; turno: string | null; inicio: string | null; fin: string | null; comida_inicio: string | null; comida_min: number; reporte: string | null; meta: Meta; demos: number; ventas: number; nuevos: number; semana: number };
type Per = "hoy" | "ayer" | "semana" | "7" | "30" | "90" | "mes" | "pasado" | "rango";
const PER: [Per, string][] = [["hoy", "Hoy"], ["ayer", "Ayer"], ["semana", "Esta semana"], ["7", "Últimos 7 días"], ["30", "Últimos 30 días"], ["90", "Últimos 90 días"], ["mes", "Este mes"], ["pasado", "Mes pasado"], ["rango", "Elegir fechas"]];
const rango = (p: Per): [string, string] => { const h = hoyMX(); const ant = masDias(mesIni(h), -1);
  return p === "ayer" ? [masDias(h, -1), masDias(h, -1)] : p === "semana" ? [lunes(h), h] : p === "7" || p === "30" || p === "90" ? [masDias(h, 1 - Number(p)), h] : p === "mes" ? [mesIni(h), h] : p === "pasado" ? [mesIni(ant), mesFin(ant)] : [h, h]; };
type Filtro = { producto: string; resultado: string; motivo: string; usuario: string; texto: string };
const SIN: Filtro = { producto: "", resultado: "", motivo: "", usuario: "", texto: "" };
const bajar = (nombre: string, filas: (string | number | null | undefined)[][]) => {
  const t = filas.map((f) => f.map((x) => { const s = String(x ?? ""); return `"${(/^[=+\-@]/.test(s) && isNaN(Number(s)) ? "'" + s : s).replace(/"/g, '""')}"`; }).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + t], { type: "text/csv;charset=utf-8" })); a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

export default function Equipo({ admin }: { admin: boolean }) {
  const { ubicaciones } = useSesion(); const sucs = ubicaciones.filter((u) => u.tipo !== "bodega");
  const [v, setV] = useState<"hoy" | "resumen" | "sucursales" | "asesores" | "demos" | "ajustes">("resumen");
  const [per, setPer] = useState<Per>("hoy"); const [[desde, hasta], setR] = useState<[string, string]>(() => rango("hoy")); const [ubic, setUbic] = useState(0);
  const [e, setE] = useState<Eq | null>(null); const [err, setErr] = useState(""); const [sel, setSel] = useState<string | null>(null); const [abierto, setAbierto] = useState<string | number | null>(null);
  const [f, setF] = useState<Filtro>(SIN); const [cat, setCat] = useState<Catalogo | null>(null); const [bajando, setBajando] = useState(false);
  useEffect(() => { supabase.from("config").select("valor").eq("clave", "piso_catalogo").maybeSingle().then(({ data }) => { if (data) setCat(data.valor as Catalogo); }); }, [v]);
  const conPeriodo = v !== "hoy" && v !== "ajustes";
  useEffect(() => { if (!conPeriodo || !desde || !hasta || desde > hasta) return; let vivo = true;
    supabase.rpc("crm_piso_equipo", { p_desde: desde, p_hasta: hasta, p_ubic: ubic || null }).then(({ data, error }) => { if (!vivo) return; if (error) setErr(errorTexto(error)); else { setErr(""); setE(data as Eq); } }); return () => { vivo = false; }; }, [desde, hasta, ubic, conPeriodo]);
  const verDemos = (x: Partial<Filtro>) => { setF({ ...SIN, ...x }); setV("demos"); window.scrollTo(0, 0); };
  const exportar = async () => { setBajando(true); setErr("");
    const { data, error } = await supabase.rpc("crm_piso_demos", { p: { desde, hasta, ubic: ubic || "", ...(v === "demos" ? f : {}), limite: 5000 } }); setBajando(false); if (error) return setErr(errorTexto(error));
    const r = data as { total: number; filas: Demo[] }; if (r.total > r.filas.length) setErr(`Se exportaron las ${r.filas.length} más recientes de ${r.total}. Elige menos días para bajar el resto.`);
    bajar(`piso_${desde}_${hasta}.csv`, [["Fecha", "Asesor", "Sucursal", "Productos", "Resultado", "Monto", "Cliente", "Razón", "Segundo ticket", "Motivo segundo ticket", "Comentario", "Nombre", "Teléfono", "Origen"],
      ...r.filas.map((d) => [new Date(d.fecha).toLocaleString("sv-SE", { timeZone: "America/Mexico_City" }), d.asesor, d.sucursal, d.productos.join(" / "), d.compro ? "Venta" : "Sin venta", d.compro ? Number(d.monto) : "", d.nuevo === null ? "" : d.nuevo ? "Nuevo" : "Recurrente", d.motivo, d.segundo === null ? "" : d.segundo ? "Sí" : "No", d.motivo_segundo, d.nota, d.nombre, d.telefono, d.manual ? "Asesor" : "Caja"])]); };
  const k = e?.kpis; const th = "px-2 py-2 text-right font-medium"; const td = "px-2 py-2.5 text-right";

  return (
    <div className="space-y-4">
      <Opciones label="Sección" l={[["resumen", "Resumen"], ["hoy", "En piso ahora"], ["sucursales", "Sucursales"], ["asesores", "Asesores"], ["demos", "Demos"], ...(admin ? [["ajustes", "Ajustes"] as const] : [])] as const} v={v} on={(x) => { setV(x); setAbierto(null); setErr(""); }} />
      {conPeriodo && <div className="flex flex-wrap items-center gap-2"><select aria-label="Periodo" className={inputBase} value={per} onChange={(x) => { const p = x.target.value as Per; setPer(p); setSel(null); if (p !== "rango") setR(rango(p)); }}>{PER.map(([a, t]) => <option key={a} value={a}>{t}</option>)}</select>
        {per === "rango" && <><input aria-label="Desde" type="date" className={inputBase} value={desde} onChange={(x) => x.target.value && setR([x.target.value, hasta])} /><input aria-label="Hasta" type="date" className={inputBase} value={hasta} onChange={(x) => x.target.value && setR([desde, x.target.value])} /></>}
        <select aria-label="Sucursal" className={inputBase} value={ubic} onChange={(x) => setUbic(Number(x.target.value))}><option value={0}>Todas las sucursales</option>{sucs.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
        <Btn tipo="secundario" disabled={bajando} onClick={exportar}>{bajando ? "Exportando…" : "Exportar datos"}</Btn></div>}
      {desde > hasta && <Aviso tipo="error">La fecha inicial es después de la final</Aviso>}{err && <Aviso tipo="error">{err}</Aviso>}
      {conPeriodo && !e && !err && <p className="py-10 text-center text-stone-600">Cargando…</p>}

      {v === "resumen" && e && k && <>
        <Tarjeta><div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4"><Dato t="Ventas" v={pesos(k.monto)} /><Dato t="Número de ventas" v={k.ventas} nota={`${pct(k.ventas, k.demos)} de las demos`} /><Dato t="Ticket promedio" v={k.ventas ? pesos(k.monto / k.ventas) : "—"} /><Dato t="Demos" v={k.demos} nota={`${k.demos - k.ventas} sin venta`} />
          <Dato t="Equipo activo" v={k.personas} nota={`${k.checkins} entradas`} /><Dato t="Sucursales activas" v={k.sucursales} /><Dato t="Clientes nuevos" v={k.nuevos} /><Dato t="Con segundo ticket" v={pct(k.segundo_si, k.segundo_si + k.segundo_no)} nota="De las ventas" /></div></Tarjeta>
        {e.dias.length > 1 && <Tarjeta titulo="Ventas por día"><Dias datos={e.dias} sel={sel} on={setSel} /></Tarjeta>}
        <div className="grid gap-4 md:grid-cols-2">
          <Tarjeta titulo="Ventas por sucursal"><Ranking dinero vacio="Sin ventas en estas fechas" l={e.sucursales.filter((s) => s.monto > 0).map((s) => ({ t: s.nombre, n: Math.round(s.monto), nota: pct(s.monto, k.monto) }))} /></Tarjeta>
          <Tarjeta titulo="Productos más demostrados"><Ranking vacio="Sin productos registrados" l={e.productos.map((x) => ({ t: x.nombre, n: x.n, nota: `${pct(x.ventas, x.n)} con venta` }))} /></Tarjeta>
          <Tarjeta titulo="Por qué no compran"><Ranking vacio="Sin razones registradas" l={e.motivos.map((x) => ({ t: x.motivo, n: x.n }))} /></Tarjeta>
          <Tarjeta titulo="Por qué no hubo segundo ticket"><Ranking vacio="Sin motivos registrados" l={e.motivos_segundo.map((x) => ({ t: x.motivo, n: x.n }))} /></Tarjeta></div></>}

      {v === "sucursales" && e && <Tarjeta titulo="Detalle por sucursal">{e.sucursales.length === 0 ? <p className="text-sm text-stone-600">Sin actividad en estas fechas</p> : <ul className="divide-y divide-crema">{e.sucursales.map((s) => <li key={s.id} className="py-4"><div className="flex justify-between gap-3 text-lg font-semibold"><span>{s.nombre}</span><span className="tabular-nums">{pesos(s.monto)}</span></div>
        <p className="text-sm text-stone-600">{s.checkins} entradas · {s.demos} demos · {s.ventas} ventas · {pct(s.ventas, s.demos)} de conversión</p>
        <ol className="mt-2 space-y-1 text-sm">{s.top.map((t, i) => <li key={t.nombre} className="flex justify-between gap-3"><span>{i + 1}. {t.nombre} <span className="text-stone-600">{t.demos} demos</span></span><span className="tabular-nums">{pesos(t.monto)}</span></li>)}</ol></li>)}</ul>}</Tarjeta>}

      {v === "asesores" && e && <Tarjeta titulo="Asesores">{e.asesores.length === 0 ? <p className="text-sm text-stone-600">Sin actividad en estas fechas</p> : <><div className="overflow-x-auto"><table className="w-full text-sm tabular-nums"><thead><tr className="text-stone-600"><th className="py-2 text-left font-medium">Asesor</th>{["Demos", "Vendido", "Ventas", "Conv.", "Ticket", "2º ticket", "Seguidas"].map((t) => <th key={t} className={th}>{t}</th>)}</tr></thead>
        <tbody>{e.asesores.map((a, i) => <Fragment key={a.id}><tr className="border-t border-crema"><td className="whitespace-nowrap py-2.5 text-left"><button aria-expanded={abierto === a.id} className="py-1 font-medium underline decoration-linea underline-offset-4" onClick={() => setAbierto(abierto === a.id ? null : a.id)}>{i + 1}. {a.nombre}</button></td><td className={td}>{a.demos}</td><td className={`${td} font-semibold`}>{pesos(a.monto)}</td><td className={td}>{a.ventas}</td><td className={td}>{pct(a.ventas, a.demos)}</td><td className={td}>{a.ventas ? pesos(a.monto / a.ventas) : "—"}</td><td className={td}>{pct(a.segundo_si, a.segundo_si + a.segundo_no)}</td><td className={`${td} ${a.seguidas ? "font-semibold text-[#7a2e22]" : ""}`}>{a.seguidas}</td></tr>
          {abierto === a.id && <tr><td colSpan={8} className="bg-marfil p-4"><div className="sticky left-4 max-w-[min(100%,calc(100vw-8rem))] space-y-3"><p>{a.nivel} · {a.dias} días con entrada · {a.nuevos} clientes nuevos · {a.telefonos} teléfonos{a.vencidos ? `, ${a.vencidos} sin escribirles` : ""}{a.motivo ? ` · Razón más común: ${a.motivo}` : ""}</p>
            <ul className="space-y-1">{a.sucursales.map((s) => <li key={s.nombre} className="flex justify-between gap-3"><span>{s.nombre}: {s.demos} demos, {s.ventas} ventas</span><span>{pesos(s.monto)}</span></li>)}</ul><Btn tipo="secundario" onClick={() => verDemos({ usuario: a.id })}>Ver sus demos y comentarios</Btn></div></td></tr>}</Fragment>)}</tbody></table></div>
        <p className="mt-3 text-xs text-stone-600">Seguidas: demos registradas a menos de un minuto de la anterior. Pueden ser capturas hechas al final y no en el momento.</p></>}</Tarjeta>}

      {v === "demos" && e && desde <= hasta && <Demos base={{ desde, hasta, ubic: ubic || "" }} f={f} setF={setF} asesores={e.asesores} cat={cat} />}
      {v === "hoy" && <EnPiso admin={admin} sucs={sucs} />}
      {v === "ajustes" && admin && <Ajustes sucs={sucs} />}
    </div>
  );
}

function Demos({ base, f, setF, asesores, cat }: { base: { desde: string; hasta: string; ubic: number | string }; f: Filtro; setF: (f: Filtro) => void; asesores: Ase[]; cat: Catalogo | null }) {
  const [r, setR] = useState<{ total: number; filas: Demo[] } | null>(null); const [err, setErr] = useState(""); const [lim, setLim] = useState(50); const { desde, hasta, ubic } = base;
  useEffect(() => { let vivo = true; const t = setTimeout(() => supabase.rpc("crm_piso_demos", { p: { desde, hasta, ubic, ...f, limite: lim } }).then(({ data, error }) => { if (!vivo) return; if (error) setErr(errorTexto(error)); else { setErr(""); setR(data as { total: number; filas: Demo[] }); } }), 250); return () => { vivo = false; clearTimeout(t); }; }, [desde, hasta, ubic, f, lim]);
  const S = (k: keyof Filtro, t: string, l: (readonly [string, string])[]) => <select aria-label={t} className={`${inputBase} min-w-0`} value={f[k]} onChange={(x) => { setLim(50); setF({ ...f, [k]: x.target.value }); }}><option value="">{t}</option>{l.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>;
  const compartir = async (d: Demo) => { const t = [`${d.asesor}, ${d.sucursal}`, diaHora(d.fecha), d.productos.join(", "), d.compro ? `Venta de ${pesos(d.monto)}` : `No compró: ${d.motivo || "sin razón"}`, [d.nombre, d.telefono].filter(Boolean).join(", "), d.nota].filter(Boolean).join("\n");
    if (navigator.share) { try { await navigator.share({ text: t }); } catch {} } else window.open(`https://wa.me/?text=${encodeURIComponent(t)}`, "_blank", "noopener"); };
  return <Tarjeta titulo="Demos del equipo"><div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
    {S("usuario", "Asesor", asesores.map((a) => [a.id, a.nombre] as const))}{S("producto", "Producto", (cat?.productos || []).map((x) => [x, x] as const))}{S("resultado", "Resultado", [["venta", "Con venta"], ["sin", "Sin venta"]])}{S("motivo", "Motivo", [...new Set([...(cat?.motivos || []), ...(cat?.motivos_segundo || [])])].map((x) => [x, x] as const))}</div>
    <div className="flex gap-2"><input type="search" aria-label="Buscar" placeholder="Buscar asesor, cliente o comentario" className={inputCls} value={f.texto} onChange={(x) => { setLim(50); setF({ ...f, texto: x.target.value }); }} />{Object.values(f).some(Boolean) && <Btn tipo="secundario" onClick={() => setF(SIN)}>Limpiar</Btn>}</div>
    {err && <div className="mt-3"><Aviso tipo="error">{err}</Aviso></div>}
    {r && <><p className="mt-4 text-sm text-stone-600">{r.total} {r.total === 1 ? "demo" : "demos"}</p><ul className="divide-y divide-crema">{r.filas.map((d, i) => <FilaDemo key={`${d.ref}-${d.asesor}-${i}`} d={d} extra={`${d.asesor} · ${d.sucursal} · ${diaHora(d.fecha)}`} accion={<button className="py-1 text-sm text-oro-oscuro underline" onClick={() => compartir(d)}>Compartir</button>} />)}</ul>{r.total > r.filas.length && <button className="w-full py-3 text-sm text-oro-oscuro underline" onClick={() => setLim(lim + 100)}>Ver más</button>}</>}</Tarjeta>;
}

function EnPiso({ admin, sucs }: { admin: boolean; sucs: { id: number; nombre: string }[] }) {
  const [d, setD] = useState<{ misiones: Misiones; personas: Persona[] } | null>(null); const [err, setErr] = useState(""); const [txt, setTxt] = useState(""); const [a, setA] = useState(0); const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null); const [ocupado, setOcupado] = useState(false);
  const [ahora, setAhora] = useState(() => Date.now());
  const cargar = useCallback(() => supabase.rpc("crm_piso_hoy").then(({ data, error }) => { setAhora(Date.now()); if (error) setErr(errorTexto(error)); else { setErr(""); setD(data as { misiones: Misiones; personas: Persona[] }); } }), []);
  useEffect(() => { cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t); }, [cargar]);
  const enviar = async () => { setOcupado(true); setMsg(null); try { const { data } = await supabase.auth.getSession();
    const r = await (await fetch("/api/notificar", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify({ tipo: "aviso_piso", texto: txt, ubic: a || null }) })).json();
    if (r.error) throw new Error(r.error); setMsg(r.enviados ? { t: "ok", m: `Aviso enviado a ${r.enviados} ${r.enviados === 1 ? "dispositivo" : "dispositivos"}` } : { t: "error", m: "Nadie de ese grupo tiene activados los avisos. Se activan en Piso, Perfil, Activar avisos." }); if (r.enviados) setTxt(""); } catch (x) { setMsg({ t: "error", m: (x as Error).message }); } setOcupado(false); };
  if (err) return <Aviso tipo="error">{err}</Aviso>; if (!d) return <p className="py-10 text-center text-stone-600">Cargando…</p>;
  const m = d.misiones; const act = d.personas.filter((p) => p.inicio && !p.fin); const comen = act.filter((p) => p.comida_inicio); const rep = act.filter((p) => p.reporte); const cumple = (v: number, t: number) => (v >= t ? "font-semibold text-emerald-800" : "");
  const estado = (p: Persona) => p.descanso ? "Descanso" : !p.inicio ? "Sin entrada" : p.fin ? `Terminó ${hora(p.fin)}` : p.comida_inicio ? "En comida" : `${p.turno}, ${hora(p.inicio)}`;
  return <>
    <Tarjeta><div className="grid grid-cols-3 gap-4"><Dato t="En piso" v={act.length - comen.length} /><Dato t="Comiendo" v={comen.length} /><Dato t="Descansan" v={d.personas.filter((p) => p.descanso).length} /></div>
      {!!comen.length && <ul className="mt-4 space-y-1 border-t border-crema pt-3 text-sm">{comen.map((p) => <li key={p.id} className="flex justify-between gap-3"><span><b>{p.nombre}</b> está comiendo · {p.sucursal}</span><span>{duracion(Math.max(0, Math.round((ahora - new Date(p.comida_inicio!).getTime()) / 60000)))}</span></li>)}</ul>}
      {!!rep.length && <ul className="mt-4 space-y-1 border-t border-crema pt-3 text-sm text-[#7a2e22]">{rep.map((p) => <li key={p.id}><b>{p.nombre}</b> reporta plaza incorrecta ({p.sucursal}): {p.reporte}</li>)}</ul>}</Tarjeta>
    <Tarjeta titulo="Misiones del equipo">{d.personas.length === 0 ? <p className="text-sm text-stone-600">Nadie ha marcado entrada esta semana.</p> : <ul className="divide-y divide-crema">{d.personas.map((p) => <li key={p.id} className="grid gap-2 py-3 md:grid-cols-[1fr_1.6fr] md:items-center"><div className="text-sm"><b>{p.nombre}</b><span className="block text-stone-600">{[p.sucursal, estado(p)].filter(Boolean).join(" · ")}</span></div>
      <dl className="grid grid-cols-[1fr_1fr_1fr_1.6fr] gap-2 text-sm tabular-nums">{([["Demos", p.demos, m.demos], ["Ventas", p.ventas, m.ventas], ["Nuevos", p.nuevos, m.nuevos]] as const).map(([t, x, y]) => <div key={t}><dt className="text-xs text-stone-600">{t}</dt><dd className={cumple(x, y)}>{x} de {y}</dd></div>)}<div><dt className="text-xs text-stone-600">Semana</dt><dd className={cumple(p.semana, p.meta.mes / 4)}>{pesos(p.semana)}<span className="block text-xs font-normal text-stone-600">de {pesos(p.meta.mes / 4)}</span></dd></div></dl></li>)}</ul>}</Tarjeta>
    {admin && <Tarjeta titulo="Enviar aviso al equipo"><div className="space-y-3"><select aria-label="Para quién" className={inputBase} value={a} onChange={(x) => setA(Number(x.target.value))}><option value={0}>Todo el equipo</option>{sucs.map((s) => <option key={s.id} value={s.id}>Quien trabaja hoy en {s.nombre}</option>)}</select><textarea aria-label="Aviso" rows={2} maxLength={200} className={inputCls} value={txt} onChange={(x) => setTxt(x.target.value)} />{msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}<Btn disabled={ocupado || !txt.trim()} onClick={enviar}>Enviar aviso</Btn></div></Tarjeta>}</>;
}

type Niveles = Record<"islas" | "tiendas", Record<string, { demos: number; mes: number }>>;
function Ajustes({ sucs }: { sucs: { id: number; nombre: string }[] }) {
  const [n, setN] = useState<Niveles | null>(null); const [c, setC] = useState<Record<keyof Catalogo, string> | null>(null); const [m, setM] = useState<Misiones | null>(null); const [caja, setCaja] = useState<number[]>([]); const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const cargar = useCallback(async () => { const { data, error } = await supabase.from("config").select("clave,valor").in("clave", ["piso_metas_nivel", "piso_catalogo", "metas_piso"]); if (error) return setMsg({ t: "error", m: errorTexto(error) });
    for (const r of data || []) { if (r.clave === "piso_metas_nivel") setN(r.valor); if (r.clave === "metas_piso") setM(r.valor); if (r.clave === "piso_catalogo") setC({ productos: r.valor.productos.join("\n"), motivos: r.valor.motivos.join("\n"), motivos_segundo: r.valor.motivos_segundo.join("\n") }); }
    const u = await supabase.from("ubicaciones").select("id,caja_desde"); setCaja((u.data || []).filter((x) => x.caja_desde).map((x) => x.id)); }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const guardar = async (clave: string, valor: unknown, t: string) => { const { error } = await supabase.from("config").upsert({ clave, valor }); setMsg(error ? { t: "error", m: errorTexto(error) } : { t: "ok", m: t }); if (!error) cargar(); };
  const num = (x: string) => Number(x.replace(/\D/g, "")); const lista = (t: string) => [...new Set(t.split("\n").map((x) => x.trim()).filter(Boolean))];
  if (!n || !c || !m) return msg ? <Aviso tipo={msg.t}>{msg.m}</Aviso> : <p className="py-10 text-center text-stone-600">Cargando…</p>;
  return <>{msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
    <Tarjeta titulo="Metas por nivel"><div className="grid gap-6 md:grid-cols-2">{(["islas", "tiendas"] as const).map((t) => <div key={t}><h3 className="mb-2 font-semibold">{t === "islas" ? "Islas" : "Tiendas"}</h3><div className="grid grid-cols-[3rem_1fr_1.6fr] items-center gap-2 text-sm"><span /><span className="text-stone-600">Demos al día</span><span className="text-stone-600">Venta al mes</span>
      {["N1", "N2", "N3", "N4", "N5"].map((k) => <Fragment key={k}><b>{k}</b>{(["demos", "mes"] as const).map((q) => <input key={q} aria-label={`${t} ${k} ${q === "demos" ? "demos al día" : "venta al mes"}`} inputMode="numeric" className={`${inputCls} min-w-0 tabular-nums`} value={q === "mes" ? n[t][k][q].toLocaleString("es-MX") : n[t][k][q]} onChange={(x) => setN({ ...n, [t]: { ...n[t], [k]: { ...n[t][k], [q]: num(x.target.value) } } })} />)}</Fragment>)}</div></div>)}</div>
      <p className="my-3 text-sm text-stone-600">La meta semanal es la del mes entre 4.</p><Btn onClick={() => guardar("piso_metas_nivel", n, "Metas guardadas")}>Guardar metas</Btn></Tarjeta>
    <Tarjeta titulo="Misiones"><div className="mb-3 grid gap-3 sm:grid-cols-3">{([["demos", "Demos al día"], ["ventas", "Ventas al día"], ["nuevos", "Clientes nuevos a la semana"]] as const).map(([k, t]) => <Campo key={k} label={t}><input inputMode="numeric" className={inputCls} value={m[k]} onChange={(x) => setM({ ...m, [k]: num(x.target.value) })} /></Campo>)}</div><Btn onClick={() => guardar("metas_piso", m, "Misiones guardadas")}>Guardar misiones</Btn></Tarjeta>
    <Tarjeta titulo="Productos y razones"><p className="mb-3 text-sm text-stone-600">Una opción por renglón.</p><div className="mb-3 grid gap-3 md:grid-cols-3">{([["productos", "Productos"], ["motivos", "Por qué no compró"], ["motivos_segundo", "Por qué no hubo segundo ticket"]] as const).map(([k, t]) => <Campo key={k} label={t}><textarea rows={8} className={inputCls} value={c[k]} onChange={(x) => setC({ ...c, [k]: x.target.value })} /></Campo>)}</div>
      <Btn disabled={!lista(c.productos).length || !lista(c.motivos).length || !lista(c.motivos_segundo).length} onClick={() => guardar("piso_catalogo", { productos: lista(c.productos), motivos: lista(c.motivos), motivos_segundo: lista(c.motivos_segundo) }, "Listas guardadas")}>Guardar listas</Btn></Tarjeta>
    <Tarjeta titulo="Sucursales que ya venden en esta caja"><p className="mb-2 max-w-prose text-sm text-stone-600">Al activarla, desde ese día el monto llega de la caja y el asesor solo completa producto y segundo ticket. Déjala apagada mientras la sucursal venda en MasterPOS.</p>
      <ul className="grid gap-1 sm:grid-cols-2">{sucs.map((u) => <li key={u.id}><label className="flex items-center gap-3 py-2"><input type="checkbox" className="h-5 w-5" checked={caja.includes(u.id)} onChange={async (x) => { const { error } = await supabase.rpc("crm_caja_sucursal", { p_ubic: u.id, p_activa: x.target.checked }); setMsg(error ? { t: "error", m: errorTexto(error) } : { t: "ok", m: "Sucursal actualizada" }); cargar(); }} />{u.nombre}</label></li>)}</ul></Tarjeta></>;
}
