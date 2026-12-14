'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';

// Si la persona tiene sesión en la app y permiso, abre el módulo sin pedir otra clave
export default function Activar() {
  const router = useRouter();
  const [msg, setMsg] = useState('Abriendo proyecciones…');
  useEffect(() => { (async () => {
    await supabase.auth.refreshSession().catch(() => null);
    const { data } = await supabase.auth.getSession();
    const t = data.session?.access_token;
    if (!t) return setMsg('Inicia sesión en la app para ver las proyecciones.');
    const r = await fetch('/api/proyecciones/acceso', { method: 'POST', headers: { Authorization: `Bearer ${t}` } });
    if (r.ok) router.refresh(); else setMsg((await r.json()).error || 'Sin acceso');
  })(); }, [router]);
  return <p className="p-10 text-center text-stone-500">{msg}</p>;
}
