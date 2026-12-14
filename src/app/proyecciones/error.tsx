'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export default function ErrorProyecciones({ reset }: { error: Error; reset: () => void }) {
  const [fallas, setFallas] = useState<string[] | null>(null);
  const [msg, setMsg] = useState('Revisando qué falla…');
  useEffect(() => { (async () => {
    const { data } = await supabase.auth.getSession();
    const r = await fetch('/api/proyecciones/diagnostico', { headers: { Authorization: `Bearer ${data.session?.access_token}` } });
    const j = await r.json().catch(() => ({ error: 'Respuesta no válida' }));
    if (j.error) setMsg(j.error); else { setFallas(j.fallas); setMsg(''); }
  })(); }, []);
  const esquema = fallas?.some((f) => /PGRST106|schema/i.test(f));
  return (
    <div className="max-w-2xl mx-auto my-16 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900 space-y-3">
      <p className="font-medium">Las proyecciones no se pudieron cargar.</p>
      {msg && <p className="text-sm">{msg}</p>}
      {esquema && <p className="text-sm">Supabase dejó de mostrar el esquema <b>inventario</b>. Ve a Project Settings → Data API → Exposed schemas, agrega <b>inventario</b> y guarda.</p>}
      {fallas && fallas.length > 0 && (
        <div className="text-xs bg-white/70 rounded-xl p-3 space-y-1"><p className="font-medium">Mándale esto a Claude:</p>{fallas.map((f) => <p key={f} className="font-mono break-all">{f}</p>)}</div>
      )}
      {fallas && fallas.length === 0 && <p className="text-sm">Ya todo responde bien. Dale a “Reintentar”.</p>}
      <button onClick={() => reset()} className="rounded-xl bg-carbon text-oro-claro px-4 py-2 text-sm">Reintentar</button>
    </div>
  );
}
