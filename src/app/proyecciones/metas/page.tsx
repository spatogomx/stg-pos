/* eslint-disable @typescript-eslint/no-explicit-any */
import { dineroSegun } from '@/lib/inventario/acceso';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { leer, db, pct } from '../../../lib/inventario/db';
import { tieneAcceso } from '../../../lib/inventario/acceso';
import { colorEtiqueta } from '../componentes';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

async function generar(formData: FormData) {
  'use server';
  if (!(await tieneAcceso())) throw new Error('Sin acceso');
  const anio = Number(formData.get('anio'));
  const { data, error } = await db().rpc('generar_metas', { p_anio: anio });
  revalidatePath('/proyecciones/metas');
  redirect(`/proyecciones/metas?anio=${anio}&msg=${encodeURIComponent(error ? 'Error: ' + error.message : `${data} metas generadas para ${anio}`)}`);
}

export default async function Metas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const dinero = await dineroSegun();
  const sp = await searchParams;
  const anio = Number(sp.anio ?? new Date().getFullYear());
  const filas = await leer('v_cumplimiento_metas', (q) => q.eq('anio', anio).order('sucursal').order('mes'));
  const sucursales = [...new Set(filas.map((f: any) => f.sucursal))];
  const celda = (s: string, m: number) => filas.find((f: any) => f.sucursal === s && f.mes === m) as any;

  return (
    <>
      {sp.msg && <div className={sp.msg.startsWith('Error') ? 'error' : 'aviso'}>{sp.msg}</div>}
      <form className="filtros">
        <label>Año<input type="number" name="anio" defaultValue={anio} style={{ width: 100 }} /></label>
        <button type="submit" className="sec">Ver</button>
      </form>
      <p className="nota">
        Meta = promedio del mismo mes de los dos años anteriores. Venta real = histórico de MasterPOS + ventas
        que entran desde la plataforma (sin IVA). Verde ≥ 100% · amarillo 80-99% · rojo &lt; 80%.
      </p>
      {!filas.length && <p className="nota">No hay metas para {anio}.</p>}
      {!!filas.length && (
        <div className="tabla">
          <table>
            <thead><tr><th>Sucursal</th>{MESES.map((m) => <th key={m} className="n">{m}</th>)}</tr></thead>
            <tbody>
              {sucursales.map((s) => (
                <tr key={s}>
                  <td>{s}</td>
                  {MESES.map((_, i) => {
                    const c = celda(s, i + 1);
                    return (
                      <td key={i} className="n" title={c ? `Meta ${dinero(c.meta)} · Real ${dinero(c.venta)}` : ''}>
                        {c?.cumplimiento != null ? <span className={`et ${colorEtiqueta(c.semaforo)}`}>{pct(c.cumplimiento)}</span>
                          : c ? <span style={{ color: '#98a2b3' }}>{dinero(c.meta)}</span> : '—'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2>Generar metas de otro año</h2>
      <form action={generar} className="filtros">
        <label>Año<input type="number" name="anio" defaultValue={anio + 1} style={{ width: 100 }} /></label>
        <button type="submit">Generar con el promedio de los 2 años anteriores</button>
      </form>
      <p className="nota">
        Para 2027 hace falta la venta mensual de 2025 por sucursal (hoy solo está 2026). Se carga en la tabla
        ventas_mensuales_historicas desde el Sales Summary de MasterPOS.
      </p>
    </>
  );
}
