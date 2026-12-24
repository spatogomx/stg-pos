'use client';
import { useState } from 'react';
import { guardarMinMax } from './acciones';

// Casilla de mínimo / máximo: vacía = se usa el proyectado (se ve en gris)
export default function Editable({ ubicacion, producto, campo, manual, proyectado }: { ubicacion: number; producto: number; campo: 'minimo' | 'maximo'; manual: number; proyectado: number }) {
  const [valor, setValor] = useState(manual ? String(manual) : '');
  const [estado, setEstado] = useState<'' | 'ok' | 'error'>('');
  const guardar = async () => {
    const n = valor.trim() === '' ? 0 : Number(valor);
    if (n === manual) return;
    const r = await guardarMinMax(ubicacion, producto, campo, n);
    setEstado('error' in r ? 'error' : 'ok');
    if (!('error' in r) && n === 0) setValor('');
  };
  return (
    <input
      value={valor} inputMode="numeric" placeholder={proyectado ? String(proyectado) : '—'}
      title={valor ? 'Fijado a mano. Bórralo para usar el proyectado.' : `Proyectado: ${proyectado || 'sin venta'}. Escribe un número para fijarlo.`}
      onChange={(e) => { setValor(e.target.value.replace(/[^0-9]/g, '')); setEstado(''); }}
      onBlur={guardar} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      style={{ width: 64, textAlign: 'right', padding: '3px 6px', borderColor: estado === 'ok' ? '#16a34a' : estado === 'error' ? '#dc2626' : undefined, fontWeight: valor ? 600 : 400 }}
    />
  );
}
