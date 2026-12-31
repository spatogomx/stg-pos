"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { Aviso, Tarjeta } from "@/components/ui";
import { $, errorTexto, hoyMX } from "@/lib/fmt";
import { fechaCorta, sumarDias } from "@/lib/fechas";
import { ETAPAS, INICIO, clave, etapaDe, type Datos, type Sobre } from "./tipos";
import { Mover } from "./Mover";

const mesDe = (d: string) => d.slice(0, 7) + "-01";
const otroMes = (m: string, n: number) => mesDe(sumarDias(m, n > 0 ? 32 : -1));
const dias = (d: string) => Math.round((Date.parse(hoyMX()) - Date.parse(d)) / 864e5);

export default function Retiros() {
  const { usuario } = useSesion();
  const tope = hoyMX() < INICIO ? INICIO : hoyMX();
  const [mes, setMes] = useState(mesDe(tope)); const [datos, setDatos] = useState<Datos | null>(null);
  const [sel, setSel] = useState<string[]>([]); const [error, setError] = useState(""); const [ok, setOk] = useState("");
  const admin = usuario?.rol === "admin";
  const cargar = useCallback(async () => {
    if (!admin) return;
    const { data, error } = await supabase.rpc("retiros_mes", { p_mes: mes });
    if (error) return setError(error.code === "PGRST202" ? "Falta instalar la bitácora en Supabase (SQL 75)." : errorTexto(error));
    setError(""); setDatos(data as Datos);
  }, [mes, admin]);
  useEffect(() => { cargar(); }, [cargar]);

  const mapa = useMemo(() => new Map((datos?.sobres || []).map((s) => [clave(s.dia, s.ubicacion_id), s])), [datos]);
  const filas = useMemo(() => { const r: string[] = []; for (let d = mes; mesDe(d) === mes && d <= tope; d = sumarDias(d, 1)) r.push(d); return r; }, [mes, tope]);
  const falta = datos?.pendientes || [], suma = (a: Sobre[]) => a.reduce((s, x) => s + Number(x.monto || 0), 0);
  const quienes = [...new Set(falta.filter((s) => s.estado === "retirado").map((s) => s.por || "Sin nombre"))];
  const recibidos = (datos?.sobres || []).filter((s) => s.estado === "recibido"), robos = (datos?.sobres || []).filter((s) => s.estado === "robo");
  const dif = recibidos.reduce((a, s) => (s.recibido === null ? a : a + Number(s.recibido) - Number(s.monto || 0)), 0);
  const prueba = mes < "2027-01-01", porDia = prueba ? datos?.efectivo_dia || {} : {};
  const enSuc = falta.filter((s) => s.estado !== "retirado");
  const ruta = (datos?.sucursales || []).map((u) => ({ ...u, s: enSuc.filter((x) => x.ubicacion_id === u.id) })).filter((u) => u.s.length).sort((a, b) => (a.s[0].dia < b.s[0].dia ? -1 : a.s[0].dia > b.s[0].dia ? 1 : suma(b.s) - suma(a.s)));

  if (!usuario) return null;
  if (!admin) return <Aviso tipo="error">Solo administración puede ver esta pantalla.</Aviso>;
  const vacio = (dia: string, u: number): Sobre => ({ dia, ubicacion_id: u, cerrado: false, automatico: false, monto_pos: null, monto_manual: null, monto: null, divisas: null, estado: "en_sucursal", por: null, recibido: null, nota: null, hay_sobre: false });
  const todos = new Map([...falta.map((s) => [clave(s.dia, s.ubicacion_id), s] as const), ...mapa]);
  const elegidos = sel.map((k) => { const [d, u] = k.split("|"); return todos.get(k) || vacio(d, Number(u)); });
  const tocar = (k: string) => { setOk(""); setSel((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k])); };
  const varios = (l: Sobre[]) => { setOk(""); const ks = l.map((s) => clave(s.dia, s.ubicacion_id)); setSel((a) => (ks.length && ks.every((k) => a.includes(k)) ? a.filter((k) => !ks.includes(k)) : [...new Set([...a, ...ks])])); };
  const delMes = (f: (s: Sobre) => boolean) => (datos?.sobres || []).filter((s) => s.hay_sobre && !["recibido", "robo"].includes(s.estado) && f(s));
  const Dato = ({ t, v, n, color }: { t: string; v: number; n: string; color: string }) => (
    <div className="rounded-2xl border border-linea bg-white p-4"><div className="flex items-center gap-2 text-sm text-stone-600"><i className={`h-3 w-3 rounded-full ${color}`} />{t}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{$(v)}</div><div className="text-xs text-stone-500">{n}</div></div>);
  const n = (k: number) => `${k} ${k === 1 ? "sobre" : "sobres"}`;

  return (
    <div className={`space-y-4 ${sel.length ? "pb-80" : ""}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-serif text-4xl">Bitácora de retiros</h1><p className="text-sm text-stone-500">Los montos llegan solos del cierre de cada sucursal. Toca uno o varios sobres para cambiar su etapa.</p></div>
        <div className="flex items-center gap-1 rounded-xl border border-linea bg-white p-1">
          <button aria-label="Mes anterior" disabled={mes <= INICIO} onClick={() => { setSel([]); setMes(otroMes(mes, -1)); }} className="px-3 py-1.5 disabled:opacity-25">‹</button>
          <b className="w-36 text-center text-sm first-letter:uppercase inline-block">{new Date(mes + "T12:00:00").toLocaleDateString("es-MX", { month: "long", year: "numeric" })}</b>
          <button aria-label="Mes siguiente" disabled={mes >= mesDe(tope)} onClick={() => { setSel([]); setMes(otroMes(mes, 1)); }} className="px-3 py-1.5 disabled:opacity-25">›</button>
        </div>
      </div>
      {error && <Aviso tipo="error">{error}</Aviso>}{ok && <Aviso tipo="ok">{ok}</Aviso>}
      {prueba && datos && (datos.prueba ? <Aviso tipo="info"><b>Diciembre, modo prueba.</b> Muévele con confianza: no afecta enero ni la conciliación. Los «Recibido» vienen de la hoja de Drive, que no trae montos. Del 28 al 31 sale el efectivo cobrado en STG POS; lo cobrado en MasterPOS se escribe tocando el cuadro.</Aviso> : <Aviso tipo="error">Falta instalar la prueba de diciembre en Supabase (SQL 76).</Aviso>)}
      {datos && <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Dato t="En sucursales" v={suma(enSuc)} n={n(enSuc.length)} color="bg-fuchsia-400" />
          {quienes.map((q) => { const l = falta.filter((s) => s.estado === "retirado" && (s.por || "Sin nombre") === q); return <Dato key={q} t={`Lo trae ${q}`} v={suma(l)} n={n(l.length)} color={etapaDe(l[0]).punto} />; })}
          <Dato t="Recibido en el mes" v={recibidos.reduce((a, s) => a + Number(s.recibido ?? s.monto ?? 0), 0)} n={Math.abs(dif) >= 1 ? `${dif < 0 ? "Faltaron" : "Sobraron"} ${$(Math.abs(dif))}` : n(recibidos.length)} color="bg-emerald-500" />
          {robos.length > 0 && <Dato t="Robo confirmado" v={suma(robos)} n={n(robos.length)} color="bg-red-600" />}
        </div>
        {ruta.length > 0 && <Tarjeta titulo="Por recoger">
          <div className="flex flex-wrap gap-2">{ruta.map((u) => { const e = dias(u.s[0].dia), puesto = u.s.every((s) => sel.includes(clave(s.dia, s.ubicacion_id))); return (
            <button key={u.id} aria-pressed={puesto} onClick={() => varios(u.s)} className={`rounded-xl border px-3 py-2 text-left text-sm ${puesto ? "border-carbon ring-2 ring-carbon" : "border-linea hover:border-oro"}`}>
              <b>{u.nombre}</b> · {$(suma(u.s))}<span className={`block text-xs ${e > 3 ? "font-semibold text-[#7a2e22]" : "text-stone-500"}`}>{n(u.s.length)}, {e < 1 ? "de hoy" : `desde hace ${e} ${e === 1 ? "día" : "días"}`}</span>
            </button>); })}</div>
        </Tarjeta>}
        <section className="rounded-2xl border border-linea bg-white p-3">
          <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">{Object.values(ETAPAS).map((e) => <span key={e.txt} className="flex items-center gap-1.5"><i className={`h-3 w-3 rounded ${e.punto}`} />{e.txt}</span>)}<span>X sin efectivo</span><span>? falta el monto</span></div>
          <div className="overflow-x-auto"><table className="w-full border-separate border-spacing-1 text-sm">
            <thead><tr><th className="sticky left-0 z-10 bg-white px-2 text-left text-xs text-stone-500">Día</th>{datos.sucursales.map((u) => <th key={u.id} className="min-w-20 align-bottom text-xs font-medium"><button className="w-full px-1 py-1 hover:underline" title="Elegir todo lo pendiente de esta sucursal" onClick={() => varios(delMes((s) => s.ubicacion_id === u.id))}>{u.nombre}</button></th>)}{prueba && <th className="min-w-28 align-bottom text-right text-xs font-medium">Capturado<span className="block font-normal text-stone-500">de MasterPOS</span></th>}</tr></thead>
            <tbody>{filas.map((d) => <tr key={d}>
              <th className="sticky left-0 z-10 bg-white px-2 text-left text-xs font-medium whitespace-nowrap"><button className="hover:underline" title="Elegir todo lo pendiente de este día" onClick={() => varios(delMes((s) => s.dia === d))}>{new Date(d + "T12:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric" })}</button></th>
              {datos.sucursales.map((u) => { const k = clave(d, u.id), s = mapa.get(k), e = s?.hay_sobre ? etapaDe(s) : null;
                const difiere = s?.estado === "recibido" && s.recibido !== null && Math.abs(Number(s.recibido) - Number(s.monto || 0)) >= 1;
                const texto = s?.hay_sobre ? (s.estado === "recibido" && (s.recibido ?? s.monto) === null ? "Recibido" : s.estado === "recibido" ? $(s.recibido ?? s.monto) : s.monto === null || (!Number(s.monto) && s.divisas) ? Object.keys(s.divisas || {}).join(" ") || "?" : $(s.monto)).replace(".00", "") : !s ? "" : s.automatico ? "?" : s.cerrado ? "X" : "Abierto";
                return <td key={u.id} className="p-0"><button aria-pressed={sel.includes(k)} aria-label={`${u.nombre}, ${fechaCorta(d)}: ${e ? e.txt : "sin sobre"} ${texto}`} title={s?.nota || undefined} onClick={() => tocar(k)}
                  className={`h-9 w-full rounded-lg px-1 tabular-nums ${e ? e.celda : texto === "?" ? "bg-crema font-semibold text-[#7a2e22]" : "text-stone-400 hover:bg-crema"} ${sel.includes(k) ? "ring-2 ring-carbon" : ""}`}>
                  {texto}{s?.divisas && Number(s.monto) > 0 ? " +" : ""}{difiere ? " ≠" : ""}{s?.nota ? " •" : ""}</button></td>; })}
              {prueba && (() => { const c = (datos.sobres || []).filter((s) => s.dia === d).reduce((a, s) => a + Number(s.monto || 0), 0), m = porDia[d]; return <td className={`px-2 text-right text-xs tabular-nums ${m !== undefined && Math.abs(c - Number(m)) < 1 ? "font-semibold text-emerald-700" : "text-stone-600"}`}>{$(c)}{m !== undefined && <span className="block text-stone-500">de {$(m)}</span>}</td>; })()}
            </tr>)}</tbody></table></div>
          <p className="mt-2 text-xs text-stone-500">+ trae también dólares u otra moneda · ≠ no llegó lo que decía el cierre · • tiene nota</p>
        </section>
      </>}
      {datos && elegidos.length > 0 && <Mover key={sel.join()} sobres={elegidos} sucursales={datos.sucursales} cerrar={() => setSel([])} listo={(m) => { setSel([]); setOk(m); cargar(); }} />}
    </div>
  );
}
