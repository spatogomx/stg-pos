"use client";
import { useCallback, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { errorTexto } from "@/lib/fmt";
import { ROLES, type Rol } from "@/lib/permisos";
import { Btn, Tarjeta, Aviso, inputCls } from "@/components/ui";

type U = { id: string; usuario: string; nombre: string; rol: string; nivel: string; esquema: string; fecha_ingreso: string | null; activo: boolean; asigna_mercancia?: boolean; ve_comisiones?: boolean; crm_rol?: string | null; encargada_cabinas?: boolean; ve_rh?: boolean; ve_operaciones?: boolean; auth_id: string | null };

// Qué roles puede dar cada quien (igual que puede_dar_rol en la base)
const DA: Record<string, Rol[]> = {
  admin: Object.keys(ROLES) as Rol[],
  rrhh: ["asesor"],
  operaciones: ["asesor", "gerente", "logistica", "cc_asesor", "cc_gerente"],
};

// Administración edita todo directo; RRHH y Operaciones solo los roles que les tocan y sin permisos especiales
export default function Usuarios() {
  const { usuario: yo } = useSesion();
  const esAdmin = yo?.rol === "admin";
  const puedo = DA[yo?.rol || ""] || [];
  const [us, setUs] = useState<U[]>([]);
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);
  const [nuevo, setNuevo] = useState({ usuario: "", nombre: "", rol: (puedo.includes("asesor") ? "asesor" : puedo[0]) || "asesor" });
  const [pass, setPass] = useState<Record<string, string>>({});
  const [verInactivos, setVerInactivos] = useState(false);
  const cargar = useCallback(async () => {
    const { data } = await supabase.from("usuarios").select("*").order("nombre");
    setUs((data as U[]) || []);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const cambiar = async (u: U, campo: keyof U, valor: string | boolean | null) => {
    const { error } = esAdmin
      ? await supabase.from("usuarios").update({ [campo]: valor }).eq("id", u.id)
      : await supabase.rpc("actualizar_usuario", { p_id: u.id, p_campo: campo, p_valor: valor === null ? "" : String(valor) });
    if (error) setMsg({ t: "error", m: errorTexto(error) }); else { setMsg(null); setUs(us.map((x) => (x.id === u.id ? { ...x, [campo]: valor } : x))); if (campo === "rol") cargar(); }
  };
  const agregar = async () => {
    const { error } = await supabase.rpc("crear_usuario", { p_usuario: nuevo.usuario, p_nombre: nuevo.nombre, p_rol: nuevo.rol, p_nivel: "N1" });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: `${nuevo.nombre} agregado. Ponle contraseña en la columna Acceso.` });
    setNuevo({ ...nuevo, usuario: "", nombre: "" }); cargar();
  };
  const acceso = async (u: U) => {
    setMsg(null);
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch("/api/crear-acceso", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token}` },
      body: JSON.stringify({ usuario_id: u.id, password: pass[u.id], temporal: !pass[u.id] }) });
    const j = await r.json();
    if (!r.ok) return setMsg({ t: "error", m: j.error });
    setMsg({ t: "ok", m: `${u.nombre}: ${j.accion}. Entra con usuario "${u.usuario}".` }); setPass({ ...pass, [u.id]: "" }); cargar();
  };
  const [masivo, setMasivo] = useState(false);
  const accesosFaltantes = async () => {
    setMsg(null); setMasivo(true);
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch("/api/accesos-temporales", { method: "POST", headers: { Authorization: `Bearer ${s.session?.access_token}` } });
    const j = await r.json(); setMasivo(false);
    if (!r.ok) return setMsg({ t: "error", m: j.error });
    setMsg({ t: j.fallas.length ? "error" : "ok", m: `${j.creados.length} accesos creados con 2027.${j.fallas.length ? " No se pudo: " + j.fallas.join("; ") : ""}` });
    cargar();
  };
  const sinAcceso = us.filter((u) => u.activo && !u.auth_id && !["tom", "isaac", "yuval"].includes(u.usuario.toLowerCase())).length;
  const sel = "rounded border px-1 py-1 text-sm";
  const visibles = us.filter((u) => (verInactivos || u.activo) && (esAdmin || puedo.includes(u.rol as Rol)));
  return (
    <Tarjeta titulo="Usuarios" accion={<label className="text-sm"><input type="checkbox" checked={verInactivos} onChange={(e) => setVerInactivos(e.target.checked)} /> Ver inactivos</label>}>
      {msg && <div className="mb-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
      {esAdmin && sinAcceso > 0 && <div className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-crema p-3 text-sm">
        <span>{sinAcceso} usuario(s) activo(s) sin acceso. Se les crea con la contraseña temporal 2027 y la cambian en Mi STG.</span>
        <Btn onClick={accesosFaltantes} disabled={masivo}>{masivo ? "Creando…" : "Dar acceso con 2027 a todos"}</Btn></div>}
      {!esAdmin && <p className="mb-3 text-sm text-stone-500">Puedes dar de alta y editar: {puedo.map((r) => ROLES[r]).join(", ")}.</p>}
      <div className="mb-3 flex gap-2">
        <input className={inputCls} placeholder="usuario (sin espacios)" value={nuevo.usuario} onChange={(e) => setNuevo({ ...nuevo, usuario: e.target.value })} />
        <input className={inputCls} placeholder="Nombre" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
        {puedo.length > 1 && <select className="rounded-xl border border-linea bg-white px-2" value={nuevo.rol} onChange={(e) => setNuevo({ ...nuevo, rol: e.target.value as Rol })}>
          {puedo.map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</select>}
        <Btn onClick={agregar} disabled={!nuevo.usuario || !nuevo.nombre}>Agregar</Btn>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-stone-500"><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Nivel</th>
            {esAdmin && <><th>Esquema</th></>}<th>Ingreso</th>
            {esAdmin && <><th title="Puede asignar mercancía a sucursales">Asigna merc.</th><th title="Ve la pestaña Comisiones (RRHH, facturación)">Ve comisiones</th><th title="Call center: agente trabaja los seguimientos; jefe además carga clientes, ve quejas y los números de todos">CRM</th><th title="Única persona que configura cabinas, facialistas, descansos y bloqueos">Cabinas</th><th title="Ve la sección RH (asistencia). RRHH, operaciones y administración ya la ven">RH</th><th title="Sigue como asesor, y ve Operaciones solo en el teléfono que tú autorices">Operaciones</th></>}
            <th>Activo</th><th>Acceso</th></tr></thead>
          <tbody>{visibles.map((u) => (
            <tr key={u.id} className="border-t">
              <td className="py-1">{u.nombre}</td><td className="text-stone-500">{u.usuario}</td>
              <td><select className={sel} value={u.rol} onChange={(e) => cambiar(u, "rol", e.target.value)}>
                {(esAdmin ? (Object.keys(ROLES) as Rol[]) : puedo).map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</select></td>
              <td><select className={sel} value={u.nivel} onChange={(e) => cambiar(u, "nivel", e.target.value)}>{["N1", "N2", "N3", "N4", "N5", "ESP"].map((n) => <option key={n}>{n}</option>)}</select></td>
              {esAdmin && <td><select className={sel} value={u.esquema} onChange={(e) => cambiar(u, "esquema", e.target.value)}>
                <option value="islas_diario">Isla diario</option><option value="tienda_semanal">Tienda semanal</option>
                <option value="especial_semanal">Especial semanal</option><option value="hibrido_medio_iva">Híbrido ÷1.08</option></select></td>}
              <td><input type="date" className={sel} value={u.fecha_ingreso || ""} onChange={(e) => cambiar(u, "fecha_ingreso", e.target.value || null)} /></td>
              {esAdmin && <>
                <td className="text-center"><input type="checkbox" checked={!!u.asigna_mercancia} onChange={(e) => cambiar(u, "asigna_mercancia", e.target.checked)} /></td>
                <td className="text-center"><input type="checkbox" checked={u.rol === "admin" || !!u.ve_comisiones} disabled={u.rol === "admin"} onChange={(e) => cambiar(u, "ve_comisiones", e.target.checked)} /></td>
                <td><select className={sel} value={u.crm_rol || ""} onChange={(e) => cambiar(u, "crm_rol", e.target.value || null)}><option value="">No</option><option value="agente">Agente</option><option value="jefe">Jefe</option></select></td>
                <td className="text-center"><input type="checkbox" checked={!!u.encargada_cabinas} onChange={(e) => cambiar(u, "encargada_cabinas", e.target.checked)} /></td>
                <td className="text-center"><input type="checkbox" checked={["admin", "rrhh", "operaciones"].includes(u.rol) || !!u.ve_rh} disabled={["admin", "rrhh", "operaciones"].includes(u.rol)} onChange={(e) => cambiar(u, "ve_rh", e.target.checked)} /></td>
                <td className="text-center"><input type="checkbox" checked={!!u.ve_operaciones} disabled={u.rol !== "asesor"} onChange={(e) => cambiar(u, "ve_operaciones", e.target.checked)} /></td>
              </>}
              <td><input type="checkbox" checked={u.activo} onChange={(e) => cambiar(u, "activo", e.target.checked)} /></td>
              <td className="whitespace-nowrap">
                <input type="password" className={sel + " w-28"} placeholder={u.auth_id ? "nueva contraseña" : "contraseña"} value={pass[u.id] || ""} onChange={(e) => setPass({ ...pass, [u.id]: e.target.value })} />
                {pass[u.id]
                  ? <button className="ml-1 text-oro-oscuro underline disabled:opacity-40" disabled={(pass[u.id] || "").length < 6} onClick={() => acceso(u)}>{u.auth_id ? "Cambiar" : "Crear"}</button>
                  : <button className="ml-1 text-oro-oscuro underline" title="Entra con 2027 y Mi STG le pide crear la suya" onClick={() => acceso(u)}>{u.auth_id ? "Reiniciar a 2027" : "Dar acceso con 2027"}</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Tarjeta>
  );
}
