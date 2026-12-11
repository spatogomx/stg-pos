"use client";
import { useCallback, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, inputCls } from "@/components/ui";
import Importar from "./Importar";

type U = { id: string; usuario: string; nombre: string; rol: string; nivel: string; esquema: string; fecha_ingreso: string | null; activo: boolean; auth_id: string | null };
type P = { id: number; sku: string; nombre: string; proveedor: string | null; costo: number; precio_minimo: number; precio_lista: number; activo: boolean };

export default function Admin() {
  const { usuario } = useSesion();
  const [tab, setTab] = useState<"usuarios" | "productos" | "config" | "importar">("usuarios");
  if (usuario?.rol !== "admin") return <Aviso tipo="error">Solo administradores.</Aviso>;
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(["usuarios", "productos", "config", "importar"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-lg px-4 py-2 ${tab === t ? "bg-carbon text-oro-claro" : "bg-white border border-stone-300"}`}>
            {{ usuarios: "Usuarios", productos: "Productos y precios", config: "Configuración", importar: "Importar de MasterPOS" }[t]}</button>
        ))}
      </div>
      {tab === "usuarios" && <Usuarios />}
      {tab === "productos" && <Productos />}
      {tab === "config" && <Config />}
      {tab === "importar" && <Tarjeta titulo="Importar datos de MasterPOS"><Importar /></Tarjeta>}
    </div>
  );
}

function Usuarios() {
  const [us, setUs] = useState<U[]>([]);
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);
  const [nuevo, setNuevo] = useState({ usuario: "", nombre: "" });
  const [pass, setPass] = useState<Record<string, string>>({});
  const [verInactivos, setVerInactivos] = useState(false);
  const cargar = useCallback(async () => {
    const { data } = await supabase.from("usuarios").select("*").order("nombre");
    setUs((data as U[]) || []);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const cambiar = async (u: U, campo: keyof U, valor: string | boolean | null) => {
    const { error } = await supabase.from("usuarios").update({ [campo]: valor }).eq("id", u.id);
    if (error) setMsg({ t: "error", m: error.message }); else setUs(us.map((x) => (x.id === u.id ? { ...x, [campo]: valor } : x)));
  };
  const agregar = async () => {
    const { error } = await supabase.from("usuarios").insert({ usuario: nuevo.usuario.trim().toLowerCase(), nombre: nuevo.nombre.trim() });
    if (error) return setMsg({ t: "error", m: error.message });
    setNuevo({ usuario: "", nombre: "" }); cargar();
  };
  const acceso = async (u: U) => {
    setMsg(null);
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch("/api/crear-acceso", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token}` },
      body: JSON.stringify({ usuario_id: u.id, password: pass[u.id] }) });
    const j = await r.json();
    if (!r.ok) return setMsg({ t: "error", m: j.error });
    setMsg({ t: "ok", m: `${u.nombre}: ${j.accion}. Entra con usuario "${u.usuario}".` }); setPass({ ...pass, [u.id]: "" }); cargar();
  };
  const sel = "rounded border px-1 py-1 text-sm";
  return (
    <Tarjeta titulo="Usuarios" accion={<label className="text-sm"><input type="checkbox" checked={verInactivos} onChange={(e) => setVerInactivos(e.target.checked)} /> Ver inactivos</label>}>
      {msg && <div className="mb-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
      <div className="mb-3 flex gap-2">
        <input className={inputCls} placeholder="usuario (sin espacios)" value={nuevo.usuario} onChange={(e) => setNuevo({ ...nuevo, usuario: e.target.value })} />
        <input className={inputCls} placeholder="Nombre" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
        <Btn onClick={agregar} disabled={!nuevo.usuario || !nuevo.nombre}>Agregar</Btn>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-stone-500"><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Nivel</th><th>Esquema</th><th>Ingreso</th><th>Activo</th><th>Acceso</th></tr></thead>
          <tbody>{us.filter((u) => verInactivos || u.activo).map((u) => (
            <tr key={u.id} className="border-t">
              <td className="py-1">{u.nombre}</td><td className="text-stone-500">{u.usuario}</td>
              <td><select className={sel} value={u.rol} onChange={(e) => cambiar(u, "rol", e.target.value)}><option>asesor</option><option>gerente</option><option>admin</option></select></td>
              <td><select className={sel} value={u.nivel} onChange={(e) => cambiar(u, "nivel", e.target.value)}>{["N1", "N2", "N3", "N4", "N5", "ESP"].map((n) => <option key={n}>{n}</option>)}</select></td>
              <td><select className={sel} value={u.esquema} onChange={(e) => cambiar(u, "esquema", e.target.value)}>
                <option value="islas_diario">Isla diario</option><option value="tienda_semanal">Tienda semanal</option>
                <option value="especial_semanal">Especial semanal</option><option value="hibrido_medio_iva">Híbrido ÷1.08</option></select></td>
              <td><input type="date" className={sel} value={u.fecha_ingreso || ""} onChange={(e) => cambiar(u, "fecha_ingreso", e.target.value || null)} /></td>
              <td><input type="checkbox" checked={u.activo} onChange={(e) => cambiar(u, "activo", e.target.checked)} /></td>
              <td className="whitespace-nowrap">
                <input type="password" className={sel + " w-28"} placeholder={u.auth_id ? "nueva contraseña" : "contraseña"} value={pass[u.id] || ""} onChange={(e) => setPass({ ...pass, [u.id]: e.target.value })} />
                <button className="ml-1 text-oro-oscuro underline disabled:opacity-40" disabled={(pass[u.id] || "").length < 6} onClick={() => acceso(u)}>{u.auth_id ? "Cambiar" : "Crear"}</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Tarjeta>
  );
}

function Productos() {
  const [ps, setPs] = useState<P[]>([]);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => { (async () => { const { data } = await supabase.from("productos").select("*").order("nombre"); setPs((data as P[]) || []); })(); }, []);
  const guardar = async (p: P, campo: keyof P, valor: string | boolean) => {
    const v = typeof valor === "string" ? Number(valor) : valor;
    const { error } = await supabase.from("productos").update({ [campo]: v }).eq("id", p.id);
    setMsg(error ? error.message : `${p.nombre} actualizado`);
    if (!error) setPs(ps.map((x) => (x.id === p.id ? { ...x, [campo]: v } : x)));
  };
  return (
    <Tarjeta titulo="Productos y precios" accion={<input className={inputCls + " w-56"} placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />}>
      {msg && <p className="mb-2 text-sm text-oro-oscuro">{msg}</p>}
      <table className="w-full text-sm">
        <thead><tr className="text-left text-stone-500"><th>Producto</th><th>SKU</th><th>Marca</th><th className="text-right">Costo</th><th className="text-right">Mínimo</th><th className="text-right">Lista</th><th>Activo</th></tr></thead>
        <tbody>{ps.filter((p) => !q || p.nombre.toLowerCase().includes(q.toLowerCase()) || p.sku.includes(q)).map((p) => (
          <tr key={p.id} className="border-t">
            <td className="py-1">{p.nombre}</td><td>{p.sku}</td><td>{p.proveedor}</td><td className="text-right">{$(p.costo)}</td>
            {(["precio_minimo", "precio_lista"] as const).map((c) => (
              <td key={c} className="text-right"><input className="w-28 rounded border px-2 py-1 text-right" defaultValue={p[c]} onBlur={(e) => Number(e.target.value) !== Number(p[c]) && guardar(p, c, e.target.value)} /></td>
            ))}
            <td><input type="checkbox" checked={p.activo} onChange={(e) => guardar(p, "activo", e.target.checked)} /></td>
          </tr>
        ))}</tbody>
      </table>
    </Tarjeta>
  );
}

function Config() {
  const [pct, setPct] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => { (async () => { const { data } = await supabase.from("config").select("valor").eq("clave", "anticipo_minimo_pct").single(); if (data) setPct(String(data.valor)); })(); }, []);
  const guardar = async () => {
    const { error } = await supabase.from("config").update({ valor: Number(pct), actualizado: new Date().toISOString() }).eq("clave", "anticipo_minimo_pct");
    setMsg(error ? error.message : "Guardado");
  };
  return (
    <Tarjeta titulo="Configuración">
      <label className="flex items-center gap-2">Anticipo mínimo de apartado:
        <input className="w-20 rounded border px-2 py-1 text-right" value={pct} onChange={(e) => setPct(e.target.value)} /> % del total
        <Btn onClick={guardar}>Guardar</Btn></label>
      {msg && <p className="mt-2 text-sm text-oro-oscuro">{msg}</p>}
    </Tarjeta>
  );
}
