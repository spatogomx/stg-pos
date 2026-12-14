/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { leer, db, fecha, num } from '../../../lib/inventario/db';
import { tieneAcceso } from '../../../lib/inventario/acceso';

const CAMPOS: [string, string, string][] = [
  ['umbral_riesgo_sem', 'Umbral de riesgo (semanas)', 'Menos de esto en piso = Riesgo'],
  ['umbral_sobrestock_sem', 'Umbral de sobrestock (semanas)', 'Más de esto = dinero parado'],
  ['demanda_minima_sem', 'Demanda mínima para alertar (pzas/sem)', 'Debajo = venta esporádica'],
  ['surtido_max_sem', 'Tiempo de surtido del proveedor (semanas)', '20 días ≈ 2.9 semanas'],
  ['cobertura_objetivo_sem', 'Cobertura objetivo después del pedido (semanas)', 'Súbelo para pedir más y menos seguido'],
  ['semanas_traspaso_origen', 'Semanas que se quedan en origen en un traspaso', ''],
  ['indice_alta', 'Índice para temporada ALTA', ''],
  ['indice_baja', 'Índice para temporada BAJA', ''],
];

async function guardar(formData: FormData) {
  'use server';
  if (!(await tieneAcceso())) throw new Error('Sin acceso');
  const cambios: Record<string, any> = { actualizado_en: new Date().toISOString() };
  for (const [c] of CAMPOS) cambios[c] = Number(formData.get(c));
  cambios.ventana_modo = formData.get('ventana_modo') === 'movil' ? 'movil' : 'fija';
  cambios.ventana_inicio = formData.get('ventana_inicio') || null;
  cambios.ventana_fin = formData.get('ventana_fin') || null;
  cambios.ventana_movil_semanas = Number(formData.get('ventana_movil_semanas')) || 26;
  const mes = Number(formData.get('mes_planeacion'));
  cambios.mes_planeacion = mes >= 1 && mes <= 12 ? mes : null;
  const { error } = await db().from('parametros').update(cambios).eq('id', 1);
  revalidatePath('/proyecciones', 'layout');
  redirect('/proyecciones/parametros?msg=' + encodeURIComponent(error ? 'Error: ' + error.message : 'Parámetros guardados; todo el modelo ya se recalculó.'));
}

export default async function Parametros({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [p] = await leer('v_parametros_calc');
  const [f] = await leer('v_factor_temporada');
  return (
    <>
      {sp.msg && <div className={sp.msg.startsWith('Error') ? 'error' : 'aviso'}>{sp.msg}</div>}
      <p className="nota">
        Ventana vigente: {fecha(p.inicio)} a {fecha(p.fin)} ({num(p.semanas_ventana, 1)} semanas) ·
        mes de planeación {p.mes_plan} · factor de temporada {num(f?.factor, 2)}.
      </p>
      <form action={guardar} className="tarjeta" style={{ display: 'grid', gap: 14, maxWidth: 640 }}>
        <b>Ventana de datos de venta</b>
        <div className="fila">
          <label>Modo
            <select name="ventana_modo" defaultValue={p.ventana_modo}>
              <option value="fija">Fechas fijas</option>
              <option value="movil">Últimas N semanas hasta hoy</option>
            </select>
          </label>
          <label>Inicio (fija)<input type="date" name="ventana_inicio" defaultValue={p.ventana_inicio?.slice(0, 10) ?? ''} /></label>
          <label>Fin (fija)<input type="date" name="ventana_fin" defaultValue={p.ventana_fin?.slice(0, 10) ?? ''} /></label>
          <label>Semanas (móvil)<input type="number" name="ventana_movil_semanas" defaultValue={p.ventana_movil_semanas} min={4} /></label>
        </div>
        <label>Mes de planeación (vacío = mes actual)
          <input type="number" name="mes_planeacion" min={1} max={12} defaultValue={p.mes_planeacion ?? ''} />
        </label>
        {CAMPOS.map(([c, t, ayuda]) => (
          <label key={c}>{t}{ayuda && ` · ${ayuda}`}
            <input type="number" step="0.01" name={c} defaultValue={p[c]} required />
          </label>
        ))}
        <div><button type="submit">Guardar</button></div>
      </form>
    </>
  );
}
