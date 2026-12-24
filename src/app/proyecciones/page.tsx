import { leer, num, fecha } from '../../lib/inventario/db';
import { dineroSegun } from '@/lib/inventario/acceso';
import { Tabla, Kpi } from './componentes';

export default async function Resumen() {
  const dinero = await dineroSegun();
  const [r] = await leer('v_resumen');
  const urgentes = await leer('v_detalle_sku_sucursal', (q) =>
    q.in('estatus', ['SIN STOCK', 'Riesgo']).order('prioridad').order('semanas_cobertura', { nullsFirst: true }).limit(40),
  );
  const pedir = await leer('v_bodega_colchon', (q) =>
    q.gt('pedido_sugerido', 0).order('valor_pedido', { ascending: false }).limit(15),
  );

  return (
    <>
      <p className="nota">
        Ventana de análisis: {fecha(r?.ventana_inicio)} a {fecha(r?.ventana_fin)} · factor de temporada aplicado: {num(r?.factor_temporada, 2)}.
        Todo se recalcula solo cada vez que entra una venta, un conteo o un pedido.
      </p>
      <div className="kpis">
        <Kpi titulo="SKU-sucursal sin stock" valor={num(r?.sku_sucursal_sin_stock)} />
        <Kpi titulo="SKU-sucursal en riesgo (<4 sem.)" valor={num(r?.sku_sucursal_en_riesgo)} />
        <Kpi titulo="Prioridad ALTA (Gratiae)" valor={num(r?.prioridad_alta)} />
        <Kpi titulo="SKUs por pedir" valor={num(r?.skus_por_pedir)} />
        <Kpi titulo="Pedido sugerido a costo" valor={dinero(r?.valor_pedido_sugerido)} />
        <Kpi titulo="Inventario a costo" valor={dinero(r?.valor_inventario)} />
        <Kpi titulo="Dinero parado (excedente)" valor={dinero(r?.valor_excedente)} />
        <Kpi titulo="Alertas de cuadre" valor={num(r?.alertas_cuadre)} />
      </div>

      <h2>Lo más urgente en piso</h2>
      <Tabla
        filas={urgentes}
        columnas={[
          { campo: 'prioridad', titulo: 'Prioridad', formato: 'etiqueta' },
          { campo: 'estatus', titulo: 'Estatus', formato: 'etiqueta' },
          { campo: 'sucursal', titulo: 'Sucursal' },
          { campo: 'sku', titulo: 'SKU' },
          { campo: 'producto', titulo: 'Producto' },
          { campo: 'stock_piso', titulo: 'Stock', formato: 'num' },
          { campo: 'demanda_semanal', titulo: 'Venta+testers / sem', formato: 'dec1' },
          { campo: 'semanas_cobertura', titulo: 'Semanas', formato: 'dec1' },
        ]}
        vacio="Nada urgente: ninguna sucursal está en cero ni por debajo de 4 semanas."
      />

      <h2>Pedidos sugeridos más grandes</h2>
      <Tabla
        filas={pedir}
        columnas={[
          { campo: 'accion', titulo: 'Acción', formato: 'etiqueta' },
          { campo: 'sku', titulo: 'SKU' },
          { campo: 'producto', titulo: 'Producto' },
          { campo: 'marca', titulo: 'Marca' },
          { campo: 'stock_disponible', titulo: 'Disponible', formato: 'num' },
          { campo: 'en_transito', titulo: 'En tránsito', formato: 'num' },
          { campo: 'pedido_sugerido', titulo: 'Pedir', formato: 'num' },
          { campo: 'valor_pedido', titulo: 'Costo', formato: 'dinero' },
        ]}
      />
    </>
  );
}
