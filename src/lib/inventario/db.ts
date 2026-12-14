/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Conexión del lado del servidor. La llave service_role NUNCA debe llegar al navegador:
// solo se usa en Server Components, Server Actions y Route Handlers.
let client: SupabaseClient<any, 'inventario', any> | null = null;

export function db() {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error('Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en las variables de entorno de Vercel');
    }
    client = createClient<any, 'inventario', any>(url, key, {
      db: { schema: 'inventario' },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

export async function leer<T = Record<string, any>>(
  vista: string,
  armar?: (q: any) => any,
  columnas = '*',
): Promise<T[]> {
  let q: any = db().from(vista).select(columnas);
  if (armar) q = armar(q);
  const { data, error } = await q;
  if (error) throw new Error(`${vista}: ${error.message}`);
  return (data ?? []) as T[];
}

export const num = (v: unknown, dec = 0) =>
  v === null || v === undefined || v === ''
    ? '—'
    : Number(v).toLocaleString('es-MX', { minimumFractionDigits: dec, maximumFractionDigits: dec });

export const dinero = (v: unknown) =>
  v === null || v === undefined || v === ''
    ? '—'
    : Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

export const pct = (v: unknown) =>
  v === null || v === undefined || v === '' ? '—' : `${(Number(v) * 100).toFixed(0)}%`;

export const fecha = (v: unknown) =>
  v ? new Date(String(v).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
