"use client";
import { useCallback, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase, emailDe } from "@/lib/supabase";
import { clienteTemporal } from "@/lib/clienteTemporal";
import { $, METODOS, errorTexto } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, Campo, inputCls } from "@/components/ui";
import ContadorEfectivo from "@/components/ContadorEfectivo";
import { avisar } from "@/lib/avisar";
import ConteoInventario, { ConteoLinea } from "@/components/ConteoInventario";

export default function TurnoPage() {
  const { ubicacion, turno, refrescarTurno, usuario } = useSesion();
  const esAdmin = usuario?.rol === "admin";  // el arqueo es ciego: solo administración ve cuánto debería haber
  const [contado, setContado] = useState<number | null>(null);
  const [retiro, setRetiro] = useState("");
  const [notas, setNotas] = useState("");
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);
  const [porMetodo, setPorMetodo] = useState<Record<string, number>>({});
  const [enCaja, setEnCaja] = useState<number | null>(null);
  const [quien, setQuien] = useState("");
  const [clave, setClave] = useState("");
  const [abrioNombre, setAbrioNombre] = useState("");
  const [conteo, setConteo] = useState<{ lineas: ConteoLinea[]; completo: boolean; faltantes: number }>({ lineas: [], completo: false, faltantes: 0 });
  const onConteo = useCallback((lineas: ConteoLinea[], completo: boolean, faltantes: number) => setConteo({ lineas, completo, faltantes }), []);
  // Mientras se prueba la app, el conteo se puede apagar en Administración → Configuración
  const [conteoOblig, setConteoOblig] = useState(true);
  useEffect(() => { (async () => {
    const { data } = await supabase.from("config").select("valor").eq("clave", "conteo_obligatorio").maybeSingle();
    if (data) setConteoOblig(data.valor !== false && data.valor !== "false");
  })(); }, []);
  const conteoListo = !conteoOblig || conteo.completo;
  const conteoJson = () => !conteoOblig && !conteo.completo ? null : conteo.lineas.map((l) => ({ producto_id: l.producto_id, contado: l.contado === "" ? null : Number(l.contado), comentario: l.comentario }));
  const onTotal = useCallback((t: number | null) => setContado(t), []);

  useEffect(() => {
    if (!turno) return;
    (async () => {
      const { data } = await supabase.from("pagos").select("metodo,monto").eq("turno_id", turno.id);
      const r: Record<string, number> = {};
      (data || []).forEach((p) => (r[p.metodo] = (r[p.metodo] || 0) + Number(p.monto)));
      setPorMetodo(r);
      if (esAdmin) { const { data: e } = await supabase.rpc("efectivo_en_caja", { p_turno: turno.id }); setEnCaja(Number(e)); }
      const { data: t } = await supabase.from("turnos").select("abierto,abierto_por:usuarios!turnos_abierto_por_fkey(nombre)").eq("id", turno.id).maybeSingle();
      const ab = t as unknown as { abierto: string; abierto_por: { nombre: string } | null } | null;
      setAbrioNombre(ab?.abierto_por ? `${ab.abierto_por.nombre} · ${new Date(ab.abierto).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}` : "");
    })();
  }, [turno, esAdmin]);

  if (!ubicacion) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;

  // Quien abre o cierra confirma con su usuario y contraseña: el movimiento queda a su nombre
  const confirmarPersona = async () => {
    const c = clienteTemporal();
    const { error } = await c.auth.signInWithPassword({ email: emailDe(quien), password: clave });
    setClave("");
    if (error) { setMsg({ t: "error", m: "Usuario o contraseña incorrectos" }); return null; }
    return c;
  };

  const abrir = async () => {
    setMsg(null);
    if (!conteoListo) return setMsg({ t: "error", m: "Termina el conteo de inventario (y explica los faltantes) antes de abrir." });
    const c = await confirmarPersona(); if (!c) return;
    const { data: tid, error } = await c.rpc("abrir_turno", { p_ubicacion: ubicacion.id, p_efectivo: contado ?? 0, p_notas: notas || null, p_conteo: conteoJson() });
    c.auth.signOut().catch(() => {});
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    if (conteo.completo && conteo.faltantes > 0) avisar("conteo", `${tid}-apertura`);
    setNotas(""); setQuien(""); await refrescarTurno(); setMsg({ t: "ok", m: "Día abierto. ¡A vender!" });
  };

  const cerrar = async () => {
    if (contado === null) return setMsg({ t: "error", m: "Cuenta el efectivo antes de cerrar." });
    setMsg(null);
    if (!conteoListo) return setMsg({ t: "error", m: "Termina el conteo de inventario (y explica los faltantes) antes de cerrar." });
    const c = await confirmarPersona(); if (!c) return;
    const { data, error } = await c.rpc("cerrar_turno", { p_turno: turno!.id, p_contado: contado, p_retiro: Number(retiro) || 0, p_notas: notas || null, p_conteo: conteoJson() });
    c.auth.signOut().catch(() => {});
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setQuien("");
    const d = data as { sistema: number; contado: number; diferencia: number };
    avisar("cierre", turno!.id);
    if (conteo.completo && conteo.faltantes > 0) avisar("conteo", `${turno!.id}-cierre`);
    await refrescarTurno();
    const cuadra = Math.abs(d.diferencia) < 1;
    setMsg({ t: cuadra ? "ok" : "error",
      m: cuadra ? `Día cerrado. El efectivo cuadró: ${$(d.contado)}.`
        : `Día cerrado. Contaste ${$(d.contado)} y hay una ${d.diferencia < 0 ? "faltante" : "sobrante"} de ${$(Math.abs(d.diferencia))}. Ya se avisó a administración.` });
  };

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">{turno ? "Cerrar el día" : "Abrir el día"} · {ubicacion.nombre}</h1>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      {turno && (
        <Tarjeta titulo="Lo cobrado hoy">
          <ul className="space-y-1">
            {abrioNombre && <li className="flex justify-between text-sm text-stone-500"><span>Abrió</span><span>{abrioNombre}</span></li>}
            <li className="flex justify-between"><span>Efectivo inicial</span><b>{$(turno.efectivo_inicial)}</b></li>
            {Object.entries(porMetodo).filter(([m]) => esAdmin || m !== "efectivo").map(([m, v]) => (
              <li key={m} className="flex justify-between"><span>{METODOS[m] || m}</span><b>{$(v)}</b></li>
            ))}
            {esAdmin ? <li className="flex justify-between border-t pt-1 text-lg"><span>Efectivo que debe haber en caja</span><b>{enCaja !== null ? $(enCaja) : "…"}</b></li>
              : <li className="border-t pt-2 text-sm text-stone-500">Cuenta el efectivo sin ver cuánto debería haber: el sistema compara tu conteo al cerrar (arqueo ciego).</li>}
          </ul>
        </Tarjeta>
      )}
      <Tarjeta titulo={`1. Conteo de inventario ${turno ? "de cierre" : "de apertura"}${conteoOblig ? "" : " (opcional en pruebas)"}`}>
        {!conteoOblig && <p className="mb-3 rounded-lg bg-crema px-3 py-2 text-sm text-stone-600">El conteo está desactivado mientras se prueba la app. Puedes abrir y cerrar sin contar.</p>}
        <ConteoInventario key={`${ubicacion.id}-${turno?.id ?? "nuevo"}`} ubicacionId={ubicacion.id} onCambio={onConteo} />
      </Tarjeta>
      <Tarjeta titulo={turno ? "2. Cuenta el efectivo de la caja" : "2. Cuenta el efectivo inicial"}>
        <ContadorEfectivo onTotal={onTotal} />
      </Tarjeta>
      <Tarjeta>
        <div className="grid gap-3 sm:grid-cols-2">
          {turno && (
            <Campo label="Retiro de efectivo (lo que se lleva logística)">
              <input className={inputCls} inputMode="decimal" value={retiro} onChange={(e) => setRetiro(e.target.value)} />
            </Campo>
          )}
          <Campo label="Notas"><input className={inputCls} value={notas} onChange={(e) => setNotas(e.target.value)} /></Campo>
        </div>
        <div className="mt-4 border-t border-crema pt-4">
          {!conteoListo && <p className="mb-2 text-sm text-[#7a2e22]">Primero termina el conteo de inventario.</p>}
          <p className="mb-2 text-sm text-stone-600">Confirma con tu usuario y contraseña. El {turno ? "cierre" : "apertura"} queda a tu nombre.</p>
          <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" autoComplete="off"
            onSubmit={(e) => { e.preventDefault(); if (turno) cerrar(); else abrir(); }}>
            <Campo label="Tu usuario"><input className={inputCls} value={quien} onChange={(e) => setQuien(e.target.value)} autoCapitalize="none" autoComplete="off" /></Campo>
            <Campo label="Tu contraseña"><input className={inputCls} type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" /></Campo>
            {turno ? <Btn type="submit" tipo="peligro" disabled={contado === null || !quien || !clave || !conteoListo}>Cerrar el día</Btn>
                   : <Btn type="submit" disabled={!quien || !clave || !conteoListo}>Abrir el día con {$(contado ?? 0)}</Btn>}
          </form>
        </div>
      </Tarjeta>
    </div>
  );
}
