/* eslint-disable @typescript-eslint/no-explicit-any */
import { num, dinero, pct, fecha } from '../../lib/inventario/db';
import { verCostos } from '../../lib/inventario/acceso';

type Formato = 'texto' | 'num' | 'dec1' | 'dec2' | 'dinero' | 'pct' | 'fecha' | 'etiqueta';
export type Columna = { campo: string; titulo: string; formato?: Formato };

export function colorEtiqueta(texto: string): string {
  const t = (texto ?? '').toUpperCase();
  if (/SIN STOCK|PEDIR YA|ALTA —|ROJO|NEGATIVO|ERROR|ATRASADO/.test(t)) return 'rojo';
  if (/RIESGO|VIGILAR|PEDIR AL PROVEEDOR|EXCEDENTE|SOBRESTOCK|AMARILLO|PARCIAL|ENVIADO/.test(t)) return 'ambar';
  if (/^OK$|VERDE|RECIBIDO$/.test(t)) return 'verde';
  return 'gris';
}

export function Etiqueta({ texto }: { texto: string | null }) {
  if (!texto) return <>—</>;
  return <span className={`et ${colorEtiqueta(texto)}`}>{texto}</span>;
}

function celda(v: any, f: Formato = 'texto', costos = true) {
  switch (f) {
    case 'num': return num(v);
    case 'dec1': return num(v, 1);
    case 'dec2': return num(v, 2);
    case 'dinero': return costos ? dinero(v) : '—';
    case 'pct': return pct(v);
    case 'fecha': return fecha(v);
    case 'etiqueta': return <Etiqueta texto={v} />;
    default: return v === null || v === undefined || v === '' ? '—' : String(v);
  }
}

const esNumero = (f?: Formato) => f && ['num', 'dec1', 'dec2', 'dinero', 'pct'].includes(f);

export async function Tabla({ filas, columnas, vacio = 'Sin datos' }: { filas: any[]; columnas: Columna[]; vacio?: string }) {
  if (!filas.length) return <p className="nota">{vacio}</p>;
  const costos = await verCostos();
  return (
    <div className="tabla">
      <table>
        <thead>
          <tr>{columnas.map((c) => <th key={c.campo} className={esNumero(c.formato) ? 'n' : ''}>{c.titulo}</th>)}</tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i}>
              {columnas.map((c) => (
                <td key={c.campo} className={esNumero(c.formato) ? 'n' : ''}>{celda(f[c.campo], c.formato, costos)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Kpi({ titulo, valor }: { titulo: string; valor: React.ReactNode }) {
  return <div className="kpi"><span>{titulo}</span><b>{valor}</b></div>;
}
