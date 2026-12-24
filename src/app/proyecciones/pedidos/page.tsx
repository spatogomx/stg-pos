/* eslint-disable @typescript-eslint/no-explicit-any */
import { dineroSegun } from '@/lib/inventario/acceso';
import { leer, num, fecha } from '../../../lib/inventario/db';
import { Tabla, Etiqueta } from '../componentes';
import {
  crearPedidoSugerido, crearPedidoManual, agregarLinea, cambiarCantidad, cambiarEstatus, recibirLinea,
} from './acciones';

export default async function Pedidos({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const dinero = await dineroSegun();
  const sp = await searchParams;
  const sugerido = await leer('v_bodega_colchon', (q) => q.gt('pedido_sugerido', 0).order('marca').order('valor_pedido', { ascending: false }));
  const marcas = [...new Set(sugerido.map((s: any) => s.marca).filter(Boolean))].sort() as string[];
  const pedidos = await leer(
    'pedidos',
    (q) => q.neq('estatus', 'cancelado').order('fecha_pedido', { ascending: false }).order('id', { ascending: false }).limit(30),
    '*, pedido_lineas(*, productos(nombre))',
  );
  const totalSugerido = sugerido.reduce((s: number, r: any) => s + Number(r.valor_pedido ?? 0), 0);

  return (
    <>
      {sp.msg && <div className={sp.msg.startsWith('Error') ? 'error' : 'aviso'}>{sp.msg}</div>}

      <h2>Pedido sugerido por el modelo ({sugerido.length} SKUs · {dinero(totalSugerido)} a costo)</h2>
      <p className="nota">
        Se pide cuando stock disponible (tiendas + Storage) + lo que viene en camino llega al punto de reorden
        (colchón para el tiempo de surtido + 4 semanas). La cantidad llena hasta el stock máximo
        (+ semanas de cobertura objetivo). Ya considera la temporada del mes de planeación.
      </p>
      <form action={crearPedidoSugerido} className="filtros">
        <label>Solo esta marca
          <select name="marca" defaultValue="">
            <option value="">Todas</option>
            {marcas.map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <label>Proveedor (opcional)
          <input name="proveedor" />
        </label>
        <button type="submit">Crear pedido en borrador con lo sugerido</button>
      </form>
      <Tabla
        filas={sugerido}
        columnas={[
          { campo: 'accion', titulo: 'Acción', formato: 'etiqueta' },
          { campo: 'marca', titulo: 'Marca' },
          { campo: 'sku', titulo: 'SKU' },
          { campo: 'producto', titulo: 'Producto' },
          { campo: 'stock_tiendas', titulo: 'Tiendas', formato: 'num' },
          { campo: 'storage', titulo: 'Storage', formato: 'num' },
          { campo: 'en_transito', titulo: 'En tránsito', formato: 'num' },
          { campo: 'demanda_ajustada', titulo: 'Demanda / sem (temporada)', formato: 'dec1' },
          { campo: 'punto_reorden', titulo: 'Punto reorden', formato: 'num' },
          { campo: 'stock_maximo', titulo: 'Stock máximo', formato: 'num' },
          { campo: 'pedido_sugerido', titulo: 'Pedir', formato: 'num' },
          { campo: 'valor_pedido', titulo: 'Costo', formato: 'dinero' },
        ]}
        vacio="Hoy no hay nada que pedir."
      />

      <h2>Pedidos</h2>
      <form action={crearPedidoManual} className="filtros">
        <label>Folio<input name="folio" placeholder="Opcional" /></label>
        <label>Proveedor<input name="proveedor" /></label>
        <label>Llega aprox.<input type="date" name="fecha_estimada" /></label>
        <button className="sec" type="submit">Nuevo pedido vacío</button>
      </form>

      {pedidos.map((p: any) => {
        const total = (p.pedido_lineas ?? []).reduce((s: number, l: any) => s + Number(l.cantidad_pedida) * Number(l.costo_unitario ?? 0), 0);
        return (
          <div className="tarjeta" key={p.id}>
            <div className="fila" style={{ justifyContent: 'space-between' }}>
              <div className="fila">
                <b>{p.folio}</b> <Etiqueta texto={p.estatus} />
                <span className="nota" style={{ margin: 0 }}>
                  {p.proveedor ?? 'Sin proveedor'} · pedido {fecha(p.fecha_pedido)} · llega {fecha(p.fecha_estimada)} · destino {p.destino} · {dinero(total)}
                </span>
              </div>
              <div className="fila">
                {p.estatus === 'borrador' && (
                  <form action={cambiarEstatus}>
                    <input type="hidden" name="pedido_id" value={p.id} />
                    <input type="hidden" name="estatus" value="enviado" />
                    <button type="submit">Marcar como enviado</button>
                  </form>
                )}
                {['borrador', 'enviado'].includes(p.estatus) && (
                  <form action={cambiarEstatus}>
                    <input type="hidden" name="pedido_id" value={p.id} />
                    <input type="hidden" name="estatus" value="cancelado" />
                    <button className="peligro" type="submit">Cancelar</button>
                  </form>
                )}
              </div>
            </div>
            <div className="tabla" style={{ marginTop: 10 }}>
              <table>
                <thead>
                  <tr><th>SKU</th><th>Producto</th><th className="n">Pedido</th><th className="n">Recibido</th><th className="n">Costo</th><th></th></tr>
                </thead>
                <tbody>
                  {(p.pedido_lineas ?? []).map((l: any) => (
                    <tr key={l.id}>
                      <td>{l.sku}</td>
                      <td>{l.productos?.nombre}</td>
                      <td className="n">
                        {p.estatus === 'borrador' ? (
                          <form action={cambiarCantidad} className="fila" style={{ justifyContent: 'end' }}>
                            <input type="hidden" name="linea_id" value={l.id} />
                            <input type="number" name="cantidad" defaultValue={Number(l.cantidad_pedida)} min={0} step={1} />
                            <button className="sec" type="submit">Guardar</button>
                          </form>
                        ) : num(l.cantidad_pedida)}
                      </td>
                      <td className="n">{num(l.cantidad_recibida)}</td>
                      <td className="n">{dinero(Number(l.cantidad_pedida) * Number(l.costo_unitario ?? 0))}</td>
                      <td>
                        {['enviado', 'recibido_parcial'].includes(p.estatus) && Number(l.cantidad_recibida) < Number(l.cantidad_pedida) && (
                          <form action={recibirLinea} className="fila">
                            <input type="hidden" name="linea_id" value={l.id} />
                            <input type="number" name="cantidad" min={1} step={1}
                              defaultValue={Number(l.cantidad_pedida) - Number(l.cantidad_recibida)} />
                            <button type="submit">Recibir</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {p.estatus === 'borrador' && (
              <form action={agregarLinea} className="filtros" style={{ marginTop: 10 }}>
                <input type="hidden" name="pedido_id" value={p.id} />
                <label>SKU<input name="sku" required /></label>
                <label>Cantidad<input type="number" name="cantidad" min={1} step={1} required /></label>
                <button className="sec" type="submit">Agregar producto</button>
              </form>
            )}
          </div>
        );
      })}
      {!pedidos.length && <p className="nota">Todavía no hay pedidos registrados.</p>}
      <p className="nota">Escribir 0 en la cantidad de un borrador quita el producto del pedido.</p>
    </>
  );
}
