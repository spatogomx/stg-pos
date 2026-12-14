import { NextResponse } from 'next/server';
import { usuarioDeToken } from '@/lib/server/supabaseAdmin';
import { SQL_PROYECCIONES } from '@/lib/server/sqlProyecciones';

export const dynamic = 'force-dynamic';

// Solo admin: entrega el SQL de instalación de proyecciones para pegarlo en Supabase
export async function GET(req: Request) {
  const yo = await usuarioDeToken(req.headers.get('authorization')?.replace('Bearer ', ''));
  if (!yo || yo.rol !== 'admin') return NextResponse.json({ error: 'Solo administración' }, { status: 403 });
  const paso = new URL(req.url).searchParams.get('paso') || '';
  const sql = SQL_PROYECCIONES[paso];
  if (!sql) return NextResponse.json({ error: 'Paso no válido' }, { status: 400 });
  return new NextResponse(sql, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}
