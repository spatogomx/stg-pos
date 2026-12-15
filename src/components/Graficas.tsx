"use client";
import { useState } from "react";
import { $ } from "@/lib/fmt";

// Paleta cálida, distinguible entre sí y acorde al diseño
export const PALETA = ["#8a6a3a", "#b08d57", "#d9c29a", "#1c1a17", "#6b7f6a", "#a65d4e", "#c7a27c", "#4f5d75",
  "#9c8a73", "#d4a373", "#7d5a50", "#5e7d8a", "#b5838d", "#e0c9a6", "#3f4a3c"];

const compacto = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `$${Math.round(n / 1e3)} k` : `$${Math.round(n)}`;

// Pastel con leyenda. Las rebanadas menores a 2% se juntan en "Otras".
export function Pastel({ datos }: { datos: { nombre: string; valor: number }[] }) {
  const [activo, setActivo] = useState<number | null>(null);
  const total = datos.reduce((s, d) => s + Math.max(0, d.valor), 0);
  if (total <= 0) return <p className="py-8 text-center text-sm text-stone-500">Sin venta en el periodo</p>;
  const orden = [...datos].filter((d) => d.valor > 0).sort((a, b) => b.valor - a.valor);
  const grandes = orden.filter((d) => d.valor / total >= 0.02);
  const resto = orden.filter((d) => d.valor / total < 0.02).reduce((s, d) => s + d.valor, 0);
  const reb = resto > 0 ? [...grandes, { nombre: "Otras", valor: resto }] : grandes;
  let ang = -Math.PI / 2;
  const R = 100, C = 110;
  const arcos = reb.map((d, i) => {
    const a = (d.valor / total) * Math.PI * 2;
    const a0 = ang, a1 = ang + a; ang = a1;
    const med = (a0 + a1) / 2, sep = activo === i ? 6 : 0;
    const dx = Math.cos(med) * sep, dy = Math.sin(med) * sep;
    const p = (t: number) => `${C + dx + R * Math.cos(t)},${C + dy + R * Math.sin(t)}`;
    const path = reb.length === 1
      ? `M ${C - R},${C} a ${R},${R} 0 1,0 ${R * 2},0 a ${R},${R} 0 1,0 ${-R * 2},0`
      : `M ${C + dx},${C + dy} L ${p(a0)} A ${R},${R} 0 ${a > Math.PI ? 1 : 0},1 ${p(a1)} Z`;
    return { ...d, path, color: PALETA[i % PALETA.length], pct: d.valor / total };
  });
  return (
    <div className="flex flex-col items-center gap-6 md:flex-row md:items-start">
      <svg viewBox="0 0 220 220" className="w-64 shrink-0">
        {arcos.map((a, i) => (
          <path key={a.nombre} d={a.path} fill={a.color} stroke="#faf7f2" strokeWidth={1.5}
            onMouseEnter={() => setActivo(i)} onMouseLeave={() => setActivo(null)}>
            <title>{`${a.nombre}: ${$(a.valor)} (${(a.pct * 100).toFixed(1)}%)`}</title>
          </path>
        ))}
        <circle cx={C} cy={C} r={52} fill="#faf7f2" />
        <text x={C} y={C - 4} textAnchor="middle" className="fill-stone-500" fontSize="10">
          {activo === null ? "Total" : arcos[activo].nombre}
        </text>
        <text x={C} y={C + 14} textAnchor="middle" fontSize="15" fontWeight={600} className="font-serif">
          {activo === null ? compacto(total) : `${(arcos[activo].pct * 100).toFixed(1)}%`}
        </text>
      </svg>
      <ul className="grid w-full gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {arcos.map((a, i) => (
          <li key={a.nombre} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${activo === i ? "bg-crema" : ""}`}
            onMouseEnter={() => setActivo(i)} onMouseLeave={() => setActivo(null)}>
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: a.color }} />{a.nombre}</span>
            <span className="text-right"><b>{(a.pct * 100).toFixed(1)}%</b> <span className="text-xs text-stone-500">{$(a.valor)}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Barras verticales con etiqueta arriba y nota debajo (ej. crecimiento)
export function Barras({ datos }: { datos: { etiqueta: string; valor: number; nota?: string; notaColor?: string; tenue?: boolean }[] }) {
  const max = Math.max(1, ...datos.map((d) => d.valor));
  const W = 820, H = 260, base = 220, alto = 180;
  const ancho = W / Math.max(1, datos.length);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      {datos.map((d, i) => {
        const h = (d.valor / max) * alto, x = i * ancho + ancho * 0.18, w = ancho * 0.64;
        return (
          <g key={d.etiqueta}>
            <rect x={x} y={base - h} width={w} height={h} rx={5} fill={d.tenue ? "#d9c29a" : "#b08d57"}>
              <title>{`${d.etiqueta}: ${$(d.valor)}`}</title>
            </rect>
            <text x={x + w / 2} y={base - h - 6} textAnchor="middle" fontSize="11" fontWeight={600}>{compacto(d.valor)}</text>
            <text x={x + w / 2} y={base + 16} textAnchor="middle" fontSize="12">{d.etiqueta}</text>
            {d.nota && <text x={x + w / 2} y={base + 33} textAnchor="middle" fontSize="11" fill={d.notaColor || "#78716c"}>{d.nota}</text>}
          </g>
        );
      })}
    </svg>
  );
}

// Líneas por mes (ene–dic) para comparar varios años
export function LineasMes({ series }: { series: { nombre: string; valores: (number | null)[]; color: string; grueso?: boolean }[] }) {
  const meses = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  const max = Math.max(1, ...series.flatMap((s) => s.valores.map((v) => v || 0)));
  const W = 820, H = 280, izq = 56, der = 16, arriba = 16, abajo = 236;
  const x = (i: number) => izq + (i * (W - izq - der)) / 11;
  const y = (v: number) => abajo - (v / max) * (abajo - arriba);
  const marcas = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {marcas.map((m) => (
          <g key={m}><line x1={izq} x2={W - der} y1={y(m)} y2={y(m)} stroke="#e6ddd0" />
            <text x={izq - 6} y={y(m) + 4} textAnchor="end" fontSize="10" fill="#78716c">{compacto(m)}</text></g>
        ))}
        {meses.map((m, i) => <text key={m} x={x(i)} y={abajo + 18} textAnchor="middle" fontSize="11">{m}</text>)}
        {series.map((s) => {
          const pts = s.valores.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(" ");
          return (
            <g key={s.nombre}>
              <polyline points={pts} fill="none" stroke={s.color} strokeWidth={s.grueso ? 3 : 1.8} strokeLinejoin="round" />
              {s.valores.map((v, i) => v === null ? null : (
                <circle key={i} cx={x(i)} cy={y(v)} r={s.grueso ? 3.5 : 2.5} fill={s.color}><title>{`${s.nombre} ${meses[i]}: ${$(v)}`}</title></circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap justify-center gap-4 text-sm">
        {series.map((s) => <span key={s.nombre} className="flex items-center gap-2"><span className="h-1 w-5 rounded" style={{ background: s.color }} />{s.nombre}</span>)}
      </div>
    </div>
  );
}
