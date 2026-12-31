"use client";
import { pendientes } from "@/lib/sinInternet";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSesion } from "@/lib/sesion";
import { supabase, emailDe } from "@/lib/supabase";
import { debeCambiar, AVISO_CAMBIO } from "@/lib/contrasenaTemporal";
import { clienteTemporal } from "@/lib/clienteTemporal";
import { $, METODOS, errorTexto } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, Campo, inputCls } from "@/components/ui";
import ContadorEfectivo from "@/components/ContadorEfectivo";
import FacialesSinMarcar from "@/components/FacialesSinMarcar";
import { avisar } from "@/lib/avisar";
import ConteoInventario, { ConteoLinea } from "@/components/ConteoInventario";

export default function TurnoPage() {
  const { ubicacion, turno, refrescarTurno, usuario } = useSesion();
  const esAdmin = usuario?.rol === "admin";  // el arqueo es ciego: solo administración ve cuánto debería haber
  const router = useRouter();
  // Al entrar a esta pantalla se vuelve a revisar: si otra computadora ya abrió el día, no se pide abrir ni contar
  useEffect(() => { refrescarTurno(); }, [refrescarTurno]);

  const [contado, setContado] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [denom, setDenom] = useState<Record<string, number>>({});
  const [retiro, setRetiro] = useState<number | null>(null);
  const [denomRetiro, setDenomRetiro] = useState<Record<string, number>>({});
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
  const onDenom = useCallback((d: Record<string, number>) => setDenom(d), []);
  const onRetiro = useCallback((t: number | null) => setRetiro(t), []);
  const [monedas, setMonedas] = useState<string[]>([]);
  const [divisas, setDivisas] = useState<Record<string, string>>({});
  const onDenomRetiro = useCallback((d: Record<string, number>) => setDenomRetiro(d), []);

  useEffect(() => {
    if (!turno) return;
    (async () => {
      const { data } = await supabase.from("pagos").select("metodo,monto,moneda").eq("turno_id", turno.id);
      const r: Record<string, number> = {};
      (data || []).filter((p) => (p.moneda || "MXN") === "MXN").forEach((p) => (r[p.metodo] = (r[p.metodo] || 0) + Number(p.monto)));
      const { data: mons } = await supabase.rpc("monedas_del_turno", { p_turno: turno.id }); setMonedas((mons as string[]) || []);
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
    if (await debeCambiar(c)) { c.auth.signOut().catch(() => {}); setMsg({ t: "error", m: AVISO_CAMBIO }); return null; }
    // Solo asesores y gerentes abren y cierran el día (la base también lo exige)
    const { data: { user } } = await c.auth.getUser();
    const { data: yo } = await c.from("usuarios").select("rol").eq("auth_id", user?.id ?? "").maybeSingle();
    if (!["asesor", "gerente"].includes((yo as { rol?: string } | null)?.rol || "")) {
      c.auth.signOut().catch(() => {}); setMsg({ t: "error", m: "Solo asesores y gerentes de la sucursal pueden abrir o cerrar el día. Confirma con el usuario de un asesor o gerente." }); return null; }
    return c;
  };

  const abrir = async () => { if (ocupado) return; setOcupado(true); try { await abrirDia(); } finally { setOcupado(false); } };
  const cerrar = async () => { if (ocupado) return; setOcupado(true); try { await cerrarDia(); } finally { setOcupado(false); } };
  const abrirDia = async () => {
    setMsg(null);
    if (ubicacion) {
      const { data: ya } = await supabase.from("turnos").select("id").eq("ubicacion_id", ubicacion.id).is("cerrado", null).limit(1);
      if (ya && ya.length) { await refrescarTurno(); return setMsg({ t: "ok", m: "El día de esta sucursal ya estaba abierto. No hace falta volver a abrir ni contar." }); }
    }
    if (!conteoListo) return setMsg({ t: "error", m: "Termina el conteo de inventario (y explica los faltantes) antes de abrir." });
    const c = await confirmarPersona(); if (!c) return;
    const { data: tid, error } = await c.rpc("abrir_turno", { p_ubicacion: ubicacion.id, p_efectivo: contado ?? 0, p_notas: notas || null, p_conteo: conteoJson(), p_denom: denom });
    c.auth.signOut().catch(() => {});
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    if (conteo.completo && conteo.faltantes > 0) avisar("conteo", `${tid}-apertura`);
    setNotas(""); setQuien(""); await refrescarTurno(); setMsg({ t: "ok", m: "Día abierto. ¡A vender!" });
  };

  const cerrarDia = async () => {
    const sinSubir = pendientes().filter((p) => p.ubicacion_id === ubicacion?.id).length;
    if (sinSubir) return setMsg({ t: "error", m: `Hay ${sinSubir} ${sinSubir === 1 ? "venta guardada" : "ventas guardadas"} sin internet en esta computadora. Espera a que se suban (franja de arriba) y luego cierra el día.` });
    if (contado === null) return setMsg({ t: "error", m: "Cuenta el efectivo antes de cerrar." });
    setMsg(null);
    if (!conteoListo) return setMsg({ t: "error", m: "Termina el conteo de inventario (y explica los faltantes) antes de cerrar." });
    if ((retiro ?? 0) > contado) return setMsg({ t: "error", m: "El sobre no puede llevar más efectivo del que contaste en la caja." });
    if (monedas.some((m) => divisas[m] === undefined || divisas[m] === "")) return setMsg({ t: "error", m: `Cuenta también las divisas: ${monedas.join(", ")} (pon 0 si no hay).` });
    const c = await confirmarPersona(); if (!c) return;
    const tid = turno!.id;
    if (monedas.length) {
      const r = await c.rpc("guardar_divisas", { p_turno: tid, p_conteo: Object.fromEntries(monedas.map((m) => [m, Number(divisas[m]) || 0])) });
      if (r.error) { c.auth.signOut().catch(() => {}); return setMsg({ t: "error", m: errorTexto(r.error) }); }
    }
    const { data, error } = await c.rpc("cerrar_turno", { p_turno: tid, p_contado: contado, p_retiro: retiro ?? 0, p_notas: notas || null, p_conteo: conteoJson(), p_denom: denom, p_denom_retiro: denomRetiro });
    c.auth.signOut().catch(() => {});
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setQuien("");
    void data;
    avisar("cierre", tid);
    if (conteo.completo && conteo.faltantes > 0) avisar("conteo", `${turno!.id}-cierre`);
    await refrescarTurno();
    router.push(`/reporte-dia/${tid}?cierre=1`);
  };

  return (
    <div className="space-y-4">
      <div className={`rounded-2xl px-6 py-5 ${turno ? "bg-[#4a2a24] text-white" : "bg-[#e6efe3] text-[#1f3d1a]"}`}>
        <div className="text-xs font-semibold uppercase tracking-[0.2em] opacity-80">{turno ? "Cierre del día" : "Apertura del día"}</div>
        <h1 className="font-serif text-4xl">{turno ? "Cerrar" : "Abrir"} {ubicacion.nombre}</h1>
        <p className="mt-1 text-sm opacity-90">{turno ? "Cuenta inventario y efectivo, separa el sobre y confirma. Al final sale el Reporte X para fotografiarlo." : "Cuenta el inventario y el efectivo inicial y confirma con tu usuario para empezar a vender."}</p>
      </div>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      {turno && <FacialesSinMarcar ubicacionId={ubicacion.id} />}
      {!turno && <CierreAutomatico ubicacionId={ubicacion.id} />}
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
        <ContadorEfectivo onTotal={onTotal} onDetalle={onDenom} titulo={turno ? "Efectivo en caja" : "Efectivo inicial"} />
      </Tarjeta>
      {turno && monedas.length > 0 && (
        <Tarjeta titulo="Divisas en caja">
          <p className="mb-3 text-sm text-stone-600">Hoy se cobró en otra moneda. Cuenta esos billetes aparte (no los sumes al efectivo en pesos) y guárdalos en el sobre.</p>
          <div className="flex flex-wrap gap-3">{monedas.map((m) => (
            <Campo key={m} label={`${m} en caja`}><input className={inputCls + " w-36"} inputMode="decimal" value={divisas[m] ?? ""} onChange={(e) => setDivisas({ ...divisas, [m]: e.target.value })} /></Campo>))}</div>
        </Tarjeta>
      )}
      {turno && (
        <Tarjeta titulo="3. Retiro de efectivo (lo que se guarda en sobre)">
          <p className="mb-3 text-sm text-stone-600">Cuenta los billetes y monedas que van al sobre. Quedan guardados con el cierre del día.</p>
          <ContadorEfectivo onTotal={onRetiro} onDetalle={onDenomRetiro} titulo="Total del sobre" />
          {contado !== null && retiro !== null && <p className="mt-1 text-sm text-stone-600">Se queda en caja para mañana: <b>{$(Math.max(0, contado - retiro))}</b></p>}
        </Tarjeta>
      )}
      <Tarjeta titulo={turno ? "4. Confirma el cierre" : "3. Confirma la apertura"}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Notas"><input className={inputCls} value={notas} onChange={(e) => setNotas(e.target.value)} /></Campo>
        </div>
        <div className="mt-4 border-t border-crema pt-4">
          {(() => { const falta = [!conteoListo && "terminar el conteo de inventario (cada producto con su cantidad, aunque sea 0, y explicar los faltantes)",
            turno && contado === null && "contar el efectivo (si no hay, toca \"No hay efectivo ($0)\")", !quien && "tu usuario", !clave && "tu contraseña"].filter(Boolean);
            return falta.length > 0 && <p className="mb-2 text-sm text-[#7a2e22]">Para {turno ? "cerrar" : "abrir"} falta: {falta.join(" · ")}.</p>; })()}
          <p className="mb-2 text-sm text-stone-600">Confirma con tu usuario y contraseña. El {turno ? "cierre" : "apertura"} queda a tu nombre. Solo asesores y gerentes de la sucursal pueden {turno ? "cerrar" : "abrir"} el día.</p>
          <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" autoComplete="off"
            onSubmit={(e) => { e.preventDefault(); if (turno) cerrar(); else abrir(); }}>
            <Campo label="Tu usuario"><input className={inputCls} value={quien} onChange={(e) => setQuien(e.target.value)} autoCapitalize="none" autoComplete="off" /></Campo>
            <Campo label="Tu contraseña"><input className={inputCls} type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" /></Campo>
            {turno ? <Btn type="submit" tipo="peligro" disabled={ocupado || contado === null || !quien || !clave || !conteoListo}>{ocupado ? "Cerrando…" : "Cerrar el día"}</Btn>
                   : <Btn type="submit" disabled={ocupado || !quien || !clave || !conteoListo}>{ocupado ? "Abriendo…" : `Abrir el día con ${$(contado ?? 0)}`}</Btn>}
          </form>
        </div>
      </Tarjeta>
    </div>
  );
}

// Si el último día se cerró solo (nadie lo cerró), se avisa al abrir
function CierreAutomatico({ ubicacionId }: { ubicacionId: number }) {
  const [d, setD] = useState<{ fecha: string; abrio: string | null } | null>(null);
  useEffect(() => { supabase.rpc("ultimo_cierre_automatico", { p_ubic: ubicacionId }).then(({ data }) => setD((data as { fecha: string; abrio: string | null } | null) || null)); }, [ubicacionId]);
  if (!d) return null;
  const f = new Date(d.fecha + "T12:00:00").toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
  return <Aviso tipo="error">El día del <b>{f}</b>{d.abrio ? ` (lo abrió ${d.abrio})` : ""} no se cerró y el sistema lo cerró solo a las 11:30 pm, sin contar efectivo ni inventario. Cuenta todo con mucho cuidado al abrir: cualquier diferencia se revisa con tu gerente.</Aviso>;
}
