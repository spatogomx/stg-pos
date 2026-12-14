'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { db } from '../../../lib/inventario/db';
import { tieneAcceso } from '../../../lib/inventario/acceso';

async function exigirAcceso() {
  if (!(await tieneAcceso())) throw new Error('Sin acceso');
}

const volver = (msg?: string) => {
  revalidatePath('/proyecciones', 'layout');
  redirect('/proyecciones/pedidos' + (msg ? `?msg=${encodeURIComponent(msg)}` : ''));
};

export async function crearPedidoSugerido(formData: FormData) {
  await exigirAcceso();
  const marca = String(formData.get('marca') || '') || null;
  const proveedor = String(formData.get('proveedor') || '') || null;
  const { error } = await db().rpc('crear_pedido_sugerido', { p_proveedor: proveedor, p_marca: marca });
  volver(error ? `Error: ${error.message}` : 'Pedido creado en borrador. Revisa las cantidades y márcalo como enviado.');
}

export async function crearPedidoManual(formData: FormData) {
  await exigirAcceso();
  const { error } = await db().from('pedidos').insert({
    folio: String(formData.get('folio') || '') || `PED-${Date.now()}`,
    proveedor: String(formData.get('proveedor') || '') || null,
    fecha_estimada: String(formData.get('fecha_estimada') || '') || null,
    estatus: 'borrador',
  });
  volver(error ? `Error: ${error.message}` : 'Pedido creado.');
}

export async function agregarLinea(formData: FormData) {
  await exigirAcceso();
  const pedido_id = Number(formData.get('pedido_id'));
  const skuRaw = String(formData.get('sku') ?? '').trim();
  const sku = /^\d{1,7}$/.test(skuRaw) ? skuRaw.padStart(8, '0') : skuRaw;
  const cantidad = Number(formData.get('cantidad'));
  const { data: prod } = await db().from('productos').select('costo_unitario').eq('sku', sku).maybeSingle();
  if (!prod) return volver(`Error: el SKU ${sku} no existe en el catálogo`);
  const { error } = await db().from('pedido_lineas').upsert(
    { pedido_id, sku, cantidad_pedida: cantidad, costo_unitario: prod.costo_unitario },
    { onConflict: 'pedido_id,sku' },
  );
  volver(error ? `Error: ${error.message}` : undefined);
}

export async function cambiarCantidad(formData: FormData) {
  await exigirAcceso();
  const id = Number(formData.get('linea_id'));
  const cantidad = Number(formData.get('cantidad'));
  const { error } = cantidad > 0
    ? await db().from('pedido_lineas').update({ cantidad_pedida: cantidad }).eq('id', id)
    : await db().from('pedido_lineas').delete().eq('id', id);
  volver(error ? `Error: ${error.message}` : undefined);
}

export async function cambiarEstatus(formData: FormData) {
  await exigirAcceso();
  const id = Number(formData.get('pedido_id'));
  const estatus = String(formData.get('estatus'));
  if (!['enviado', 'cancelado', 'borrador'].includes(estatus)) return volver('Error: estatus no permitido');
  const { error } = await db().from('pedidos').update({ estatus }).eq('id', id);
  volver(error ? `Error: ${error.message}` : `Pedido marcado como ${estatus}.`);
}

export async function recibirLinea(formData: FormData) {
  await exigirAcceso();
  const { error } = await db().rpc('recibir_pedido_linea', {
    p_linea_id: Number(formData.get('linea_id')),
    p_cantidad: Number(formData.get('cantidad')),
  });
  volver(error ? `Error: ${error.message}` : 'Recepción registrada: ya entró al inventario de Storage.');
}
