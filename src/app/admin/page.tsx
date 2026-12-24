"use client";
import { useCallback, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $ } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, inputCls, inputBase } from "@/components/ui";
import Importar from "./Importar";
import InstalarProyecciones from "./InstalarProyecciones";
import DatosRecibo from "./DatosRecibo";
import MetasSucursal from "./MetasSucursal";
import Paquetes from "./Paquetes";
import Metas from "./Metas";

type U = { id: string; usuario: string; nombre: string; rol: string; nivel: string; esquema: string; fecha_ingreso: string | null; activo: boolean; asigna_mercancia?: boolean; ve_comisiones?: boolean; crm_rol?: string | null; auth_id: string | null };
type P = { id: number; sku: string; nombre: string; proveedor: string | null; costo: number; precio_minimo: number; precio_lista: number; activo: boolean; imagen_url: string | null; lleva_tester: boolean; modo_uso?: string | null };

type Tab = "usuarios" | "productos" | "sucursales" | "metas" | "base";
const TABS: [Tab, string][] = [["usuarios", "Usuarios"], ["productos", "Productos y precios"], ["sucursales", "Sucursales y recibo"], ["metas", "Metas"], ["base", "Base de datos"]];

export default function Admin() {
  const { usuario } = useSesion();
  const [tab, setTab] = useState<Tab>("usuarios");
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab") as Tab | null; if (t && TABS.some(([k]) => k === t)) setTab(t); }, []);
  if (usuario?.rol !== "admin") return <Aviso tipo="error">Solo administradores.</Aviso>;
  const cambiar = (t: Tab) => { setTab(t); window.history.replaceState(null, "", `/admin?tab=${t}`); };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-serif text-4xl">Configuración</h1>
        <div className="flex flex-wrap rounded-full border border-linea bg-white p-1 text-sm">
          {TABS.map(([k, t]) => <button key={k} onClick={() => cambiar(k)} className={`rounded-full px-3.5 py-1.5 ${tab === k ? "bg-carbon text-oro-claro" : "text-stone-600"}`}>{t}</button>)}
        </div>
      </div>
      {tab === "usuarios" && <Usuarios />}
      {tab === "productos" && <div className="space-y-4"><Productos /><Paquetes /></div>}
      {tab === "sucursales" && <div className="space-y-4"><Config /><Tarjeta titulo="Datos del recibo"><DatosRecibo /></Tarjeta></div>}
      {tab === "metas" && <div className="space-y-4"><MetasSucursal /><Metas /></div>}
      {tab === "base" && <div className="space-y-4"><Tarjeta titulo="Actualizaciones de la base de datos"><InstalarProyecciones /></Tarjeta><Tarjeta titulo="Importar datos de MasterPOS"><Importar /></Tarjeta></div>}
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
          <thead><tr className="text-left text-stone-500"><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Nivel</th><th>Esquema</th><th>Ingreso</th><th title="Puede asignar mercancía a sucursales">Asigna merc.</th><th title="Ve la pestaña Comisiones (RRHH, facturación)">Ve comisiones</th><th title="Call center: agente trabaja los seguimientos; jefe además carga clientes, ve quejas y los números de todos">CRM</th><th>Activo</th><th>Acceso</th></tr></thead>
          <tbody>{us.filter((u) => verInactivos || u.activo).map((u) => (
            <tr key={u.id} className="border-t">
              <td className="py-1">{u.nombre}</td><td className="text-stone-500">{u.usuario}</td>
              <td><select className={sel} value={u.rol} onChange={(e) => cambiar(u, "rol", e.target.value)}><option>asesor</option><option>gerente</option><option>admin</option></select></td>
              <td><select className={sel} value={u.nivel} onChange={(e) => cambiar(u, "nivel", e.target.value)}>{["N1", "N2", "N3", "N4", "N5", "ESP"].map((n) => <option key={n}>{n}</option>)}</select></td>
              <td><select className={sel} value={u.esquema} onChange={(e) => cambiar(u, "esquema", e.target.value)}>
                <option value="islas_diario">Isla diario</option><option value="tienda_semanal">Tienda semanal</option>
                <option value="especial_semanal">Especial semanal</option><option value="hibrido_medio_iva">Híbrido ÷1.08</option></select></td>
              <td><input type="date" className={sel} value={u.fecha_ingreso || ""} onChange={(e) => cambiar(u, "fecha_ingreso", e.target.value || null)} /></td>
              <td className="text-center"><input type="checkbox" checked={!!u.asigna_mercancia} onChange={(e) => cambiar(u, "asigna_mercancia", e.target.checked)} /></td>
              <td className="text-center"><input type="checkbox" checked={u.rol === "admin" || !!u.ve_comisiones} disabled={u.rol === "admin"} onChange={(e) => cambiar(u, "ve_comisiones", e.target.checked)} /></td>
              <td><select className={sel} value={u.crm_rol || ""} onChange={(e) => cambiar(u, "crm_rol", e.target.value || null)}><option value="">No</option><option value="agente">Agente</option><option value="jefe">Jefe</option></select></td>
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
  const [uso, setUso] = useState<number | null>(null);
  const [soloSinFoto, setSoloSinFoto] = useState(false);
  const [exist, setExist] = useState<Record<number, number>>({});
  useEffect(() => { (async () => {
    const { data } = await supabase.from("productos").select("*").eq("es_paquete", false).order("nombre"); setPs((data as P[]) || []);
    const { data: inv } = await supabase.from("inventario").select("producto_id,cantidad");
    const m: Record<number, number> = {}; for (const r of inv || []) m[r.producto_id] = (m[r.producto_id] || 0) + Number(r.cantidad); setExist(m);
  })(); }, []);
  const sinFoto = ps.filter((p) => p.activo && !p.imagen_url && !p.sku.startsWith("HIST-")).sort((a, b) => (exist[b.id] || 0) - (exist[a.id] || 0));
  const copiarSinFoto = () => navigator.clipboard.writeText(sinFoto.map((p) => `${p.sku}\t${p.nombre}\t${p.proveedor || ""}\t${exist[p.id] || 0} pzas`).join("\n")).then(() => setMsg(`Lista de ${sinFoto.length} productos sin foto copiada`));
  const subirFoto = async (p: P, f: File) => {
    const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
    const ruta = `${p.sku}.${ext}`;
    const { error } = await supabase.storage.from("productos").upload(ruta, f, { upsert: true, contentType: f.type || undefined });
    if (error) return `${p.nombre}: ${error.message}`;
    const url = supabase.storage.from("productos").getPublicUrl(ruta).data.publicUrl + `?v=${Date.now()}`;
    const { error: e2 } = await supabase.from("productos").update({ imagen_url: url }).eq("id", p.id);
    if (e2) return `${p.nombre}: ${e2.message}`;
    setPs((prev) => prev.map((x) => (x.id === p.id ? { ...x, imagen_url: url } : x)));
    return null;
  };
  const subirVarias = async (files: FileList) => {
    let ok = 0; const errores: string[] = []; const sinProducto: string[] = [];
    for (const f of Array.from(files)) {
      const base = f.name.replace(/\.[^.]+$/, "").trim();
      const mismos = ps.filter((x) => x.sku === base);
      if (mismos.length > 1) { sinProducto.push(`${f.name} (ese SKU lo tienen ${mismos.length} productos: súbela tocando el cuadro de la foto de cada uno)`); continue; }
      const p = mismos[0] || ps.find((x) => x.nombre.toLowerCase() === base.toLowerCase());
      if (!p) { sinProducto.push(f.name); continue; }
      setMsg(`Subiendo ${f.name}…`);
      const e = await subirFoto(p, f); if (e) errores.push(e); else ok++;
    }
    setMsg(`${ok} fotos subidas.` + (sinProducto.length ? ` Sin producto con ese SKU o nombre: ${sinProducto.join(", ")}.` : "") + (errores.length ? ` Errores: ${errores.join("; ")}` : ""));
  };
  // Fotos que Claude dejó preparadas en /carga-fotos: solo llena productos que aún no tienen foto
  const cargarPreparadas = async () => {
    const r = await fetch("/carga-fotos/manifest.json", { cache: "no-store" });
    if (!r.ok) return setMsg("No hay fotos preparadas");
    const lista: { archivo: string; sku: string; nombre?: string }[] = await r.json();
    let ok = 0, yaTenia = 0; const sinProducto: string[] = []; const errores: string[] = [];
    for (const it of lista) {
      const mismos = ps.filter((x) => x.sku === it.sku);
      const p = it.nombre ? mismos.find((x) => x.nombre.toLowerCase() === it.nombre!.toLowerCase()) : mismos.length === 1 ? mismos[0] : undefined;
      if (!p) { sinProducto.push(it.archivo); continue; }
      if (p.imagen_url) { yaTenia++; continue; }
      setMsg(`Subiendo ${p.nombre}…`);
      const b = await fetch(`/carga-fotos/${it.archivo}`).then((x) => x.blob());
      const e = await subirFoto(p, new File([b], it.archivo, { type: "image/jpeg" }));
      if (e) errores.push(e); else ok++;
    }
    setMsg(`${ok} fotos subidas · ${yaTenia} productos ya tenían foto.` + (sinProducto.length ? ` Sin producto: ${sinProducto.join(", ")}.` : "") + (errores.length ? ` Errores: ${errores.join("; ")}` : ""));
  };
  const guardarUso = async (p: P, texto: string) => {
    const { error } = await supabase.from("productos").update({ modo_uso: texto.trim() || null }).eq("id", p.id);
    setMsg(error ? error.message : `Modo de uso de ${p.nombre} guardado`);
    if (!error) setPs(ps.map((x) => (x.id === p.id ? { ...x, modo_uso: texto.trim() || null } : x)));
  };
  const guardar = async (p: P, campo: keyof P, valor: string | boolean) => {
    const v = typeof valor === "string" ? Number(valor) : valor;
    const { error } = await supabase.from("productos").update({ [campo]: v }).eq("id", p.id);
    setMsg(error ? error.message : `${p.nombre} actualizado`);
    if (!error) setPs(ps.map((x) => (x.id === p.id ? { ...x, [campo]: v } : x)));
  };
  return (
    <Tarjeta titulo="Productos y precios" accion={<input className={inputBase + " w-56"} placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />}>
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-crema px-3 py-2 text-sm">
        <button type="button" onClick={cargarPreparadas} className="rounded-xl bg-[#1c1a17] px-3 py-1.5 text-sm text-[#f3e3b5]">Cargar fotos preparadas por Claude</button>
        <span>Subir varias fotos a la vez (el nombre del archivo debe ser el SKU, ej. <code>00000119.jpg</code>):</span>
        <input type="file" accept="image/*" multiple onChange={(e) => e.target.files && subirVarias(e.target.files)} />
        <label className="ml-auto flex items-center gap-1.5"><input type="checkbox" checked={soloSinFoto} onChange={(e) => setSoloSinFoto(e.target.checked)} /> Ver solo los {sinFoto.length} activos sin foto (los de más existencia primero)</label>
        <button onClick={copiarSinFoto} className="rounded-lg border border-linea bg-white px-2.5 py-1 text-xs">Copiar lista</button>
      </div>
      {msg && <p className="mb-2 text-sm text-oro-oscuro">{msg}</p>}
      <table className="w-full text-sm">
        <thead><tr className="text-left text-stone-500"><th>Foto</th><th>Producto</th><th>SKU</th><th>Marca</th><th className="text-right">Existencia</th><th className="text-right">Costo</th><th className="text-right">Mínimo</th><th className="text-right">Lista</th><th>Tester</th><th>Activo</th><th>Modo de uso</th></tr></thead>
        <tbody>{(soloSinFoto ? sinFoto : ps).filter((p) => !q || p.nombre.toLowerCase().includes(q.toLowerCase()) || p.sku.includes(q)).map((p) => [
          <tr key={p.id} className="border-t">
            <td className="py-1">
              <label className="block h-11 w-11 cursor-pointer overflow-hidden rounded-lg border border-linea bg-marfil" title="Cambiar foto">
                {p.imagen_url ? <img src={p.imagen_url} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-lg text-stone-300">+</span>}
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const r = await subirFoto(p, f); setMsg(r || `Foto de ${p.nombre} actualizada`); } }} />
              </label>
            </td>
            <td className="py-1">{p.nombre}</td><td>{p.sku}</td><td>{p.proveedor}</td><td className="text-right">{exist[p.id] ?? 0}</td><td className="text-right">{$(p.costo)}</td>
            {(["precio_minimo", "precio_lista"] as const).map((c) => (
              <td key={c} className="text-right"><input className="w-28 rounded border px-2 py-1 text-right" defaultValue={p[c]} onBlur={(e) => Number(e.target.value) !== Number(p[c]) && guardar(p, c, e.target.value)} /></td>
            ))}
            <td><input type="checkbox" checked={p.lleva_tester} onChange={(e) => guardar(p, "lleva_tester", e.target.checked)} /></td>
            <td><input type="checkbox" checked={p.activo} onChange={(e) => guardar(p, "activo", e.target.checked)} /></td>
            <td><button className={`text-xs underline ${p.modo_uso ? "text-oro-oscuro" : "text-stone-400"}`} onClick={() => setUso(uso === p.id ? null : p.id)}>{p.modo_uso ? "Editar" : "Agregar"}</button></td>
          </tr>,
          uso === p.id && (
            <tr key={`u${p.id}`} className="bg-crema/40"><td colSpan={11} className="px-3 py-2">
              <textarea className={inputCls} rows={4} defaultValue={p.modo_uso || ""} autoFocus
                placeholder="Cómo se usa: cuándo, cuánto, frecuencia, recomendaciones. Esto se le manda al cliente por WhatsApp después de su compra."
                onBlur={(e) => e.target.value.trim() !== (p.modo_uso || "") && guardarUso(p, e.target.value)} />
            </td></tr>
          ),
        ])}</tbody>
      </table>
    </Tarjeta>
  );
}

function Config() {
  const [pct, setPct] = useState("");
  const [umbral, setUmbral] = useState("");
  const [conteoOblig, setConteoOblig] = useState(true);
  const [telCorp, setTelCorp] = useState("");
  const [msg, setMsg] = useState("");
  const [ubics, setUbics] = useState<{ id: number; nombre: string; cabinas: number; lista_con_cantidades: boolean }[]>([]);
  useEffect(() => { (async () => {
    const { data } = await supabase.from("config").select("valor").eq("clave", "anticipo_minimo_pct").single(); if (data) setPct(String(data.valor));
    const { data: u2 } = await supabase.from("config").select("valor").eq("clave", "umbral_venta_grande").maybeSingle(); if (u2) setUmbral(String(u2.valor));
    const { data: co } = await supabase.from("config").select("valor").eq("clave", "conteo_obligatorio").maybeSingle(); if (co) setConteoOblig(co.valor !== false && co.valor !== "false");
    const { data: tc } = await supabase.from("config").select("valor").eq("clave", "telefono_corporativo").maybeSingle(); if (tc) setTelCorp(String(tc.valor || ""));
    const { data: u } = await supabase.from("ubicaciones").select("id,nombre,cabinas,lista_con_cantidades").neq("tipo", "bodega").order("id"); setUbics(u || []);
  })(); }, []);
  const guardarCabinas = async (id: number, n: number) => {
    const { error } = await supabase.from("ubicaciones").update({ cabinas: n }).eq("id", id);
    setMsg(error ? error.message : "Cabinas actualizadas"); if (!error) setUbics(ubics.map((u) => (u.id === id ? { ...u, cabinas: n } : u)));
  };
  const guardarLista = async (id: number, v: boolean) => {
    const { error } = await supabase.from("ubicaciones").update({ lista_con_cantidades: v }).eq("id", id);
    setMsg(error ? error.message : v ? "La lista impresa trae las piezas que debe haber" : "La lista impresa sale en blanco (conteo a ciegas)");
    if (!error) setUbics(ubics.map((u) => (u.id === id ? { ...u, lista_con_cantidades: v } : u)));
  };
  const guardar = async () => {
    const { error } = await supabase.from("config").update({ valor: Number(pct), actualizado: new Date().toISOString() }).eq("clave", "anticipo_minimo_pct");
    setMsg(error ? error.message : "Guardado");
  };
  return (
    <Tarjeta titulo="Reglas de operación por sucursal">
      <label className="flex items-center gap-2">Anticipo mínimo de apartado:
        <input className="w-20 rounded border px-2 py-1 text-right" value={pct} onChange={(e) => setPct(e.target.value)} /> % del total
        <Btn onClick={guardar}>Guardar</Btn></label>
      <label className="mt-4 flex items-center gap-2">Notificar ventas desde:
        $<input className="w-28 rounded border px-2 py-1 text-right" value={umbral} onChange={(e) => setUmbral(e.target.value.replace(/[^0-9]/g, ""))} />
        <Btn tipo="secundario" onClick={async () => { const { error } = await supabase.from("config").upsert({ clave: "umbral_venta_grande", valor: Number(umbral) }); setMsg(error ? error.message : "Guardado"); }}>Guardar</Btn></label>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={conteoOblig} onChange={async (e) => { const v = e.target.checked; const { error } = await supabase.from("config").upsert({ clave: "conteo_obligatorio", valor: v }); if (!error) setConteoOblig(v); setMsg(error ? error.message : v ? "Conteo de inventario obligatorio activado" : "Conteo de inventario desactivado"); }} />
        Conteo de inventario obligatorio al abrir y cerrar el día (apágalo mientras se prueba la app)</label>
      <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">Teléfono de corporativo para faltantes en el conteo:
        <input className="w-44 rounded border px-2 py-1" value={telCorp} onChange={(e) => setTelCorp(e.target.value)} placeholder="55 1234 5678" />
        <Btn tipo="secundario" onClick={async () => { const { error } = await supabase.from("config").upsert({ clave: "telefono_corporativo", valor: telCorp.trim() }); setMsg(error ? error.message : "Teléfono guardado"); }}>Guardar</Btn></label>
      <div className="mt-6">
        <div className="mb-2 font-medium">Cabinas de faciales por sucursal</div>
        <p className="mb-2 text-sm text-stone-500">Las sucursales con 1 o más cabinas aparecen en la Agenda de faciales.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {ubics.map((u) => (
            <label key={u.id} className="flex items-center justify-between rounded-xl border border-linea px-3 py-2">
              <span>{u.nombre}</span>
              <select className="rounded border px-2 py-1" value={u.cabinas} onChange={(e) => guardarCabinas(u.id, Number(e.target.value))}>
                {[0, 1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>
      <div className="mt-6">
        <div className="mb-2 font-medium">Lista de conteo impresa</div>
        <p className="mb-2 text-sm text-stone-500">Al abrir el día se imprime la lista de productos para contar. Con la casilla marcada trae las piezas que debe haber y el equipo solo pone palomita; si ves que no cuentan bien, desmárcala y la lista sale en blanco para que cuenten a ciegas.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {ubics.map((u) => (
            <label key={u.id} className="flex items-center justify-between gap-2 rounded-xl border border-linea px-3 py-2 text-sm">
              <span>{u.nombre}</span>
              <span className="flex items-center gap-1.5"><input type="checkbox" checked={u.lista_con_cantidades !== false} onChange={(e) => guardarLista(u.id, e.target.checked)} />Con cantidades</span>
            </label>
          ))}
        </div>
      </div>
      {msg && <p className="mt-2 text-sm text-oro-oscuro">{msg}</p>}
    </Tarjeta>
  );
}
