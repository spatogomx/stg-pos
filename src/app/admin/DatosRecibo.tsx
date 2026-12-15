"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Btn } from "@/components/ui";

type U = { id: number; nombre: string; codigo_ticket: number | null; direccion: string | null; redes: string | null; correo: string | null; telefono_sc: string | null };

export default function DatosRecibo() {
  const [ubics, setUbics] = useState<U[]>([]);
  const [url, setUrl] = useState("");
  const [logo, setLogo] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    supabase.from("ubicaciones").select("id,nombre,codigo_ticket,direccion,redes,correo,telefono_sc").neq("tipo", "bodega").eq("activa", true).order("codigo_ticket", { nullsFirst: false })
      .then(({ data }) => setUbics((data as U[]) || []));
    supabase.from("config").select("clave,valor").in("clave", ["url_terminos", "logo_recibo"]).then(({ data }) => {
      for (const c of data || []) { if (c.clave === "url_terminos") setUrl(String(c.valor || "")); if (c.clave === "logo_recibo") setLogo(String(c.valor || "")); }
    });
  }, []);
  const cambia = (id: number, k: keyof U, v: string) => setUbics(ubics.map((u) => (u.id === id ? { ...u, [k]: k === "codigo_ticket" ? (v ? Number(v) : null) : v } : u)));
  async function guardar(u: U) {
    const { error } = await supabase.from("ubicaciones").update({ codigo_ticket: u.codigo_ticket, direccion: u.direccion, redes: u.redes, correo: u.correo, telefono_sc: u.telefono_sc }).eq("id", u.id);
    setMsg(error ? error.message : `${u.nombre} guardada`);
  }
  async function guardarCfg(clave: string, valor: string) {
    const { error } = await supabase.from("config").upsert({ clave, valor: valor.trim() });
    setMsg(error ? error.message : "Guardado");
  }
  const inp = "w-full rounded border px-2 py-1 text-sm";
  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-500">Estos datos salen impresos en el recibo de cada sucursal. El número de ticket se arma así: código de sucursal - fecha (DDMMAA) - 1 + consecutivo del día. Ej. 1-150126-11.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-sm">Liga del QR (términos y condiciones)
          <div className="mt-1 flex gap-2"><input className={inp} value={url} onChange={(e) => setUrl(e.target.value)} /><Btn tipo="secundario" onClick={() => guardarCfg("url_terminos", url)}>Guardar</Btn></div></label>
        <label className="text-sm">Logo del recibo (liga a una imagen; vacío = logo en texto)
          <div className="mt-1 flex gap-2"><input className={inp} value={logo} onChange={(e) => setLogo(e.target.value)} placeholder="https://…/logo.png" /><Btn tipo="secundario" onClick={() => guardarCfg("logo_recibo", logo)}>Guardar</Btn></div></label>
      </div>
      <div className="space-y-3">
        {ubics.map((u) => (
          <div key={u.id} className="grid gap-2 rounded-xl border border-linea p-3 md:grid-cols-[80px_1fr_1fr]">
            <label className="text-xs text-stone-500">Código<input className={inp} type="number" value={u.codigo_ticket ?? ""} onChange={(e) => cambia(u.id, "codigo_ticket", e.target.value)} /></label>
            <div className="md:col-span-2"><div className="mb-1 font-medium">{u.nombre}</div>
              <input className={inp} placeholder="Dirección" value={u.direccion || ""} onChange={(e) => cambia(u.id, "direccion", e.target.value)} /></div>
            <span className="hidden md:block" />
            <input className={inp} placeholder="Redes (FB / Insta)" value={u.redes || ""} onChange={(e) => cambia(u.id, "redes", e.target.value)} />
            <div className="flex gap-2">
              <input className={inp} placeholder="Correo" value={u.correo || ""} onChange={(e) => cambia(u.id, "correo", e.target.value)} />
              <input className={inp} placeholder="Tel. servicio a clientes" value={u.telefono_sc || ""} onChange={(e) => cambia(u.id, "telefono_sc", e.target.value)} />
              <Btn tipo="secundario" onClick={() => guardar(u)}>Guardar</Btn>
            </div>
          </div>
        ))}
      </div>
      {msg && <p className="text-sm text-oro-oscuro">{msg}</p>}
    </div>
  );
}
