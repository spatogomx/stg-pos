/* eslint-disable @typescript-eslint/no-explicit-any */
import { leer } from '../../../lib/inventario/db';
import { Tabla } from '../componentes';

const QUE_HACER: Record<string, string> = {
  'Stock negativo': 'Se vendió más de lo que había según el último conteo. Falta un conteo, una entrada o un traspaso.',
  'Producto sin costo': 'Capturar el costo unitario: sin él no se puede valuar inventario ni pedidos.',
  'Producto sin marca': 'Asignar marca y tipo de surtido para que su alerta use el nivel de riesgo correcto.',
  'Venta sin importe': 'La plataforma mandó la venta sin precio: revisar ese ticket.',
  'Importación con error': 'La venta no entró al modelo. Corregir sucursal/SKU y volver a mandarla.',
  'Pedido atrasado': 'Ya pasó la fecha estimada y no se ha recibido completo.',
  'SKU del proveedor sin ligar': 'Código del proveedor Celestolite sin SKU de MasterPOS: ligarlo.',
};

export default async function Cuadre() {
  const filas = await leer('v_cuadre');
  const grupos = new Map<string, any[]>();
  for (const f of filas as any[]) grupos.set(f.revision, [...(grupos.get(f.revision) ?? []), f]);
  const importaciones = await leer('importacion_movimientos', (q) => q.order('id', { ascending: false }).limit(50));

  return (
    <>
      <p className="nota">Revisiones automáticas para que los números del modelo sean confiables.</p>
      {!filas.length && <div className="aviso">Todo cuadra: no hay ninguna alerta.</div>}
      {[...grupos.entries()].map(([revision, items]) => (
        <div key={revision} className="tarjeta">
          <b>{revision} ({items.length})</b>
          <p className="nota">{QUE_HACER[revision]}</p>
          <Tabla filas={items} columnas={[{ campo: 'detalle', titulo: 'Detalle' }, { campo: 'valor', titulo: 'Valor' }]} />
        </div>
      ))}

      <h2>Últimas ventas recibidas de la plataforma</h2>
      <Tabla
        filas={importaciones}
        columnas={[
          { campo: 'recibido_en', titulo: 'Recibido', formato: 'fecha' },
          { campo: 'lote', titulo: 'Lote' },
          { campo: 'fecha', titulo: 'Fecha venta' },
          { campo: 'sucursal', titulo: 'Sucursal' },
          { campo: 'sku', titulo: 'SKU' },
          { campo: 'tipo', titulo: 'Tipo' },
          { campo: 'cantidad', titulo: 'Cantidad' },
          { campo: 'ticket', titulo: 'Ticket' },
          { campo: 'estado', titulo: 'Estado', formato: 'etiqueta' },
          { campo: 'error', titulo: 'Motivo' },
        ]}
        vacio="Todavía no ha llegado ninguna venta desde la plataforma."
      />
    </>
  );
}
