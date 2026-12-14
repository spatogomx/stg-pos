import 'server-only';
import { cookies } from 'next/headers';
import { createHmac, timingSafeEqual } from 'crypto';

// Acceso al módulo de proyecciones con la misma sesión de la app:
// el navegador manda su token, el servidor revisa que sea Tom, Yuval, Gustavo (o admin)
// y deja una cookie firmada que dura 12 horas.
const COOKIE = 'proy_acceso';
const secreto = () => process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const firma = (txt: string) => createHmac('sha256', secreto()).update(`proyecciones:${txt}`).digest('hex');

export async function tieneAcceso() {
  const v = (await cookies()).get(COOKIE)?.value;
  if (!v || !secreto()) return false;
  const [uid, exp, f] = v.split('.');
  if (!uid || !exp || !f || Number(exp) < Date.now()) return false;
  const esperada = firma(`${uid}.${exp}`);
  return f.length === esperada.length && timingSafeEqual(Buffer.from(f), Buffer.from(esperada));
}

export async function darAcceso(usuarioId: string) {
  const exp = Date.now() + 12 * 3600 * 1000;
  (await cookies()).set(COOKIE, `${usuarioId}.${exp}.${firma(`${usuarioId}.${exp}`)}`, {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 12 * 3600,
  });
}
