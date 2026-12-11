"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, hoyMX } from "@/lib/fmt";
import { Tarjeta, inputBase, Aviso } from "@/components/ui";
import { useSesion } from "@/lib/sesion";

type Row = { usuario_id: string; nombre: string; nivel: string; esquema: string; sucursal: string; periodo: string; venta_con_iva: number; porcentaje: number; base_comision: number; comision: number };
const ESQ: Record<string, string> = { islas_diario: "Isla (diario)", tienda_semanal: "Tienda (semanal)", especial_semanal: "Especial (semanal)", hibrido_medio_iva: "Híbrido ÷1.08" };

const lunes = (d: Date) => { const x = new Date(d); const w = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - w); return x; };

export default function Comisiones() {
  const { usuario } = useSesion();
  const hoy = hoyMX();
  const [desde, setDesde] = useState(lunes(new Date(hoy + "T00:00:00Z")).toISOString().slice(0, 10));
  const [hasta, setHasta] = useState(hoy);
  const [rows, setRows] = useState<Row[]>([]);
  const [usuarios, setUsuarios] = useState<{ id: string; nombre: string; fecha_ingreso: string | null }[]>([]);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.rpc("comisiones", { p_desde: desde, p_hasta: hasta });
      setRows((data as Row[]) || []);
      const { data: us } = await supabase.from("usuarios").select("id,nombre,fecha_ingreso").eq("activo", true).not("fecha_ingreso", "is", null);
      setUsuarios(us || []);
    })();
  }, [desde, hasta]);

  // Apoyo a nuevos: semanas 1–8 $500; de la 9 hasta cumplir 4 meses $1,000 (por cada semana que inicia en el rango)
  const apoyos = useMemo(() => {
    const out: Record<string, number> = {};
    const ini = new Date(desde + "T00:00:00Z"), fin = new Date(hasta + "T00:00:00Z");
    for (let w = lunes(ini); w <= fin; w = new Date(w.getTime() + 7 * 864e5)) {
      if (w < ini) continue;
      for (const u of usuarios) {
        const ing = new Date(u.fecha_ingreso + "T00:00:00Z");
        if (w < ing) continue;
        const semana = Math.floor((w.getTime() - ing.getTime()) / (7 * 864e5)) + 1;
        const cuatroMeses = new Date(ing); cuatroMeses.setUTCMonth(cuatroMeses.getUTCMonth() + 4);
        const monto = semana <= 8 ? 500 : w < cuatroMeses ? 1000 : 0;
        if (monto) out[u.id] = (out[u.id] || 0) + monto;
      }
    }
    return out;
  }, [usuarios, desde, hasta]);

  const porAsesor = useMemo(() => {
    const m = new Map<string, { nombre: string; nivel: string; esquema: string; venta: number; comision: number; detalle: Row[] }>();
    rows.forEach((r) => {
      const a = m.get(r.usuario_id) || { nombre: r.nombre, nivel: r.nivel, esquema: r.esquema, venta: 0, comision: 0, detalle: [] };
      a.venta += Number(r.venta_con_iva); a.comision += Number(r.comision); a.detalle.push(r); m.set(r.usuario_id, a);
    });
    return [...m.entries()].sort((a, b) => b[1].venta - a[1].venta);
  }, [rows]);

  const esAdmin = usuario?.rol === "admin";
  const totCom = porAsesor.reduce((s, [, a]) => s + a.comision, 0) + Object.values(apoyos).reduce((s, v) => s + v, 0);

  if (!esAdmin) return <Aviso tipo="info">Las comisiones de todo el equipo solo las ve administración. Tus propias comisiones están en <b>Mi STG</b>.</Aviso>;
  return (
    <div className="space-y-4">
      <Tarjeta titulo="Comisiones" accion={
        <div className="flex items-center gap-2 text-sm">
          <input type="date" className={inputBase + " w-40"} value={desde} onChange={(e) => setDesde(e.target.value)} /> a
          <input type="date" className={inputBase + " w-40"} value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </div>}>
        <p className="mb-3 text-sm text-stone-500">Sobre lo cobrado en el periodo (ventas y abonos de apartados), según el % de cada asesor. <b>Islas:</b> sobre el total con IVA. <b>Tiendas:</b> sobre venta ÷1.16 (Brandon y LeoM ÷1.08). Fijos de tienda y especiales van por semana (lunes a domingo): usa semanas completas.</p>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-stone-500"><th>Asesor</th><th>Nivel</th><th>Esquema</th><th className="text-right">Venta cobrada</th><th className="text-right">Comisión</th><th className="text-right">Apoyo nuevos</th><th className="text-right">Total</th></tr></thead>
          <tbody>
            {porAsesor.map(([id, a]) => (
              <tr key={id} className="border-t align-top">
                <td className="py-2"><details><summary className="cursor-pointer font-medium">{a.nombre}</summary>
                  {a.detalle.map((d) => <div key={d.periodo + d.sucursal} className="text-xs text-stone-500">{String(d.periodo).slice(0, 10)} · {d.sucursal}: venta {$(d.venta_con_iva)} · base {$(d.base_comision)} × {d.porcentaje}% = {$(d.comision)}</div>)}
                </details></td>
                <td>{a.nivel}</td><td>{ESQ[a.esquema]}</td>
                <td className="text-right">{$(a.venta)}</td><td className="text-right">{$(a.comision)}</td>
                <td className="text-right">{apoyos[id] ? $(apoyos[id]) : "—"}</td>
                <td className="text-right font-semibold">{$(a.comision + (apoyos[id] || 0))}</td>
              </tr>
            ))}
            {usuarios.filter((u) => apoyos[u.id] && !porAsesor.some(([id]) => id === u.id)).map((u) => (
              <tr key={u.id} className="border-t"><td className="py-2">{u.nombre}</td><td colSpan={4} className="text-stone-400">sin venta</td><td className="text-right">{$(apoyos[u.id])}</td><td className="text-right font-semibold">{$(apoyos[u.id])}</td></tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t-2"><td colSpan={6} className="py-2 font-semibold">Total a pagar</td><td className="text-right font-bold">{$(totCom)}</td></tr></tfoot>
        </table>
      </Tarjeta>
    </div>
  );
}
