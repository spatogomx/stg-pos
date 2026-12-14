import { NextResponse } from 'next/server';
import { admin, usuarioDeToken } from '@/lib/server/supabaseAdmin';
import { darAcceso } from '@/lib/inventario/acceso';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const yo = await usuarioDeToken(req.headers.get('authorization')?.replace('Bearer ', ''));
  if (!yo) return NextResponse.json({ error: 'Sin sesión' }, { status: 401 });
  const { data: u } = await admin().from('usuarios').select('rol,asigna_mercancia').eq('id', yo.id).single();
  if (!u || (u.rol !== 'admin' && !u.asigna_mercancia)) return NextResponse.json({ error: 'Solo Tom, Yuval y Gustavo' }, { status: 403 });
  await darAcceso(yo.id);
  return NextResponse.json({ ok: true });
}
