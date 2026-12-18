"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorTexto, hoyMX } from "@/lib/fmt";
import { Aviso, Tarjeta } from "@/components/ui";
import { Barra, Dato, Demo, Dias, FilaDemo, Meta, Opciones, Ranking, diaHora, lunes, masDias, mesFin, mesIni, pct, pesos } from "./comun";

type Dia = { dia: string; demos: number; ventas: number; monto: number; nuevos: number };
type Prog = { dias: Dia[]; objeciones: { motivo: string; n: number }[]; historial: Demo[]; tramos: { desde: number; pct: number }[]; esquema: string };

export default function Progreso({ meta }: { meta: Meta }) {
  const h = hoyMX(); const [per, setPer] = useState<"semana" | "mes">("semana"); const desde = per === "semana" ? lunes(h) : mesIni(h);
  const [p, setP] = useState<Prog | null>(null); const [err, setErr] = useState(""); const [sel, setSel] = useState<string | null>(null); const [ver, setVer] = useState(20);
  useEffect(() => { let vivo = true; supabase.rpc("crm_mi_progreso", { p_desde: desde }).then(({ data, error }) => { if (!vivo) return; if (error) setErr(errorTexto(error)); else { setErr(""); setP(data as Prog); } }); return () => { vivo = false; }; }, [desde]);
  const suma = useMemo(() => (a: string, b: string) => (p?.dias || []).filter((x) => x.dia >= a && x.dia <= b).reduce((s, x) => ({ demos: s.demos + x.demos, ventas: s.ventas + x.ventas, monto: s.monto + Number(x.monto), nuevos: s.nuevos + x.nuevos, dias: s.dias + 1 }), { demos: 0, ventas: 0, monto: 0, nuevos: 0, dias: 0 }), [p]);
  if (err) return <Aviso tipo="error">{err}</Aviso>; if (!p) return <p className="py-10 text-center text-stone-600">Cargando…</p>;
  const mes = suma(mesIni(h), h), act = suma(desde, h), ayer = suma(masDias(h, -1), masDias(h, -1)), hoy = suma(h, h), l = lunes(h), sem = suma(l, h), semAnt = suma(masDias(l, -7), masDias(h, -7));
  const serie: Dia[] = []; for (let d = desde; d <= (per === "semana" ? masDias(desde, 6) : mesFin(h)); d = masDias(d, 1)) serie.push(p.dias.find((x) => x.dia === d) || { dia: d, demos: 0, ventas: 0, monto: 0, nuevos: 0 });
  const Compara = ({ t, a, b }: { t: string; a: typeof mes; b: typeof mes }) => <div><h3 className="mb-1 font-semibold">{t}</h3><table className="w-full text-sm tabular-nums"><tbody>{([["Demos", a.demos, b.demos, false], ["Ventas", a.ventas, b.ventas, false], ["Monto", a.monto, b.monto, true]] as const).map(([n, x, y, m]) => <tr key={n} className="border-t border-crema"><td className="py-2">{n}</td><td className="text-right font-semibold">{m ? pesos(x) : x}</td><td className="text-right text-stone-600">{m ? pesos(y) : y}</td><td className={`w-20 text-right ${x >= y ? "text-emerald-800" : "text-[#7a2e22]"}`}>{y ? `${x >= y ? "+" : ""}${Math.round(((x - y) / y) * 100)}%` : "—"}</td></tr>)}</tbody></table></div>;
  return (
    <div className="space-y-4">
      <Tarjeta titulo={`Nivel ${meta.nivel.slice(1)} · ${meta.tipo === "tiendas" ? "Tiendas" : "Islas"}`}><div className="space-y-3"><Barra t="Ventas del mes" v={mes.monto} m={meta.mes} txt={`${pesos(mes.monto)} de ${pesos(meta.mes)}`} />
        <p className="text-sm">{mes.monto >= meta.mes ? "Ya cumpliste la meta de tu nivel este mes." : `Te faltan ${pesos(meta.mes - mes.monto)} para la meta de tu nivel.`}</p></div></Tarjeta>
      <Tarjeta titulo="Evolución de ventas" accion={<Opciones label="Periodo" l={[["semana", "Semana"], ["mes", "Mes"]] as const} v={per} on={(k) => { setPer(k); setSel(null); setVer(20); }} />}>
        <Dias datos={serie} sel={sel} on={setSel} />
        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4"><Dato t="Demos" v={act.demos} /><Dato t="Ventas" v={act.ventas} nota={`${pct(act.ventas, act.demos)} de conversión`} /><Dato t="Clientes nuevos" v={act.nuevos} /><Dato t="Días con actividad" v={act.dias} /></div></Tarjeta>
      <Potencial meta={meta} p={p} mes={mes} />
      <Tarjeta titulo="Comparativa"><div className="grid gap-6 md:grid-cols-2"><Compara t="Hoy contra ayer" a={hoy} b={ayer} /><Compara t="Esta semana contra los mismos días de la anterior" a={sem} b={semAnt} /></div></Tarjeta>
      <Tarjeta titulo="Objeciones más frecuentes"><Ranking l={p.objeciones.map((x) => ({ t: x.motivo, n: x.n }))} vacio="Sin objeciones en este periodo" /></Tarjeta>
      <Tarjeta titulo="Clientes atendidos">{p.historial.length === 0 ? <p className="text-sm text-stone-600">Sin registros en este periodo</p> : <><ul className="divide-y divide-crema">{p.historial.slice(0, ver).map((d) => <FilaDemo key={d.ref} d={d} extra={`${diaHora(d.fecha)} · ${d.sucursal}`} />)}</ul>{p.historial.length > ver && <button className="w-full py-3 text-sm text-oro-oscuro underline" onClick={() => setVer(ver + 50)}>Ver más</button>}</>}</Tarjeta>
    </div>
  );
}

function Potencial({ meta, p, mes }: { meta: Meta; p: Prog; mes: { demos: number; ventas: number; monto: number } }) {
  const h = hoyMX(); const [demos, setDemos] = useState(meta.demos); const [conv, setConv] = useState(mes.demos ? Math.min(60, Math.max(1, Math.round((mes.ventas / mes.demos) * 100))) : 12);
  const [ticket, setTicket] = useState(mes.ventas ? Math.round(mes.monto / mes.ventas / 100) * 100 : 4500);
  const fin = mesFin(h); let dias = 0; for (let d = h; d <= fin; d = masDias(d, 1)) dias++; const trabajo = Math.round((dias * 6) / 7);
  const alDia = demos * (conv / 100) * ticket; const resto = alDia * trabajo; const isla = p.esquema === "islas_diario" || p.esquema === "hibrido_medio_iva";
  const base = isla ? alDia : alDia * 6; const tramo = [...p.tramos].reverse().find((t) => base >= Number(t.desde)); const com = (resto / (p.esquema === "hibrido_medio_iva" ? 1.08 : 1.16)) * (Number(tramo?.pct || 0) / 100);
  const Ctl = ({ t, v, on, min, max, paso, txt }: { t: string; v: number; on: (n: number) => void; min: number; max: number; paso: number; txt: string }) => <label className="block text-sm"><span className="flex justify-between"><span className="text-stone-600">{t}</span><b className="tabular-nums">{txt}</b></span><input type="range" className="mt-2 w-full accent-[#8a6a3a]" min={min} max={max} step={paso} value={v} onChange={(e) => on(Number(e.target.value))} /></label>;
  return <Tarjeta titulo="Calcula tu potencial"><div className="grid gap-5 sm:grid-cols-3">{Ctl({ t: "Demos al día", v: demos, on: setDemos, min: 1, max: 40, paso: 1, txt: String(demos) })}{Ctl({ t: "Conversión", v: conv, on: setConv, min: 1, max: 60, paso: 1, txt: `${conv}%` })}{Ctl({ t: "Ticket promedio", v: ticket, on: setTicket, min: 500, max: 20000, paso: 100, txt: pesos(ticket) })}</div>
    <div className="mt-5 grid grid-cols-2 gap-4 border-t border-crema pt-4"><Dato t="Cerrarías el mes en" v={pesos(mes.monto + resto)} nota={`Meta ${pesos(meta.mes)}`} />{!!p.tramos.length && <Dato t="Comisión estimada" v={pesos(com)} nota={`Por lo que falta, al ${Number(tramo?.pct || 0)}% sin IVA`} />}</div>
    <p className="mt-3 text-xs text-stone-600">Quedan {trabajo} días de trabajo este mes, con un descanso por semana. Es una estimación; tu comisión real está en Mi STG.</p></Tarjeta>;
}
