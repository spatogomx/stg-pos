import { NextResponse } from 'next/server';
import { admin } from '@/lib/server/supabaseAdmin';
import { darAcceso } from '@/lib/inventario/acceso';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return NextResponse.json({ error: 'Sin sesión: el navegador no mandó tu sesión. Cierra sesión y vuelve a entrar.' }, { status: 401 });
  const sb = admin();
  const { data: a, error: ea } = await sb.auth.getUser(token);
  if (!a.user) return NextResponse.json({ error: `Sin sesión (auth): ${ea?.message ?? 'token no válido'}. Cierra sesión y vuelve a entrar.` }, { status: 401 });
  const { data: u, error: eu } = await sb.from('usuarios').select('id,rol,activo,asigna_mercancia').eq('auth_id', a.user.id).maybeSingle();
  if (eu) return NextResponse.json({ error: `Error leyendo usuarios: ${eu.message}` }, { status: 500 });
  if (!u || !u.activo) return NextResponse.json({ error: 'Tu usuario no está activo en la app.' }, { status: 401 });
  if (u.rol !== 'admin' && u.rol !== 'logistica') return NextResponse.json({ error: 'Solo administración y logística' }, { status: 403 });
  await darAcceso(u.id, u.rol);
  return NextResponse.json({ ok: true });
}
