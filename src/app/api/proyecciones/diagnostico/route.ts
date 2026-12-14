import { NextResponse } from 'next/server';
import { admin } from '@/lib/server/supabaseAdmin';
import { db } from '@/lib/inventario/db';

export const dynamic = 'force-dynamic';

const OBJETOS = ['parametros', 'sucursales', 'productos', 'pedidos', 'pedido_lineas', 'importacion_movimientos',
  'v_resumen', 'v_detalle_sku_sucursal', 'v_bodega_colchon', 'v_top_skus', 'v_traspasos_sugeridos', 'v_proyeccion_mensual',
  'v_proyeccion_empresa', 'v_proyeccion_quiebre', 'v_cumplimiento_metas', 'v_cuadre', 'v_factor_temporada', 'v_parametros_calc', 'v_temporadas'];

// Revisa qué parte del módulo de proyecciones falla y regresa el mensaje real
export async function GET(req: Request) {
  const token = req.headers.get('authorization')?.replace('Bearer ', '');
  const sb = admin();
  const { data: a } = await sb.auth.getUser(token || '');
  if (!a.user) return NextResponse.json({ error: 'Sin sesión' }, { status: 401 });
  const { data: u } = await sb.from('usuarios').select('rol,asigna_mercancia').eq('auth_id', a.user.id).maybeSingle();
  if (!u || (u.rol !== 'admin' && !u.asigna_mercancia)) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const fallas: string[] = [];
  for (const o of OBJETOS) {
    const { error } = await db().from(o).select('*').limit(1);
    if (error) fallas.push(`${o}: ${error.code ?? ''} ${error.message}`);
  }
  return NextResponse.json({ fallas });
}
