import 'server-only';
import { cookies } from 'next/headers';
import { createHmac, timingSafeEqual } from 'crypto';

// Acceso al módulo de proyecciones con la misma sesión de la app:
// el navegador manda su token, el servidor revisa que sea Tom, Yuval, Gustavo (o admin)
// y deja una cookie firmada que dura 12 horas.
const COOKIE = 'proy_acceso';
const secreto = () => process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const firma = (txt: string) => createHmac('sha256', secreto()).update(`proyecciones:${txt}`).digest('hex');

// Devuelve el rol de quien entró (admin o logistica) o null si no tiene acceso
export async function rolAcceso(): Promise<string | null> {
  const v = (await cookies()).get(COOKIE)?.value;
  if (!v || !secreto()) return null;
  const partes = v.split('.');
  // formato nuevo uid.exp.rol.firma; el anterior (uid.exp.firma) solo lo tenía administración
  const [uid, exp] = partes; const rol = partes.length === 4 ? partes[2] : 'admin'; const f = partes[partes.length - 1];
  if (!uid || !exp || !f || Number(exp) < Date.now()) return null;
  const esperada = firma(partes.length === 4 ? `${uid}.${exp}.${rol}` : `${uid}.${exp}`);
  return f.length === esperada.length && timingSafeEqual(Buffer.from(f), Buffer.from(esperada)) ? rol : null;
}
export async function tieneAcceso() { return (await rolAcceso()) !== null; }
// Costos y montos solo para administración
export async function verCostos() { return (await rolAcceso()) === 'admin'; }

export async function darAcceso(usuarioId: string, rol = 'admin') {
  const exp = Date.now() + 12 * 3600 * 1000;
  (await cookies()).set(COOKIE, `${usuarioId}.${exp}.${rol}.${firma(`${usuarioId}.${exp}.${rol}`)}`, {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 12 * 3600,
  });
}

// Formato de dinero que respeta quién ve costos
export async function dineroSegun() {
  const { dinero } = await import('./db');
  return (await verCostos()) ? dinero : (_v: unknown) => '—';
}
