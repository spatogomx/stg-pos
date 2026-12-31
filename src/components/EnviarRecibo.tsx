"use client";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

// Manda al cliente la liga de su recibo por WhatsApp o SMS
export default function EnviarRecibo({ token, codigo, telefono, nombre, tapado }: { token: string; codigo: string; telefono: string; nombre: string; tapado?: string | null }) {
  const [tel, setTel] = useState(telefono.replace(/\D/g, "").slice(-10));
  const [copiado, setCopiado] = useState(false);
  const liga = typeof window !== "undefined" ? `${window.location.origin}/r/${token}` : "";
  const texto = `Hola${nombre ? ` ${nombre.split(" ")[0]}` : ""}, gracias por tu compra en Spa To Go. Aquí está tu recibo ${codigo}: ${liga}`;
  const valido = tel.length === 10;
  return (
    <div className="space-y-2 rounded-2xl border border-linea bg-white p-3 text-sm">
      <div className="font-medium">Enviar recibo al cliente</div>
      <div className="flex items-center gap-2">
        <span className="text-stone-500">+52</span>
        <input className="flex-1 rounded-lg border border-linea px-2 py-1.5" inputMode="numeric" placeholder="10 dígitos" value={tel}
          onChange={(e) => setTel(e.target.value.replace(/\D/g, "").slice(0, 10))} />
      </div>
      {!telefono && tapado && <p className="text-xs text-stone-500">Su teléfono termina en {tapado.slice(-4)}. Pídeselo para mandarle el recibo.</p>}
      <div className="grid grid-cols-2 gap-2">
        <a aria-disabled={!valido} className={`rounded-xl px-3 py-2 text-center text-white ${valido ? "bg-[#1f8a4c]" : "pointer-events-none bg-stone-300"}`}
          href={`https://wa.me/52${tel}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer">WhatsApp</a>
        <a aria-disabled={!valido} className={`rounded-xl px-3 py-2 text-center ${valido ? "bg-carbon text-oro-claro" : "pointer-events-none bg-stone-300 text-white"}`}
          href={`sms:+52${tel}?&body=${encodeURIComponent(texto)}`}>Mensaje (SMS)</a>
      </div>
      <button className="w-full text-xs text-stone-500 underline" onClick={() => { navigator.clipboard.writeText(liga); setCopiado(true); }}>{copiado ? "Liga copiada" : "Copiar liga del recibo"}</button>
    </div>
  );
}

// Teléfono completo solo si le toca a quien consulta; si no, solo los últimos 4 dígitos
export type Contacto = { token: string; codigo: string; nombre: string | null; telefono: string | null; tapado: string | null };

// Igual, pero busca solo los datos de la venta (para la pantalla de venta terminada y el detalle del ticket)
export function EnviarReciboDeVenta({ ventaId, cliente }: { ventaId: number; cliente?: SupabaseClient }) {
  const [v, setV] = useState<{ token: string; codigo: string; tel: string; nombre: string; tapado: string | null } | null>(null);
  useEffect(() => {
    (cliente || supabase).rpc("contacto_de_venta", { p_venta: ventaId, p_identificado: !!cliente }).then(({ data }) => {
      const c = data as Contacto | null;
      if (c?.token) setV({ token: c.token, codigo: c.codigo, tel: c.telefono || "", nombre: c.nombre || "", tapado: c.tapado });
    });
  }, [ventaId, cliente]);
  if (!v) return null;
  return <EnviarRecibo token={v.token} codigo={v.codigo} telefono={v.tel} nombre={v.nombre} tapado={v.tapado} />;
}
