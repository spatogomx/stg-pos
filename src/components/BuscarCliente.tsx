"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Btn, inputCls } from "./ui";

export type Cliente = { id: number; nombre: string; telefono: string | null };

export default function BuscarCliente({ valor, onElegir }: { valor: Cliente | null; onElegir: (c: Cliente | null) => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Cliente[]>([]);
  const [nuevo, setNuevo] = useState(false);
  const [n, setN] = useState({ nombres: "", apellidos: "", telefono: "", email: "" });
  const [existente, setExistente] = useState<Cliente | null>(null);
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

  const limpio = () => { setNuevo(false); setExistente(null); setErr(""); setN({ nombres: "", apellidos: "", telefono: "", email: "" }); };
  const guardar = async () => {
    setErr(""); setExistente(null);
    const tel = n.telefono.replace(/\D/g, "");
    const email = n.email.trim().toLowerCase();
    if (!n.nombres.trim()) return setErr("Escribe el nombre");
    if (!n.apellidos.trim()) return setErr("Escribe el apellido");
    if (tel.length !== 10) return setErr("El teléfono debe tener 10 dígitos");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return setErr("Escribe un correo válido");
    // Si el teléfono ya existe, ofrecer usar ese cliente en vez de duplicarlo
    const { data: dup } = await supabase.from("clientes").select("id,nombre,telefono").ilike("telefono", `%${tel}`).limit(1);
    if (dup && dup.length) { setExistente(dup[0] as Cliente); return setErr("Ya hay un cliente con ese teléfono"); }
    const nombres = n.nombres.trim().replace(/\s+/g, " "), apellidos = n.apellidos.trim().replace(/\s+/g, " ");
    const { data, error } = await supabase.from("clientes")
      .insert({ nombre: `${nombres} ${apellidos}`, nombres, apellidos, telefono: tel, email })
      .select("id,nombre,telefono").single();
    if (error) return setErr(error.message);
    onElegir(data as Cliente); limpio();
  };

  if (valor) return (
    <div className="flex items-center justify-between rounded-lg bg-crema px-3 py-2">
      <span><b>{valor.nombre}</b> {valor.telefono && <span className="text-stone-500">· {valor.telefono}</span>}</span>
      <button className="text-sm underline" onClick={() => onElegir(null)}>Cambiar</button>
    </div>
  );

  if (nuevo) return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <input className={inputCls} placeholder="Nombre" value={n.nombres} onChange={(e) => setN({ ...n, nombres: e.target.value })} autoFocus />
        <input className={inputCls} placeholder="Apellido" value={n.apellidos} onChange={(e) => setN({ ...n, apellidos: e.target.value })} />
      </div>
      <input className={inputCls} placeholder="Teléfono (10 dígitos)" inputMode="tel" value={n.telefono} onChange={(e) => setN({ ...n, telefono: e.target.value })} />
      <input className={inputCls} placeholder="Correo electrónico" type="email" inputMode="email" autoCapitalize="none" value={n.email} onChange={(e) => setN({ ...n, email: e.target.value })} />
      {err && <p className="text-sm text-red-700">{err}{existente && <> · <button className="underline" onClick={() => { onElegir(existente); limpio(); }}>Usar a {existente.nombre}</button></>}</p>}
      <div className="flex gap-2">
        <Btn onClick={guardar} disabled={!n.nombres.trim() || !n.apellidos.trim() || !n.telefono.trim() || !n.email.trim()}>Guardar cliente</Btn>
        <Btn tipo="secundario" onClick={limpio}>Cancelar</Btn>
      </div>
      <p className="text-xs text-stone-500">Todos los campos son obligatorios.</p>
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
