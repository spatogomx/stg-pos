/* eslint-disable @typescript-eslint/no-explicit-any */
import { dineroSegun } from '@/lib/inventario/acceso';
import { leer } from '../../../lib/inventario/db';
import { Tabla } from '../componentes';

export default async function Rotacion() {
  const dinero = await dineroSegun();
  const top = await leer('v_top_skus', (q) => q.order('posicion').limit(60));
  const traspasos = await leer('v_traspasos_sugeridos', (q) => q.order('valor_movido', { ascending: false }));
  const excedentes = await leer('v_bodega_colchon', (q) => q.gt('excedente', 0).order('valor_excedente', { ascending: false }).limit(25));
  const totalTraspaso = traspasos.reduce((s: number, r: any) => s + Number(r.valor_movido ?? 0), 0);

  return (
    <>
      <h2>Qué se mueve: SKUs por venta (Pareto)</h2>
      <p className="nota">% acumulado muestra cuántos productos hacen la mayor parte de la venta de la ventana.</p>
      <Tabla
        filas={top}
        columnas={[
          { campo: 'posicion', titulo: '#', formato: 'num' },
          { campo: 'sku', titulo: 'SKU' },
          { campo: 'producto', titulo: 'Producto' },
          { campo: 'marca', titulo: 'Marca' },
          { campo: 'demanda_semanal', titulo: 'Piezas / sem', formato: 'dec1' },
          { campo: 'venta_ventana', titulo: 'Venta', formato: 'dinero' },
          { campo: 'pct_venta', titulo: '% venta', formato: 'pct' },
          { campo: 'pct_acumulado', titulo: '% acumulado', formato: 'pct' },
        ]}
      />

      <h2>Traspasos sugeridos entre sucursales ({traspasos.length} · {dinero(totalTraspaso)} a costo)</h2>
      <p className="nota">
        Producto que no rota o sobra en una sucursal, hacia la que más lo vende. En origen se deja lo que vende en
        8 semanas. Solo aparece cuando Storage no alcanza para resurtir el destino.
      </p>
      <Tabla
        filas={traspasos}
        columnas={[
          { campo: 'sku', titulo: 'SKU' },
          { campo: 'producto', titulo: 'Producto' },
          { campo: 'de_sucursal', titulo: 'De' },
          { campo: 'stock_origen', titulo: 'Stock origen', formato: 'num' },
          { campo: 'demanda_origen', titulo: 'Demanda origen / sem', formato: 'dec2' },
          { campo: 'a_sucursal', titulo: 'A' },
          { campo: 'stock_destino', titulo: 'Stock destino', formato: 'num' },
          { campo: 'demanda_destino', titulo: 'Demanda destino / sem', formato: 'dec2' },
          { campo: 'piezas_a_mover', titulo: 'Mover', formato: 'num' },
          { campo: 'valor_movido', titulo: 'Valor', formato: 'dinero' },
        ]}
        vacio="No hay traspasos que convengan hoy."
      />

      <h2>Dinero parado: excedente sobre el stock máximo</h2>
      <p className="nota">Candidatos a promoción o a no volver a pedir.</p>
      <Tabla
        filas={excedentes}
        columnas={[
          { campo: 'sku', titulo: 'SKU' },
          { campo: 'producto', titulo: 'Producto' },
          { campo: 'stock_disponible', titulo: 'Disponible', formato: 'num' },
          { campo: 'stock_maximo', titulo: 'Máximo', formato: 'num' },
          { campo: 'excedente', titulo: 'Excedente', formato: 'num' },
          { campo: 'semanas_cobertura', titulo: 'Semanas de cobertura', formato: 'dec1' },
          { campo: 'valor_excedente', titulo: 'Valor parado', formato: 'dinero' },
        ]}
      />
    </>
  );
}
