/* eslint-disable @typescript-eslint/no-explicit-any */
import { dineroSegun } from '@/lib/inventario/acceso';
import { leer, num, fecha } from '../../../lib/inventario/db';
import { Tabla } from '../componentes';

const MESES = ['', 'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export default async function Proyeccion({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const dinero = await dineroSegun();
  const sp = await searchParams;
  const temporadas = await leer('v_temporadas', (q) => q.order('mes'));
  const quiebres = await leer('v_proyeccion_quiebre', (q) => q.not('mes_quiebre', 'is', null).order('mes_quiebre').limit(80));
  const empresa = await leer('v_proyeccion_empresa', (q) => q.order('mes_inicio'));
  const sku = sp.sku?.trim();
  const skuNorm = sku && /^\d{1,7}$/.test(sku) ? sku.padStart(8, '0') : sku;
  const detalleSku = skuNorm ? await leer('v_proyeccion_mensual', (q) => q.eq('sku', skuNorm).order('mes_inicio')) : [];

  return (
    <>
      <h2>Demanda proyectada de la empresa (12 meses)</h2>
      <p className="nota">
        Ritmo de venta + testers de la ventana × índice de temporada de cada mes (2024-2025, tiendas comparables).
        Sirve para planear compras y flujo de efectivo.
      </p>
      <div className="tabla">
        <table>
          <thead><tr><th>Mes</th><th className="n">Índice</th><th className="n">Piezas</th><th className="n">Costo de reponerlas</th></tr></thead>
          <tbody>
            {empresa.map((v: any) => (
              <tr key={v.mes_inicio}>
                <td>{MESES[v.mes]} {String(v.mes_inicio).slice(0, 4)}</td>
                <td className="n">{num(v.indice_temporada, 2)}</td>
                <td className="n">{num(v.piezas)}</td>
                <td className="n">{dinero(v.costo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>¿Cuándo se acaba cada producto si no se pide nada?</h2>
      <Tabla
        filas={quiebres}
        columnas={[
          { campo: 'mes_quiebre', titulo: 'Se acaba en', formato: 'fecha' },
          { campo: 'sku', titulo: 'SKU' },
          { campo: 'producto', titulo: 'Producto' },
          { campo: 'marca', titulo: 'Marca' },
        ]}
        vacio="Ningún producto se acaba en los próximos 12 meses."
      />

      <h2>Proyección de un SKU</h2>
      <form className="filtros">
        <label>SKU<input name="sku" defaultValue={sku ?? ''} placeholder="00000074" /></label>
        <button type="submit">Ver</button>
      </form>
      {sku && (
        <Tabla
          filas={detalleSku}
          columnas={[
            { campo: 'mes_inicio', titulo: 'Mes', formato: 'fecha' },
            { campo: 'indice_temporada', titulo: 'Índice', formato: 'dec2' },
            { campo: 'demanda_proyectada', titulo: 'Demanda', formato: 'dec1' },
            { campo: 'stock_proyectado_fin_mes', titulo: 'Stock al cierre (sin pedir)', formato: 'dec1' },
          ]}
          vacio="Ese SKU no tiene venta en la ventana o no existe."
        />
      )}

      <h2>Temporadas</h2>
      <Tabla
        filas={temporadas}
        columnas={[
          { campo: 'nombre', titulo: 'Mes' },
          { campo: 'indice_promedio', titulo: 'Índice', formato: 'dec2' },
          { campo: 'temporada', titulo: 'Temporada', formato: 'etiqueta' },
          { campo: 'venta_empresa_2024', titulo: 'Empresa 2024', formato: 'dinero' },
          { campo: 'venta_empresa_2025', titulo: 'Empresa 2025', formato: 'dinero' },
          { campo: 'variacion_25_vs_24', titulo: 'Var. 25 vs 24', formato: 'pct' },
        ]}
      />
      <p className="nota">Índice 1.00 = mes promedio. ALTA = 10% o más arriba; BAJA = 10% o más abajo.</p>
    </>
  );
}
