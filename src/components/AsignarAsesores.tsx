"use client";
import { useEffect, useState } from "react";
import { supabase, emailDe } from "@/lib/supabase";
import { clienteTemporal } from "@/lib/clienteTemporal";
import { errorTexto } from "@/lib/fmt";
import { Btn, Aviso, inputCls } from "./ui";

type Asesor = { id: string; nombre: string };

// Reparte una venta entre asesores después de cobrarla (para no capturarlo frente al cliente)
export default function AsignarAsesores({ ventaId, onListo, compacto = false }: { ventaId: number; onListo?: () => void; compacto?: boolean }) {
  const [asesores, setAsesores] = useState<Asesor[]>([]);
  const [reparto, setReparto] = useState<{ id: string; pct: string }[]>([]);
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  // Si la venta ya tenía asesores, cambiar el reparto pide usuario y contraseña de un gerente o administración
  const [previos, setPrevios] = useState(false);
  const [pidiendo, setPidiendo] = useState(false);
  const [gu, setGu] = useState(""); const [gp, setGp] = useState("");

  useEffect(() => {
    (async () => {
      const [{ data: us }, { data: va }] = await Promise.all([
        supabase.from("usuarios").select("id,nombre").eq("activo", true).order("nombre"),
        supabase.from("venta_asesores").select("usuario_id,porcentaje").eq("venta_id", ventaId),
      ]);
      setAsesores((us as Asesor[]) || []);
      setReparto((va || []).map((a) => ({ id: a.usuario_id, pct: String(Number(a.porcentaje)) })));
      setPrevios((va || []).length > 0);
    })();
  }, [ventaId]);

  const repartirIgual = (ids: string[]) => {
    if (!ids.length) return setReparto([]);
    const base = Math.floor(10000 / ids.length) / 100;
    const resto = Math.round((100 - base * ids.length) * 100) / 100;
    setReparto(ids.map((id, i) => ({ id, pct: String(i === 0 ? base + resto : base) })));
  };
  const suma = reparto.reduce((s, r) => s + (Number(r.pct) || 0), 0);

  const datos = () => ({ p_venta: ventaId, p_asesores: reparto.map((r) => ({ usuario_id: r.id, porcentaje: Number(r.pct) })) });
  const guardar = async () => {
    setMsg(null);
    if (previos) return setPidiendo(true);
    setGuardando(true);
    const { error } = await supabase.rpc("asignar_asesores", datos());
    setGuardando(false);
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setMsg({ t: "ok", m: "Asesores guardados" }); setPrevios(true); onListo?.();
  };
  const autorizar = async () => {
    setMsg(null); setGuardando(true);
    const c = clienteTemporal();
    const { data, error } = await c.auth.signInWithPassword({ email: emailDe(gu), password: gp });
    setGp("");
    if (error || !data.user) { setGuardando(false); return setMsg({ t: "error", m: "Usuario o contraseña incorrectos" }); }
    const { data: yo } = await c.from("usuarios").select("rol,cambiar_contrasena").eq("auth_id", data.user.id).maybeSingle();
    if (yo?.cambiar_contrasena) { c.auth.signOut().catch(() => {}); setGuardando(false); return setMsg({ t: "error", m: "Esa contraseña es temporal: primero cámbiala en Mi STG." }); }
    if (!yo || !["admin", "gerente", "operaciones"].includes(yo.rol)) {
      c.auth.signOut().catch(() => {}); setGuardando(false);
      return setMsg({ t: "error", m: "Se necesita la contraseña de un gerente o de administración" });
    }
    const r = await c.rpc("asignar_asesores", datos());
    c.auth.signOut().catch(() => {});
    setGuardando(false);
    if (r.error) return setMsg({ t: "error", m: errorTexto(r.error) });
    setPidiendo(false); setGu("");
    setMsg({ t: "ok", m: "Reparto cambiado" }); onListo?.();
  };

  return (
    <div className={compacto ? "space-y-2" : "space-y-2 rounded-xl border border-linea bg-marfil p-3"}>
      <select className="w-full rounded-lg border border-linea bg-white px-2 py-2 text-sm" value="" onChange={(e) => e.target.value && repartirIgual([...reparto.map((r) => r.id), e.target.value])}>
        <option value="">+ Agregar asesor</option>
        {asesores.filter((a) => !reparto.some((r) => r.id === a.id)).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
      </select>
      {reparto.map((r, i) => (
        <div key={r.id} className="flex items-center gap-2 text-sm">
          <span className="flex-1">{asesores.find((a) => a.id === r.id)?.nombre}</span>
          <input className="w-20 rounded border px-2 py-1 text-right" inputMode="decimal" value={r.pct}
            onChange={(e) => setReparto(reparto.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} /> %
          <button className="text-red-600" onClick={() => repartirIgual(reparto.filter((_, j) => j !== i).map((x) => x.id))}>✕</button>
        </div>
      ))}
      {reparto.length > 0 && Math.round(suma * 100) !== 10000 && <p className="text-sm text-red-700">El reparto suma {suma}%; debe sumar 100%.</p>}
      {pidiendo && (
        <div className="space-y-2 rounded-lg border border-oro/50 bg-crema/60 p-2">
          <p className="text-sm font-medium">Autoriza un gerente o administración</p>
          <input className={inputCls} placeholder="Usuario" autoComplete="off" value={gu} onChange={(e) => setGu(e.target.value)} />
          <input className={inputCls} type="password" placeholder="Contraseña" autoComplete="new-password" value={gp} onChange={(e) => setGp(e.target.value)} onKeyDown={(e) => e.key === "Enter" && gu && gp && autorizar()} />
          <div className="flex gap-2">
            <Btn onClick={autorizar} disabled={guardando || !gu || !gp}>{guardando ? "Revisando…" : "Autorizar cambio"}</Btn>
            <Btn tipo="secundario" onClick={() => { setPidiendo(false); setGp(""); }}>Cancelar</Btn>
          </div>
        </div>)}
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      {!pidiendo && <Btn className="w-full" onClick={guardar} disabled={guardando || reparto.length === 0 || Math.round(suma * 100) !== 10000}>{guardando ? "Guardando…" : previos ? "Cambiar reparto" : "Guardar asesores"}</Btn>}
    </div>
  );
}
