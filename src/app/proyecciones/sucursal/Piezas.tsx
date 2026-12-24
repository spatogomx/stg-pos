'use client';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';

// Corregir piezas (solo Tom y Yuval): pide motivo y queda como ajuste manual en la bitácora
export default function Piezas({ ubicacion, producto, piezas }: { ubicacion: number; producto: number; piezas: number }) {
  const [actual, setActual] = useState(piezas);
  const [valor, setValor] = useState(String(piezas));
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState(false);
  const cambio = valor.trim() !== '' && Number(valor) !== actual;
  const guardar = async () => {
    setError('');
    const { error } = await supabase.rpc('fijar_piezas', { p_ubic: ubicacion, p_prod: producto, p_cantidad: Number(valor), p_motivo: motivo });
    if (error) return setError(error.message);
    setActual(Number(valor)); setMotivo(''); setOk(true);
  };
  return (
    <div style={{ display: 'grid', gap: 4, justifyItems: 'end' }}>
      <input value={valor} inputMode="numeric" onChange={(e) => { setValor(e.target.value.replace(/[^0-9]/g, '')); setOk(false); setError(''); }}
        title="Corregir piezas" style={{ width: 64, textAlign: 'right', padding: '3px 6px', color: actual < 0 ? 'var(--rojo)' : undefined, borderColor: ok ? '#16a34a' : cambio ? '#d97706' : undefined, fontWeight: cambio ? 600 : 400 }} />
      {cambio && <div style={{ display: 'flex', gap: 4 }}>
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (obligatorio)" style={{ width: 170, padding: '3px 6px' }} autoFocus />
        <button type="button" disabled={!motivo.trim()} onClick={guardar} style={{ padding: '3px 10px', borderRadius: 8 }}>Guardar</button>
        <button type="button" className="sec" onClick={() => { setValor(String(actual)); setMotivo(''); }} style={{ padding: '3px 8px', borderRadius: 8 }}>×</button>
      </div>}
      {error && <span style={{ color: 'var(--rojo)', fontSize: 12 }}>{error}</span>}
    </div>
  );
}
