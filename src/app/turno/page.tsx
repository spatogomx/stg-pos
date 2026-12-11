"use client";
import { useCallback, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $, METODOS, errorTexto } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, Campo, inputCls } from "@/components/ui";
import ContadorEfectivo from "@/components/ContadorEfectivo";
import { avisar } from "@/lib/avisar";

export default function TurnoPage() {
  const { ubicacion, turno, refrescarTurno } = useSesion();
  const [contado, setContado] = useState<number | null>(null);
  const [retiro, setRetiro] = useState("");
  const [notas, setNotas] = useState("");
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);
  const [porMetodo, setPorMetodo] = useState<Record<string, number>>({});
  const [enCaja, setEnCaja] = useState<number | null>(null);
  const onTotal = useCallback((t: number | null) => setContado(t), []);

  useEffect(() => {
    if (!turno) return;
    (async () => {
      const { data } = await supabase.from("pagos").select("metodo,monto").eq("turno_id", turno.id);
      const r: Record<string, number> = {};
      (data || []).forEach((p) => (r[p.metodo] = (r[p.metodo] || 0) + Number(p.monto)));
      setPorMetodo(r);
      const { data: e } = await supabase.rpc("efectivo_en_caja", { p_turno: turno.id });
      setEnCaja(Number(e));
    })();
  }, [turno]);

  if (!ubicacion) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;

  const abrir = async () => {
    setMsg(null);
    const { error } = await supabase.rpc("abrir_turno", { p_ubicacion: ubicacion.id, p_efectivo: contado ?? 0, p_notas: notas || null });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    setNotas(""); await refrescarTurno(); setMsg({ t: "ok", m: "Día abierto. ¡A vender!" });
  };

  const cerrar = async () => {
    if (contado === null) return setMsg({ t: "error", m: "Cuenta el efectivo antes de cerrar." });
    setMsg(null);
    const { data, error } = await supabase.rpc("cerrar_turno", { p_turno: turno!.id, p_contado: contado, p_retiro: Number(retiro) || 0, p_notas: notas || null });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    const d = data as { sistema: number; contado: number; diferencia: number };
    avisar("cierre", turno!.id);
    await refrescarTurno();
    setMsg({ t: Math.abs(d.diferencia) < 1 ? "ok" : "error",
      m: `Día cerrado. Sistema: ${$(d.sistema)} · Contado: ${$(d.contado)} · Diferencia: ${$(d.diferencia)}` });
  };

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">{turno ? "Cerrar el día" : "Abrir el día"} · {ubicacion.nombre}</h1>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      {turno && (
        <Tarjeta titulo="Lo cobrado hoy">
          <ul className="space-y-1">
            <li className="flex justify-between"><span>Efectivo inicial</span><b>{$(turno.efectivo_inicial)}</b></li>
            {Object.entries(porMetodo).map(([m, v]) => (
              <li key={m} className="flex justify-between"><span>{METODOS[m] || m}</span><b>{$(v)}</b></li>
            ))}
            <li className="flex justify-between border-t pt-1 text-lg"><span>Efectivo que debe haber en caja</span><b>{enCaja !== null ? $(enCaja) : "…"}</b></li>
          </ul>
        </Tarjeta>
      )}
      <Tarjeta titulo={turno ? "Cuenta el efectivo de la caja" : "Cuenta el efectivo inicial"}>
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
        <div className="mt-4">
          {turno ? <Btn tipo="peligro" onClick={cerrar} disabled={contado === null}>Cerrar el día</Btn>
                 : <Btn onClick={abrir}>Abrir el día con {$(contado ?? 0)}</Btn>}
        </div>
      </Tarjeta>
    </div>
  );
}
