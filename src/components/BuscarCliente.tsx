"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Btn, inputCls } from "./ui";

export type Cliente = { id: number; nombre: string; telefono: string | null };

export default function BuscarCliente({ valor, onElegir }: { valor: Cliente | null; onElegir: (c: Cliente | null) => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Cliente[]>([]);
  const [nuevo, setNuevo] = useState(false);
  const [n, setN] = useState({ nombre: "", telefono: "", email: "" });
  const [err, setErr] = useState("");

  useEffect(() => {
    const t = setTimeout(async () => {
      const s = q.trim();
      if (s.length < 3) { setRes([]); return; }
      const dig = s.replace(/\D/g, "");
      let qry = supabase.from("clientes").select("id,nombre,telefono").limit(10);
      qry = dig.length >= 4 ? qry.ilike("telefono", `%${dig}%`) : qry.ilike("nombre", `%${s}%`);
      const { data } = await qry;
      setRes((data as Cliente[]) || []);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const guardar = async () => {
    setErr("");
    if (!n.nombre.trim() || n.telefono.replace(/\D/g, "").length < 10) return setErr("Nombre y teléfono de 10 dígitos");
    const { data, error } = await supabase.from("clientes")
      .insert({ nombre: n.nombre.trim(), telefono: n.telefono.replace(/\D/g, ""), email: n.email || null })
      .select("id,nombre,telefono").single();
    if (error) return setErr(error.message);
    onElegir(data as Cliente); setNuevo(false); setN({ nombre: "", telefono: "", email: "" });
  };

  if (valor) return (
    <div className="flex items-center justify-between rounded-lg bg-teal-50 px-3 py-2">
      <span><b>{valor.nombre}</b> {valor.telefono && <span className="text-stone-500">· {valor.telefono}</span>}</span>
      <button className="text-sm underline" onClick={() => onElegir(null)}>Cambiar</button>
    </div>
  );

  if (nuevo) return (
    <div className="space-y-2">
      <input className={inputCls} placeholder="Nombre completo" value={n.nombre} onChange={(e) => setN({ ...n, nombre: e.target.value })} />
      <input className={inputCls} placeholder="Teléfono (10 dígitos)" inputMode="tel" value={n.telefono} onChange={(e) => setN({ ...n, telefono: e.target.value })} />
      <input className={inputCls} placeholder="Correo (opcional)" value={n.email} onChange={(e) => setN({ ...n, email: e.target.value })} />
      {err && <p className="text-sm text-red-700">{err}</p>}
      <div className="flex gap-2"><Btn onClick={guardar}>Guardar cliente</Btn><Btn tipo="secundario" onClick={() => setNuevo(false)}>Cancelar</Btn></div>
    </div>
  );

  return (
    <div>
      <div className="flex gap-2">
        <input className={inputCls} placeholder="Busca por nombre o teléfono" value={q} onChange={(e) => setQ(e.target.value)} />
        <Btn tipo="secundario" onClick={() => setNuevo(true)}>Nuevo</Btn>
      </div>
      {res.length > 0 && (
        <ul className="mt-1 divide-y rounded-lg border border-stone-200">
          {res.map((c) => (
            <li key={c.id}><button className="w-full px-3 py-2 text-left hover:bg-stone-50" onClick={() => { onElegir(c); setQ(""); }}>
              {c.nombre} <span className="text-stone-500">{c.telefono}</span></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}
