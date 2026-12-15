"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { $, hoyMX } from "@/lib/fmt";
import { Tarjeta, Aviso, inputBase, Btn } from "@/components/ui";

type C = {
  totales: { a: number; b: number; tickets_a: number; tickets_b: number };
  por_sucursal: { nombre: string; a: number; b: number; tickets_a: number; tickets_b: number }[];
  por_asesor: { nombre: string; a: number; b: number }[];
  por_producto: { nombre: string; piezas_a: number; piezas_b: number; importe_a: number; importe_b: number }[];
};

const d = (s: string) => new Date(s + "T12:00:00");
const iso = (x: Date) => x.toISOString().slice(0, 10);
const masDias = (s: string, n: number) => { const x = d(s); x.setDate(x.getDate() + n); return iso(x); };
const menosAnio = (s: string) => { const x = d(s); x.setFullYear(x.getFullYear() - 1); return iso(x); };
const corto = (a: string, b: string) => {
  const f = (s: string) => d(s).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
  return a === b ? f(a) : `${f(a)} – ${f(b)}`;
};
const Var = ({ a, b }: { a: number; b: number }) => {
  if (!b) return a ? <span className="text-emerald-700">nuevo</span> : <span className="text-stone-400">–</span>;
  const v = a / b - 1;
  return <span className={v >= 0 ? "text-emerald-700" : "text-red-700"}>{v >= 0 ? "▲" : "▼"} {(Math.abs(v) * 100).toFixed(1)}%</span>;
};

export default function Comparativo() {
  const hoy = hoyMX();
  const [aDesde, setADesde] = useState(hoy.slice(0, 8) + "01");
  const [aHasta, setAHasta] = useState(hoy);
  const [bDesde, setBDesde] = useState(menosAnio(hoy.slice(0, 8) + "01"));
  const [bHasta, setBHasta] = useState(menosAnio(hoy));
  const [zona, setZona] = useState("");
  const [zonas, setZonas] = useState<string[]>([]);
  const [c, setC] = useState<C | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.from("ubicaciones").select("zona").not("zona", "is", null).then(({ data }) => setZonas([...new Set((data || []).map((z) => z.zona as string))]));
  }, []);
  useEffect(() => {
    setC(null);
    supabase.rpc("comparar_ventas", { a_desde: aDesde, a_hasta: aHasta, b_desde: bDesde, b_hasta: bHasta, p_zona: zona || null })
      .then(({ data, error }) => { if (error) setError(error.message); else { setError(""); setC(data as C); } });
  }, [aDesde, aHasta, bDesde, bHasta, zona]);

  const mismoAnioPasado = () => { setBDesde(menosAnio(aDesde)); setBHasta(menosAnio(aHasta)); };
  const periodoAnterior = () => {
    const dias = Math.round((d(aHasta).getTime() - d(aDesde).getTime()) / 864e5) + 1;
    setBHasta(masDias(aDesde, -1)); setBDesde(masDias(aDesde, -dias));
  };
  const A = corto(aDesde, aHasta), B = corto(bDesde, bHasta);
  const y = Number(hoy.slice(0, 4));

  return (
    <div className="space-y-4">
      <Tarjeta>
        <div className="grid gap-4 md:grid-cols-2">
          <div><div className="mb-1 text-xs uppercase tracking-wider text-stone-500">Periodo A</div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input type="date" className={inputBase + " w-40"} value={aDesde} onChange={(e) => setADesde(e.target.value)} /> a
              <input type="date" className={inputBase + " w-40"} value={aHasta} onChange={(e) => setAHasta(e.target.value)} />
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              <Btn tipo="secundario" onClick={() => { setADesde(hoy.slice(0, 8) + "01"); setAHasta(hoy); }}>Este mes</Btn>
              <Btn tipo="secundario" onClick={() => { setADesde(`${y}-01-01`); setAHasta(hoy); }}>Este año</Btn>
              <Btn tipo="secundario" onClick={() => { setADesde(masDias(hoy, -6)); setAHasta(hoy); }}>Últimos 7 días</Btn>
            </div></div>
          <div><div className="mb-1 text-xs uppercase tracking-wider text-stone-500">Contra periodo B</div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input type="date" className={inputBase + " w-40"} value={bDesde} onChange={(e) => setBDesde(e.target.value)} /> a
              <input type="date" className={inputBase + " w-40"} value={bHasta} onChange={(e) => setBHasta(e.target.value)} />
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              <Btn tipo="secundario" onClick={mismoAnioPasado}>Mismo periodo del año pasado</Btn>
              <Btn tipo="secundario" onClick={periodoAnterior}>Periodo anterior</Btn>
            </div></div>
        </div>
        <div className="mt-3 flex items-center gap-2 text-sm">
          <span className="text-stone-500">Zona:</span>
          <select className={inputBase + " w-48"} value={zona} onChange={(e) => setZona(e.target.value)}>
            <option value="">Toda la empresa</option>{zonas.map((z) => <option key={z}>{z}</option>)}
          </select>
        </div>
      </Tarjeta>

      {error && <Aviso tipo="error">{error}</Aviso>}
      {!c ? <p className="py-8 text-center text-stone-500">Comparando…</p> : <>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-2xl border border-linea bg-white px-4 py-3"><div className="text-xs uppercase tracking-wider text-stone-500">A · {A}</div>
            <div className="font-serif text-3xl font-semibold">{$(c.totales.a)}</div><div className="text-sm text-stone-500">{c.totales.tickets_a} tickets</div></div>
          <div className="rounded-2xl border border-linea bg-white px-4 py-3"><div className="text-xs uppercase tracking-wider text-stone-500">B · {B}</div>
            <div className="font-serif text-3xl font-semibold">{$(c.totales.b)}</div><div className="text-sm text-stone-500">{c.totales.tickets_b} tickets</div></div>
          <div className="rounded-2xl border border-linea bg-white px-4 py-3"><div className="text-xs uppercase tracking-wider text-stone-500">Diferencia</div>
            <div className="font-serif text-3xl font-semibold">{$(Number(c.totales.a) - Number(c.totales.b))}</div>
            <div className="text-sm"><Var a={Number(c.totales.a)} b={Number(c.totales.b)} /></div></div>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <Tarjeta titulo="Por sucursal">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Sucursal</th><th className="text-right">A</th><th className="text-right">B</th><th className="text-right">Variación</th></tr></thead>
              <tbody>{c.por_sucursal.map((s) => (
                <tr key={s.nombre} className="border-t border-crema"><td className="py-1.5">{s.nombre}<div className="text-xs text-stone-500">{s.tickets_a} vs {s.tickets_b} tickets</div></td>
                  <td className="text-right font-semibold">{$(s.a)}</td><td className="text-right">{$(s.b)}</td><td className="text-right"><Var a={Number(s.a)} b={Number(s.b)} /></td></tr>))}</tbody>
            </table>
          </Tarjeta>
          <Tarjeta titulo="Por asesor">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Asesor</th><th className="text-right">A</th><th className="text-right">B</th><th className="text-right">Variación</th></tr></thead>
              <tbody>{c.por_asesor.map((s) => (
                <tr key={s.nombre} className="border-t border-crema"><td className="py-1.5">{s.nombre}</td>
                  <td className="text-right font-semibold">{$(s.a)}</td><td className="text-right">{$(s.b)}</td><td className="text-right"><Var a={Number(s.a)} b={Number(s.b)} /></td></tr>))}</tbody>
            </table>
            <p className="mt-2 text-xs text-stone-500">La venta del asesor es su parte de lo cobrado en cada periodo.</p>
          </Tarjeta>
        </div>

        <Tarjeta titulo="Productos más vendidos">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-stone-500"><th className="py-1">Producto</th><th className="text-right">Piezas A</th><th className="text-right">Piezas B</th><th className="text-right">Importe A</th><th className="text-right">Importe B</th><th className="text-right">Variación</th></tr></thead>
            <tbody>{c.por_producto.map((p) => (
              <tr key={p.nombre} className="border-t border-crema"><td className="py-1.5">{p.nombre}</td>
                <td className="text-right">{p.piezas_a}</td><td className="text-right">{p.piezas_b}</td>
                <td className="text-right font-semibold">{$(p.importe_a)}</td><td className="text-right">{$(p.importe_b)}</td>
                <td className="text-right"><Var a={Number(p.importe_a)} b={Number(p.importe_b)} /></td></tr>))}</tbody>
          </table>
          <p className="mt-2 text-xs text-stone-500">Productos por fecha del ticket (sin cancelados). Las sucursales y asesores, por lo cobrado en cada periodo.</p>
        </Tarjeta>
      </>}
    </div>
  );
}
