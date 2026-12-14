/* eslint-disable @typescript-eslint/no-explicit-any */
import { leer } from '../../../lib/inventario/db';
import { Tabla } from '../componentes';

const ESTATUS = ['SIN STOCK', 'Riesgo', 'OK', 'Sobrestock', 'Esporádico', 'Esporádico sin stock', 'Sin rotación'];

export default async function Detalle({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const sucursales = await leer('sucursales', (q) => q.eq('tipo', 'tienda').eq('activa', true).order('nombre'));
  const filas = await leer('v_detalle_sku_sucursal', (q) => {
    if (sp.sucursal) q = q.eq('sucursal', sp.sucursal);
    if (sp.estatus) q = q.eq('estatus', sp.estatus);
    if (sp.buscar) q = q.or(`producto.ilike.%${sp.buscar.replace(/[%,()]/g, '')}%,sku.ilike.%${sp.buscar.replace(/[%,()]/g, '')}%`);
    return q.order('sucursal').order('semanas_cobertura', { nullsFirst: false }).limit(1000);
  });

  return (
    <>
      <p className="nota">
        Cobertura = cuántas semanas alcanza el stock en piso al ritmo de venta + testers de la ventana.
        Menos de 4 semanas = Riesgo; más de 26 = Sobrestock; menos de 0.25 piezas por semana = Esporádico.
      </p>
      <form className="filtros">
        <label>Sucursal
          <select name="sucursal" defaultValue={sp.sucursal ?? ''}>
            <option value="">Todas</option>
            {sucursales.map((s: any) => <option key={s.nombre}>{s.nombre}</option>)}
          </select>
        </label>
        <label>Estatus
          <select name="estatus" defaultValue={sp.estatus ?? ''}>
            <option value="">Todos</option>
            {ESTATUS.map((e) => <option key={e}>{e}</option>)}
          </select>
        </label>
        <label>Buscar producto o SKU
          <input name="buscar" defaultValue={sp.buscar ?? ''} />
        </label>
        <button type="submit">Filtrar</button>
      </form>
      <Tabla
        filas={filas}
        columnas={[
          { campo: 'sucursal', titulo: 'Sucursal' },
          { campo: 'sku', titulo: 'SKU' },
          { campo: 'producto', titulo: 'Producto' },
          { campo: 'unidades_vendidas', titulo: 'Vendidas', formato: 'num' },
          { campo: 'testers', titulo: 'Testers', formato: 'num' },
          { campo: 'demanda_semanal', titulo: 'Demanda / sem', formato: 'dec2' },
          { campo: 'stock_piso', titulo: 'Stock piso', formato: 'num' },
          { campo: 'semanas_cobertura', titulo: 'Semanas', formato: 'dec1' },
          { campo: 'estatus', titulo: 'Estatus', formato: 'etiqueta' },
          { campo: 'prioridad', titulo: 'Prioridad', formato: 'etiqueta' },
          { campo: 'nivel_riesgo', titulo: 'Riesgo de marca' },
        ]}
      />
    </>
  );
}
