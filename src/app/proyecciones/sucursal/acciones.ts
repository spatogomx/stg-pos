'use server';
import { createClient } from '@supabase/supabase-js';
import { tieneAcceso } from '../../../lib/inventario/acceso';

// Mínimo / máximo fijado a mano para un producto en una sucursal (0 = usar el proyectado)
export async function guardarMinMax(ubicacion: number, producto: number, campo: 'minimo' | 'maximo', valor: number) {
  if (!(await tieneAcceso())) return { error: 'Sin acceso' };
  if (!['minimo', 'maximo'].includes(campo) || !Number.isInteger(valor) || valor < 0 || valor > 100000) return { error: 'Valor inválido' };
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { error } = await sb.from('inventario').update({ [campo]: valor }).eq('ubicacion_id', ubicacion).eq('producto_id', producto);
  return error ? { error: error.message } : { ok: true };
}
