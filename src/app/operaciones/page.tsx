"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { $, errorTexto, hoyMX } from "@/lib/fmt";
import { Tarjeta, Aviso, Btn, inputCls } from "@/components/ui";

// Tablero de Operaciones: la vista de cada mañana para Joseph (y administración)
type Metas = { minima: number | null; meta1: number | null; meta2: number | null; meta3: number | null };
type Dia = { dia: string; venta: number | null; venta_ant: number; venta_anio: number };
type Suc = { id: number; nombre: string; tipo: string; pod: string | null; venta: number; venta_ant: number; minimo_a_hoy: number | null; minimo_semana: number | null;
  avance: number | null; tickets: number; ticket_promedio: number | null; apartados: number; apartados_saldo: number | null; apartados_vencidos: number | null; apartados_30: number | null };
type Pod = { id: number; nombre: string; gerente_id: string | null; gerente: string | null; sucursales: { id: number; nombre: string }[]; asesores: { id: string; nombre: string }[];
  venta: number; minimo_a_hoy: number | null; sin_registro: number; en_riesgo: number };
type Ase = { id: string; nombre: string; nivel: string; sucursal: string | null; pod: string | null; venta: number; meta: number; esperado: number; demos: number; con_venta: number;
  conversion: number | null; ticket: number | null; dias: number; dias_sin_registro: number; retardos: number; horas: number | null; pendientes: number; riesgo_venta: boolean; riesgo_registro: boolean };
type Cierre = { sucursal: string; fecha: string; cerrado: string; cerro: string | null; diferencia: number; automatico: boolean; faltantes: number };
type Nota = { fecha: string; tipo: string; sucursal: string | null; quien: string | null; texto: string };
type Tablero = { semana: string; corte: string; hoy: string; dias_transcurridos: number; parte_normal: number; metas: Metas; es_admin: boolean;
  empresa: { venta: number; venta_ant: number; venta_ant_total: number; venta_anio: number; venta_anio_total: number; proyeccion: number | null; dias: Dia[] };
  sucursales: Suc[]; pods: Pod[]; asesores: Ase[]; cierres: Cierre[]; notas: Nota[] };

const NOMBRES: [keyof Metas, string][] = [["minima", "Venta mínima"], ["meta1", "Meta 1"], ["meta2", "Meta 2"], ["meta3", "Meta 3"]];
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const lunesDe = (d: string) => { const x = new Date(d + "T12:00:00"); const w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return x.toLocaleDateString("en-CA"); };
const sumar = (d: string, n: number) => { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA"); };
const corta = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b - 1) * 100) : null);
const Var = ({ v }: { v: number | null }) => v === null ? <span className="text-stone-400">—</span> :
  <span className={v >= 0 ? "text-[#2f6b3a]" : "text-[#7a2e22]"}>{v >= 0 ? "▲" : "▼"} {Math.abs(v)}%</span>;
const semaforo = (a: number | null) => a === null ? "bg-stone-300" : a >= 100 ? "bg-[#2f6b3a]" : a >= 80 ? "bg-[#c9a227]" : "bg-[#a33a2b]";

export default function Operaciones() {
  const { ubicaciones } = useSesion();
  const [semana, setSemana] = useState(lunesDe(hoyMX()));
  const [t, setT] = useState<Tablero | null>(null);
  const [error, setError] = useState("");
  const [soloRiesgo, setSoloRiesgo] = useState(false);
  const [editPod, setEditPod] = useState<Partial<Pod> & { suc?: number[]; ase?: string[] } | null>(null);
  const [gente, setGente] = useState<{ id: string; nombre: string; rol: string }[]>([]);
  const [metasEdit, setMetasEdit] = useState<Metas | null>(null);
  const [msg, setMsg] = useState("");

  const cargar = useCallback(async () => {
    setError("");
    const { data, error } = await supabase.rpc("tablero_operaciones", { p_semana: semana });
    if (error) { setError(errorTexto(error)); return; }
    setT(data as Tablero);
  }, [semana]);
  useEffect(() => { setT(null); cargar(); }, [cargar]);
  useEffect(() => {
    supabase.from("usuarios").select("id,nombre,rol").eq("activo", true).in("rol", ["asesor", "gerente"]).order("nombre")
      .then(({ data }) => setGente((data as { id: string; nombre: string; rol: string }[]) || []));
  }, []);

  const e = t?.empresa;
  const refs = useMemo(() => NOMBRES.map(([k, n]) => ({ k, n, v: t?.metas?.[k] ?? null })).filter((r) => r.v), [t]);
  const tope = Math.max(...refs.map((r) => Number(r.v)), e?.venta || 0, e?.proyeccion || 0, 1) * 1.05;
  const restantes = t ? Math.max(7 - t.dias_transcurridos, 0) : 0;
  const asesores = (t?.asesores || []).filter((a) => !soloRiesgo || a.riesgo_venta || a.riesgo_registro);

  const guardarPod = async () => {
    if (!editPod) return;
    const { error } = await supabase.rpc("guardar_pod", { p: { id: editPod.id ?? null, nombre: editPod.nombre, gerente_id: editPod.gerente_id || null, sucursales: editPod.suc || [], asesores: editPod.ase || [] } });
    if (error) return setMsg(errorTexto(error));
    setEditPod(null); setMsg("Pod guardado."); cargar();
  };
  const borrarPod = async (id: number) => {
    if (!confirm("¿Borrar este pod? Sus sucursales y asesores quedan sin pod.")) return;
    const { error } = await supabase.rpc("borrar_pod", { p_id: id });
    if (error) return setMsg(errorTexto(error));
    setEditPod(null); cargar();
  };
  const guardarMetas = async () => {
    const { error } = await supabase.rpc("fijar_metas_empresa", { p: metasEdit });
    if (error) return setMsg(errorTexto(error));
    setMetasEdit(null); setMsg("Metas guardadas."); cargar();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-serif text-4xl">Tablero de Operaciones</h1>
          <p className="text-sm text-stone-500">Semana del {corta(semana)} al {corta(sumar(semana, 6))}{t && t.corte < sumar(semana, 6) ? ` · al ${corta(t.corte)}` : ""}</p></div>
        <div className="flex items-center gap-2">
          <Btn tipo="secundario" onClick={() => setSemana(sumar(semana, -7))}>‹ Semana anterior</Btn>
          <Btn tipo="secundario" onClick={() => setSemana(sumar(semana, 7))} disabled={sumar(semana, 7) > hoyMX()}>Siguiente ›</Btn>
        </div>
      </div>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {msg && <Aviso tipo="ok">{msg}</Aviso>}
      {!t && !error && <p className="text-sm text-stone-500">Cargando…</p>}

      {t && e && (<>
        {/* 1. Venta de la empresa */}
        <Tarjeta titulo="Venta de la empresa" accion={t.es_admin && !metasEdit ? <button className="text-sm text-stone-500 underline" onClick={() => setMetasEdit({ ...t.metas })}>Cambiar metas</button> : undefined}>
          {metasEdit && (
            <div className="mb-4 grid gap-2 rounded-xl bg-crema p-3 sm:grid-cols-5 sm:items-end">
              {NOMBRES.map(([k, n]) => <label key={k} className="text-xs text-stone-500">{n} (semana, con IVA)
                <input className={inputCls} inputMode="numeric" value={metasEdit[k] ?? ""} onChange={(ev) => setMetasEdit({ ...metasEdit, [k]: ev.target.value === "" ? null : Number(ev.target.value.replace(/\D/g, "")) })} /></label>)}
              <div className="flex gap-2"><Btn onClick={guardarMetas}>Guardar</Btn><Btn tipo="secundario" onClick={() => setMetasEdit(null)}>Cancelar</Btn></div>
            </div>)}
          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <div>
              <div className="font-serif text-5xl">{$(e.venta)}</div>
              <div className="mt-1 text-sm text-stone-500">cobrado en la semana · {t.dias_transcurridos} de 7 días</div>
              <div className="relative mt-6 h-5 rounded-full bg-stone-100">
                <div className="h-5 rounded-full bg-oro" style={{ width: `${Math.min(e.venta / tope * 100, 100)}%` }} />
                {e.proyeccion && t.dias_transcurridos < 7 && <div className="absolute top-0 h-5 border-r-2 border-dashed border-stone-500" style={{ left: `${Math.min(e.proyeccion / tope * 100, 100)}%` }} title="Proyección" />}
                {refs.map((r) => <div key={r.k} className="absolute -top-1 h-7 w-0.5 bg-carbon" style={{ left: `${Number(r.v) / tope * 100}%` }}>
                  <span className="absolute top-8 -translate-x-1/2 whitespace-nowrap text-[11px] text-stone-600">{r.n}</span></div>)}
              </div>
              <div className="mt-10 grid gap-2 sm:grid-cols-2">
                {refs.map((r) => { const falta = Number(r.v) - e.venta; return (
                  <div key={r.k} className="rounded-xl border border-linea p-3">
                    <div className="text-xs uppercase tracking-wide text-stone-500">{r.n} · {$(Number(r.v))}</div>
                    {falta <= 0 ? <div className="font-medium text-[#2f6b3a]">¡Alcanzada! +{$(-falta)}</div> :
                      <div>Faltan <b>{$(falta)}</b>{restantes > 0 ? <> · <b>{$(falta / restantes)}</b> por día</> : " · semana cerrada"}</div>}
                  </div>); })}
              </div>
            </div>
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-linea p-3"><div className="text-xs uppercase tracking-wide text-stone-500">Vs semana anterior</div>
                  <div className="font-serif text-2xl">{$(e.venta_ant)}</div><div className="text-sm">mismos días · <Var v={pct(e.venta, e.venta_ant)} /></div></div>
                <div className="rounded-xl border border-linea p-3"><div className="text-xs uppercase tracking-wide text-stone-500">Vs mismo periodo {Number(semana.slice(0, 4)) - (semana.slice(5) >= "12-29" ? 0 : 1)}</div>
                  <div className="font-serif text-2xl">{$(e.venta_anio)}</div><div className="text-sm">mismos días · <Var v={pct(e.venta, e.venta_anio)} /></div></div>
              </div>
              {t.dias_transcurridos < 7 && e.proyeccion !== null && (
                <div className="rounded-xl bg-crema p-3 text-sm"><div className="text-xs uppercase tracking-wide text-stone-500">Proyección de cierre de semana</div>
                  <div className="font-serif text-2xl">{$(e.proyeccion)}</div>
                  <p className="text-xs text-stone-500">Normalmente a estas alturas se lleva el {Math.round(t.parte_normal * 100)}% de la venta de la semana (promedio de las últimas 8). Es una guía: una plaza llena o un mal fin de semana la mueven mucho.</p></div>)}
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-stone-500"><tr><th className="py-1">Día</th><th className="text-right">Esta semana</th><th className="text-right">Anterior</th><th className="text-right">Año pasado</th></tr></thead>
                <tbody>{e.dias.map((d, i) => <tr key={d.dia} className="border-t border-linea">
                  <td className="py-1">{DIAS[i]} {corta(d.dia)}</td>
                  <td className="text-right font-medium">{d.venta === null ? "—" : $(d.venta)}</td>
                  <td className="text-right text-stone-500">{$(d.venta_ant)}</td><td className="text-right text-stone-500">{$(d.venta_anio)}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        </Tarjeta>

        {/* 2. Sucursales */}
        <Tarjeta titulo="Sucursales y centros comerciales">
          <p className="mb-2 text-xs text-stone-500">Mínimo a hoy = la meta del mes de cada sucursal repartida en los días que van de la semana. Rojo: debajo del 80% · Amarillo: 80–99% · Verde: 100% o más.</p>
          <ul className="divide-y divide-linea sm:hidden">{t.sucursales.map((s) => <li key={s.id} className="py-3">
            <div className="flex items-center gap-2"><span className={`h-3 w-3 shrink-0 rounded-full ${semaforo(s.avance)}`} /><b className="font-medium">{s.nombre}</b><b className="ml-auto">{$(s.venta)}</b></div>
            <div className="mt-1 flex justify-between text-sm text-stone-500"><span>{s.avance === null ? "Sin meta" : `${s.avance}% de ${$(s.minimo_a_hoy || 0)}`}</span><Var v={pct(s.venta, s.venta_ant)} /></div>
            <div className="text-sm text-stone-500">{s.tickets} tickets{s.ticket_promedio ? ` de ${$(s.ticket_promedio)}` : ""}{s.apartados_saldo ? ` · Por cobrar ${$(s.apartados_saldo)}` : ""}</div>
            {(s.apartados_vencidos || 0) + (s.apartados_30 || 0) > 0 && <div className="text-sm text-[#a33a2b]">Apartados: {s.apartados_vencidos || 0} vencidos, {s.apartados_30 || 0} de más de 30 días</div>}
          </li>)}</ul>
          <div className="hidden overflow-x-auto sm:block"><table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-stone-500"><tr><th className="p-2"></th><th className="p-2">Sucursal</th><th className="p-2 text-right">Venta</th><th className="p-2 text-right">Mínimo a hoy</th><th className="p-2 text-right">Avance</th><th className="p-2 text-right">Vs sem. ant.</th><th className="p-2 text-right">Tickets</th><th className="p-2 text-right">Ticket prom.</th><th className="p-2 text-right">Apartados nuevos</th><th className="p-2 text-right">Por cobrar</th><th className="p-2 text-right">Vencidos / +30 días</th></tr></thead>
            <tbody>{t.sucursales.map((s) => <tr key={s.id} className="border-t border-linea">
              <td className="p-2"><span className={`inline-block h-3 w-3 rounded-full ${semaforo(s.avance)}`} /></td>
              <td className="p-2">{s.nombre}{s.pod && <div className="text-xs text-stone-400">{s.pod}</div>}</td>
              <td className="p-2 text-right font-medium">{$(s.venta)}</td>
              <td className="p-2 text-right text-stone-500">{s.minimo_a_hoy ? $(s.minimo_a_hoy) : "Sin meta"}</td>
              <td className={`p-2 text-right font-medium ${s.avance !== null && s.avance < 80 ? "text-[#a33a2b]" : ""}`}>{s.avance === null ? "—" : `${s.avance}%`}</td>
              <td className="p-2 text-right"><Var v={pct(s.venta, s.venta_ant)} /></td>
              <td className="p-2 text-right">{s.tickets}</td>
              <td className="p-2 text-right">{s.ticket_promedio ? $(s.ticket_promedio) : "—"}</td>
              <td className="p-2 text-right">{s.apartados}</td>
              <td className="p-2 text-right">{s.apartados_saldo ? $(s.apartados_saldo) : "—"}</td>
              <td className="p-2 text-right">{(s.apartados_vencidos || 0) + (s.apartados_30 || 0) > 0 ? <span className="text-[#a33a2b]">{s.apartados_vencidos || 0} / {s.apartados_30 || 0}</span> : "—"}</td>
            </tr>)}</tbody>
          </table></div>
        </Tarjeta>

        {/* 3. Pods */}
        <Tarjeta titulo="Gerentes y pods" accion={!editPod ? <button className="text-sm text-stone-500 underline" onClick={() => setEditPod({ nombre: "", suc: [], ase: [] })}>+ Nuevo pod</button> : undefined}>
          {editPod && (
            <div className="mb-4 space-y-3 rounded-xl bg-crema p-4">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs text-stone-500">Nombre del pod<input className={inputCls} value={editPod.nombre || ""} onChange={(ev) => setEditPod({ ...editPod, nombre: ev.target.value })} placeholder="Ej. Pod Norte" /></label>
                <label className="text-xs text-stone-500">Gerente (le rinden cuentas sus asesores)
                  <select className={inputCls} value={editPod.gerente_id || ""} onChange={(ev) => setEditPod({ ...editPod, gerente_id: ev.target.value || null })}>
                    <option value="">Sin gerente</option>{gente.filter((g) => g.rol === "gerente").map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
                  </select></label>
              </div>
              <div><div className="mb-1 text-xs uppercase tracking-wide text-stone-500">Sucursales del pod</div>
                <div className="flex flex-wrap gap-2">{ubicaciones.filter((u) => u.tipo !== "bodega").map((u) => { const on = editPod.suc?.includes(u.id); return (
                  <button key={u.id} type="button" onClick={() => setEditPod({ ...editPod, suc: on ? editPod.suc!.filter((x) => x !== u.id) : [...(editPod.suc || []), u.id] })}
                    className={`rounded-full px-3 py-1 text-sm ring-1 ${on ? "bg-carbon text-white ring-carbon" : "bg-white ring-linea"}`}>{u.nombre}</button>); })}</div></div>
              <div><div className="mb-1 text-xs uppercase tracking-wide text-stone-500">Asesores del pod</div>
                <div className="flex flex-wrap gap-2">{gente.filter((g) => g.rol === "asesor").map((g) => { const on = editPod.ase?.includes(g.id); return (
                  <button key={g.id} type="button" onClick={() => setEditPod({ ...editPod, ase: on ? editPod.ase!.filter((x) => x !== g.id) : [...(editPod.ase || []), g.id] })}
                    className={`rounded-full px-3 py-1 text-sm ring-1 ${on ? "bg-carbon text-white ring-carbon" : "bg-white ring-linea"}`}>{g.nombre}</button>); })}</div>
                <p className="mt-1 text-xs text-stone-500">Un asesor o sucursal solo puede estar en un pod: si lo agregas aquí, sale del anterior.</p></div>
              <div className="flex gap-2"><Btn onClick={guardarPod}>Guardar pod</Btn><Btn tipo="secundario" onClick={() => setEditPod(null)}>Cancelar</Btn>
                {editPod.id && <button className="ml-auto text-sm text-[#a33a2b] underline" onClick={() => borrarPod(editPod.id!)}>Borrar pod</button>}</div>
            </div>)}
          {!t.pods.length ? <p className="text-sm text-stone-500">Todavía no hay pods. Crea uno con su gerente, sus sucursales y sus asesores para ver aquí el avance de cada gerente.</p> : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{t.pods.map((p) => { const av = p.minimo_a_hoy ? Math.round(p.venta * 100 / p.minimo_a_hoy) : null; return (
              <div key={p.id} className="rounded-xl border border-linea p-4">
                <div className="flex items-start justify-between gap-2"><div><div className="font-serif text-xl">{p.nombre}</div><div className="text-sm text-stone-500">Gerente: {p.gerente || "sin asignar"}</div></div>
                  <button className="text-xs text-stone-500 underline" onClick={() => setEditPod({ ...p, suc: p.sucursales.map((s) => s.id), ase: p.asesores.map((a) => a.id) })}>Editar</button></div>
                <div className="mt-2 flex items-center gap-2"><span className={`inline-block h-3 w-3 rounded-full ${semaforo(av)}`} /><span className="font-medium">{$(p.venta)}</span>
                  <span className="text-sm text-stone-500">{av === null ? "sin meta" : `${av}% del mínimo a hoy`}</span></div>
                <div className="mt-2 text-xs text-stone-500">{p.sucursales.map((s) => s.nombre).join(", ") || "Sin sucursales"} · {p.asesores.length} personas</div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  {p.en_riesgo > 0 && <span className="rounded-full bg-[#f6e3df] px-2 py-0.5 text-[#7a2e22]">{p.en_riesgo} debajo de su meta</span>}
                  {p.sin_registro > 0 && <span className="rounded-full bg-[#f6e3df] px-2 py-0.5 text-[#7a2e22]">{p.sin_registro} sin registro 2+ días</span>}
                  {!p.en_riesgo && !p.sin_registro && <span className="rounded-full bg-[#e3efe4] px-2 py-0.5 text-[#2f6b3a]">Equipo al corriente</span>}
                </div>
              </div>); })}</div>)}
          {t.cierres.length > 0 && (<>
            <div className="mb-1 mt-5 text-xs uppercase tracking-wide text-stone-500">Cierres con observaciones</div>
            <div className="overflow-x-auto"><table className="w-full text-sm"><tbody>{t.cierres.map((c, i) => <tr key={i} className="border-t border-linea">
              <td className="p-2">{corta(c.fecha)}</td><td className="p-2">{c.sucursal}</td><td className="p-2 text-stone-500">{c.automatico ? "Se cerró sola (nadie cerró)" : `Cerró ${c.cerro || "—"}`}</td>
              <td className="p-2">{Math.abs(c.diferencia) >= 1 && <span className="text-[#a33a2b]">Efectivo {c.diferencia > 0 ? "sobra" : "falta"} {$(Math.abs(c.diferencia))}</span>}</td>
              <td className="p-2">{c.faltantes > 0 && <span className="text-[#a33a2b]">{c.faltantes} producto(s) faltante(s) en conteo</span>}</td></tr>)}</tbody></table></div></>)}
        </Tarjeta>

        {/* 4. Asesores */}
        <Tarjeta titulo="Asesores de la semana" accion={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={soloRiesgo} onChange={(ev) => setSoloRiesgo(ev.target.checked)} /> Solo candidatos a strike</label>}>
          <p className="mb-2 text-xs text-stone-500">Candidato a strike: va debajo de lo que debería llevar de su meta semanal a hoy, o tiene 2+ días checados sin registrar demos. Retardo: entrada después de las 11:10.</p>
          <ul className="divide-y divide-linea sm:hidden">{asesores.map((a) => <li key={a.id} className="py-3">
            <div className="flex gap-2"><b className="font-medium">{a.nombre}</b><b className={`ml-auto ${a.riesgo_venta ? "text-[#a33a2b]" : ""}`}>{$(a.venta)}</b></div>
            <div className="flex justify-between gap-2 text-sm text-stone-500"><span>{[a.nivel, a.sucursal].filter(Boolean).join(" · ")}</span>{!!a.esperado && <span>debería llevar {$(a.esperado)}</span>}</div>
            <div className="text-sm text-stone-500">{a.demos} demos{a.conversion !== null ? ` · ${a.conversion}% conversión` : ""} · {a.dias} días{a.pendientes ? ` · ${a.pendientes} por escribir` : ""}</div>
            {(a.dias_sin_registro > 0 || a.retardos > 0) && <div className="text-sm text-[#a33a2b]">{[a.dias_sin_registro > 0 && `${a.dias_sin_registro} días sin registro`, a.retardos > 0 && `${a.retardos} retardos`].filter(Boolean).join(" · ")}</div>}
          </li>)}</ul>
          <div className="hidden overflow-x-auto sm:block"><table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-stone-500"><tr><th className="p-2">#</th><th className="p-2">Asesor</th><th className="p-2 text-right">Venta</th><th className="p-2 text-right">Debería llevar</th><th className="p-2 text-right">Demos</th><th className="p-2 text-right">Conversión</th><th className="p-2 text-right">Ticket</th><th className="p-2 text-right">Días</th><th className="p-2 text-right">Sin registro</th><th className="p-2 text-right">Retardos</th><th className="p-2 text-right">Horas</th><th className="p-2 text-right">Clientes por escribir</th></tr></thead>
            <tbody>{asesores.map((a, i) => <tr key={a.id} className={`border-t border-linea ${a.riesgo_venta || a.riesgo_registro ? "bg-[#fbf1ef]" : ""}`}>
              <td className="p-2 text-stone-400">{i + 1}</td>
              <td className="p-2">{a.nombre} <span className="text-xs text-stone-400">{a.nivel}</span><div className="text-xs text-stone-400">{[a.sucursal, a.pod].filter(Boolean).join(" · ")}</div></td>
              <td className={`p-2 text-right font-medium ${a.riesgo_venta ? "text-[#a33a2b]" : ""}`}>{$(a.venta)}</td>
              <td className="p-2 text-right text-stone-500">{a.esperado ? $(a.esperado) : "—"}</td>
              <td className="p-2 text-right">{a.demos}</td>
              <td className="p-2 text-right">{a.conversion === null ? "—" : `${a.conversion}%`}</td>
              <td className="p-2 text-right">{a.ticket ? $(a.ticket) : "—"}</td>
              <td className="p-2 text-right">{a.dias}</td>
              <td className={`p-2 text-right ${a.riesgo_registro ? "font-medium text-[#a33a2b]" : ""}`}>{a.dias_sin_registro || "—"}</td>
              <td className={`p-2 text-right ${a.retardos ? "text-[#a33a2b]" : ""}`}>{a.retardos || "—"}</td>
              <td className="p-2 text-right">{a.horas ?? "—"}</td>
              <td className="p-2 text-right">{a.pendientes || "—"}</td>
            </tr>)}</tbody>
          </table></div>
          {!asesores.length && <p className="p-2 text-sm text-stone-500">{soloRiesgo ? "Nadie en riesgo esta semana." : "Sin actividad de asesores en esta semana."}</p>}
        </Tarjeta>

        {/* 5. Notas del equipo */}
        <Tarjeta titulo="Notas del equipo">
          <p className="mb-2 text-xs text-stone-500">Todo lo que el equipo escribe en la semana: notas de apertura y cierre, comentarios del conteo, notas de demostraciones y reportes de jornada.</p>
          {!t.notas.length ? <p className="text-sm text-stone-500">Sin notas esta semana.</p> : (
            <ul className="divide-y divide-linea text-sm">{t.notas.map((n, i) => <li key={i} className="py-2">
              <div className="text-xs text-stone-500">{n.fecha ? new Date(n.fecha).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : ""} · {n.tipo} · {n.sucursal || "—"} · {n.quien || "—"}</div>
              <div>“{n.texto}”</div></li>)}</ul>)}
        </Tarjeta>
      </>)}
    </div>
  );
}
