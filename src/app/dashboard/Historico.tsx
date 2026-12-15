"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";
import { Tarjeta, Aviso } from "@/components/ui";
import { Barras, LineasMes } from "@/components/Graficas";

type H = {
  mensual: { anio: number; mes: number; total: number; tickets: number }[];
  sucursal_anual: { sucursal: string; anio: number; total: number }[];
  hasta: string | null;
  comparables: { anio_actual: number; anio_anterior: number; mes_actual: number; mes_anterior_anio: number };
};

const pct = (a: number, b: number) => (b > 0 ? a / b - 1 : null);
const Crec = ({ v }: { v: number | null }) =>
  v === null ? <span className="text-stone-400">–</span>
    : <span className={v >= 0 ? "text-emerald-700" : "text-red-700"}>{v >= 0 ? "▲" : "▼"} {(Math.abs(v) * 100).toFixed(1)}%</span>;

export default function Historico({ zona }: { zona: string }) {
  const [h, setH] = useState<H | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setH(null);
    supabase.rpc("historico_ventas", { p_zona: zona || null }).then(({ data, error }) => {
      if (error) setError(error.message); else { setError(""); setH(data as H); }
    });
  }, [zona]);

  const v = useMemo(() => {
    if (!h) return null;
    const anios = [...new Set(h.mensual.map((m) => m.anio))].sort();
    const porAnio = anios.map((a) => ({ anio: a, total: h.mensual.filter((m) => m.anio === a).reduce((s, m) => s + Number(m.total), 0),
      tickets: h.mensual.filter((m) => m.anio === a).reduce((s, m) => s + Number(m.tickets), 0) }));
    const ultimo = anios[anios.length - 1];
    const serie = (a: number) => Array.from({ length: 12 }, (_, i) => {
      const m = h.mensual.find((x) => x.anio === a && x.mes === i + 1);
      return m ? Number(m.total) : null;
    });
    const ultimos5 = anios.slice(-5);
    const sucursales = [...new Set(h.sucursal_anual.filter((s) => ultimos5.includes(s.anio)).map((s) => s.sucursal))];
    const tabla = sucursales.map((s) => ({ sucursal: s,
      valores: ultimos5.map((a) => Number(h.sucursal_anual.find((x) => x.sucursal === s && x.anio === a)?.total || 0)) }))
      .sort((a, b) => b.valores[b.valores.length - 1] - a.valores[a.valores.length - 1] || b.valores[b.valores.length - 2] - a.valores[a.valores.length - 2]);
    return { anios, porAnio, ultimo, serie, ultimos5, tabla };
  }, [h]);

  if (error) return <Aviso tipo="error">{error}</Aviso>;
  if (!h || !v) return <p className="py-10 text-center text-stone-500">Cargando el histórico…</p>;
  if (!v.anios.length) return <Aviso tipo="info">Todavía no hay venta histórica cargada.</Aviso>;

  const c = h.comparables;
  const hasta = h.hasta ? new Date(h.hasta + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" }) : "";
  const colores = ["#1c1a17", "#b08d57", "#d9c29a"];

  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-500">Venta cobrada (con IVA) desde que hay registro en MasterPOS, con datos al {hasta}.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-2xl border border-linea bg-white px-4 py-3">
          <div className="text-xs uppercase tracking-wider text-stone-500">{v.ultimo} a la fecha vs mismo periodo {v.ultimo - 1}</div>
          <div className="font-serif text-3xl font-semibold">{$(c.anio_actual)}</div>
          <div className="text-sm text-stone-500">{v.ultimo - 1}: {$(c.anio_anterior)} · <Crec v={pct(Number(c.anio_actual), Number(c.anio_anterior))} /></div>
        </div>
        <div className="rounded-2xl border border-linea bg-white px-4 py-3">
          <div className="text-xs uppercase tracking-wider text-stone-500">Mes en curso vs mismo periodo del año pasado</div>
          <div className="font-serif text-3xl font-semibold">{$(c.mes_actual)}</div>
          <div className="text-sm text-stone-500">Año pasado: {$(c.mes_anterior_anio)} · <Crec v={pct(Number(c.mes_actual), Number(c.mes_anterior_anio))} /></div>
        </div>
      </div>

      <Tarjeta titulo="Venta por año">
        <Barras datos={v.porAnio.map((a, i) => {
          const g = i > 0 ? pct(a.total, v.porAnio[i - 1].total) : null;
          return { etiqueta: a.anio === v.ultimo ? `${a.anio}*` : String(a.anio), valor: a.total, tenue: a.anio === v.ultimo,
            nota: g === null ? "" : `${g >= 0 ? "+" : ""}${(g * 100).toFixed(0)}%`, notaColor: g === null ? undefined : g >= 0 ? "#047857" : "#b91c1c" };
        })} />
        <p className="text-xs text-stone-500">* Año en curso, a la fecha. El porcentaje compara contra el año completo anterior.</p>
      </Tarjeta>

      <Tarjeta titulo="Venta mes a mes: últimos 3 años">
        <LineasMes series={[v.ultimo, v.ultimo - 1, v.ultimo - 2].filter((a) => v.anios.includes(a))
          .map((a, i) => ({ nombre: String(a), valores: v.serie(a), color: colores[i], grueso: i === 0 }))} />
      </Tarjeta>

      <Tarjeta titulo="Venta por sucursal por año">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-stone-500"><th className="py-1">Sucursal</th>
              {v.ultimos5.map((a) => <th key={a} className="text-right">{a === v.ultimo ? `${a}*` : a}</th>)}
              <th className="text-right">Crec. {v.ultimos5[v.ultimos5.length - 2]}</th></tr></thead>
            <tbody>{v.tabla.map((r) => {
              const n = r.valores.length;
              return (
                <tr key={r.sucursal} className="border-t border-crema">
                  <td className="py-1.5">{r.sucursal}</td>
                  {r.valores.map((x, i) => <td key={i} className="text-right">{x ? $(x) : <span className="text-stone-300">–</span>}</td>)}
                  <td className="text-right"><Crec v={n >= 3 ? pct(r.valores[n - 2], r.valores[n - 3]) : null} /></td>
                </tr>);
            })}</tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-stone-500">El crecimiento compara los dos últimos años completos. Las sucursales cerradas aparecen mientras tengan venta en estos años.</p>
      </Tarjeta>
    </div>
  );
}
