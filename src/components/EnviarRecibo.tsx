"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// Manda al cliente la liga de su recibo por WhatsApp o SMS
export default function EnviarRecibo({ token, codigo, telefono, nombre }: { token: string; codigo: string; telefono: string; nombre: string }) {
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

// Igual, pero busca solo los datos de la venta (para la pantalla de venta terminada y el detalle del ticket)
export function EnviarReciboDeVenta({ ventaId }: { ventaId: number }) {
  const [v, setV] = useState<{ token: string; codigo: string; tel: string; nombre: string } | null>(null);
  useEffect(() => {
    supabase.from("ventas").select("token,codigo,cliente_nombre,clientes(nombre,telefono)").eq("id", ventaId).single().then(({ data }) => {
      if (!data?.token) return;
      const c = data.clientes as unknown as { nombre: string; telefono: string | null } | null;
      setV({ token: data.token, codigo: data.codigo, tel: c?.telefono || "", nombre: c?.nombre || data.cliente_nombre || "" });
    });
  }, [ventaId]);
  if (!v) return null;
  return <EnviarRecibo token={v.token} codigo={v.codigo} telefono={v.tel} nombre={v.nombre} />;
}
