"use client";
import { sinIdentificarse } from "@/lib/permisos";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSesion } from "@/lib/sesion";
import Identidad, { BarraQuien, type Quien } from "@/components/Identidad";
import { $, METODOS, errorTexto, terminalGuardada, diaLargo, hoyMX, nuevaClave, soloMonto } from "@/lib/fmt";
import TarjetaCobro from "@/components/TarjetaCobro";
import { Btn, Tarjeta, Aviso, inputCls } from "@/components/ui";
import DetalleVenta, { VentaRow } from "@/components/DetalleVenta";
import { avisar } from "@/lib/avisar";
import { useTiposCambio, aPesos, cubrir, fmtDivisa, fmtTc } from "@/lib/divisas";

const SEL = "*,ubicaciones(nombre)";
type Ap = { id: number; codigo: string; fecha: string; total: number; pagado: number; saldo: number; sucursal: string; cliente: string | null; telefono: string | null;
  ultimo_abono: string | null; asesores: string | null; mio: boolean; dias_sin_abono: number; dias_abierto: number; fecha_limite: string | null; dias_para_vencer: number | null };
type Res = { numero: number; saldo: number; atrasados: number; saldo_atrasado: number; casi: number; vencidos?: number; saldo_vencido?: number; por_vencer?: number };
type Filtro = "todos" | "atrasados" | "casi" | "recientes" | "vencidos";
const vence = (a: { fecha_limite: string | null; dias_para_vencer: number | null }) => {
  if (a.dias_para_vencer == null || !a.fecha_limite) return null;
  const d = a.dias_para_vencer, f = diaLargo(a.fecha_limite).replace(/ de \d{4}$/, "");
  if (d < 0) return { t: `Venció el ${f} (hace ${-d} ${-d === 1 ? "día" : "días"})`, c: "bg-[#a65d4e] text-white" };
  if (d === 0) return { t: "Vence hoy", c: "bg-[#a65d4e] text-white" };
  if (d <= 7) return { t: `Vence el ${f} (en ${d} ${d === 1 ? "día" : "días"})`, c: "bg-[#d9a066] text-carbon" };
  return { t: `Vence el ${f}`, c: "bg-white border border-linea text-stone-600" };
};
const color = (d: number) => d > 60 ? "bg-[#a65d4e] text-white" : d > 30 ? "bg-[#d9a066] text-carbon" : "bg-crema text-stone-700";

export default function ApartadosPagina() {
  return <Identidad titulo="Apartados">{(q, salir) => <Apartados q={q} salir={salir} />}</Identidad>;
}

function Apartados({ q: quien, salir }: { q: Quien; salir: () => void }) {
  const cli = quien.cli;
  const { ubicacion, turno, usuario } = useSesion();
  const soloMios = quien.rol === "asesor";
  const [q, setQ] = useState("");
  const [lista, setLista] = useState<Ap[]>([]);
  const [res, setRes] = useState<Res | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [orden, setOrden] = useState<"reciente" | "saldo" | "avance">("reciente");
  const [sel, setSel] = useState<VentaRow | null>(null);
  const [ver, setVer] = useState(0);
  const [metodo, setMetodo] = useState("tarjeta_credito");
  const [monto, setMonto] = useState("");
  const [moneda, setMoneda] = useState("MXN");
  const tcs = useTiposCambio();
  const tc = moneda !== "MXN" ? tcs.find((t) => t.moneda === moneda) : undefined;
  const [u4, setU4] = useState("");
  const [term, setTerm] = useState(terminalGuardada());
  const [msi, setMsi] = useState(0);
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);
  const [err, setErr] = useState("");

  const buscar = useCallback(async () => {
    const { data, error } = await cli.rpc("apartados_por_cobrar", { p_ubic: ubicacion?.id ?? null, p_q: q.trim() || null });
    if (error) { setErr(errorTexto(error)); return; }
    setErr(""); const d = data as { filas: Ap[]; resumen: Res }; setLista(d.filas || []); setRes(d.resumen);
  }, [q, ubicacion, cli]);
  useEffect(() => { const t = setTimeout(buscar, 300); return () => clearTimeout(t); }, [buscar]);

  const abrir = async (id: number) => {
    const { data } = await cli.from("ventas").select(SEL).eq("id", id).single();
    if (data) { setSel(data as unknown as VentaRow); setMsg(null); }
  };
  const vista = lista
    .filter((a) => filtro === "todos" || (filtro === "atrasados" ? a.dias_sin_abono > 30 : filtro === "vencidos" ? (a.dias_para_vencer ?? 0) < 0 : filtro === "casi" ? a.pagado / a.total >= 0.7 : a.dias_abierto <= 7))
    .sort((a, b) => orden === "saldo" ? b.saldo - a.saldo : orden === "avance" ? b.pagado / b.total - a.pagado / a.total : a.dias_sin_abono - b.dias_sin_abono);

  const [abonando, setAbonando] = useState(false);
  const claveAbono = useRef("");
  useEffect(() => { claveAbono.current = ""; }, [sel?.id, metodo, monto]);
  const abonar = async () => {
    if (!sel || !ubicacion) return;
    setMsg(null);
    if (metodo.startsWith("tarjeta") && u4.length !== 4) return setMsg({ t: "error", m: "Captura los últimos 4 dígitos" });
    if (metodo.startsWith("tarjeta") && !term) return setMsg({ t: "error", m: "Elige con qué terminal se cobró" });
    if (abonando) return;
    if (!claveAbono.current) claveAbono.current = nuevaClave();
    setAbonando(true);
    const args = { p_venta: sel.id, p_ubic: ubicacion.id, p_metodo: metodo, p_monto: Number(monto), p_ultimos4: u4 || null,
      p_terminal: metodo.startsWith("tarjeta") ? term : null, p_msi: metodo === "tarjeta_credito" ? msi : 0,
      ...(tc ? { p_moneda: tc.moneda, p_monto_moneda: Number(monto), p_tipo_cambio: tc.casa, p_monto: aPesos(Number(monto), tc.casa) } : {}) };
    let { data, error } = await cli.rpc("registrar_abono_unico", { p_clave: claveAbono.current, ...args });
    if (error && (error.code === "PGRST202" || /registrar_abono_unico/.test(error.message || ""))) ({ data, error } = await cli.rpc("registrar_abono", args));
    setAbonando(false);
    if (error) return setMsg({ t: "error", m: /fetch|network|Failed/i.test(error.message || "") ? "Se cortó el internet. Vuelve a tocar «Abonar»: el sistema no lo duplica." : errorTexto(error) });
    claveAbono.current = "";
    const d = data as { pagado: number; pendiente: number; estatus: string };
    if (d.estatus === "liquidada") avisar("apartado_liquidado", sel.id);
    setMsg({ t: "ok", m: d.estatus === "liquidada" ? "¡Apartado liquidado! Ya se puede entregar el producto." : `Abono registrado. Queda pendiente ${$(d.pendiente)}` });
    setSel({ ...sel, pagado: d.pagado, estatus: d.estatus }); setVer(ver + 1); setMonto(""); setU4(""); buscar();
  };

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">Apartados</h1>
      {!sinIdentificarse(quien.rol) && <BarraQuien q={quien} salir={salir} />}
      {res && !q && <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {([["Por cobrar", $(res.saldo), `${res.numero} apartados abiertos`, "todos"], ["Fecha límite vencida", $(res.saldo_vencido ?? 0), `${res.vencidos ?? 0} clientes · ${res.por_vencer ?? 0} vencen esta semana`, "vencidos"], ["Sin abono hace más de 30 días", $(res.saldo_atrasado), `${res.atrasados} clientes por recuperar`, "atrasados"],
          ["Casi liquidados", String(res.casi), "llevan 70% o más: a un abono de entregar", "casi"], ["Nuevos esta semana", String(lista.filter((a) => a.dias_abierto <= 7).length), "dales seguimiento desde ya", "recientes"]] as const).map(([t, v, n, f]) =>
          <button key={t} onClick={() => setFiltro(filtro === f ? "todos" : f)} className={`rounded-2xl border bg-white p-4 text-left transition ${filtro === f && f !== "todos" ? "border-oro ring-2 ring-oro/40" : "border-linea hover:border-oro"}`}>
            <div className="text-xs text-stone-500">{t}</div><div className="font-serif text-2xl">{v}</div><div className="text-xs text-stone-500">{n}</div></button>)}
      </div>}
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <Tarjeta titulo={filtro === "vencidos" ? "Con fecha límite vencida" : filtro === "atrasados" ? "Por recuperar (más de 30 días sin abonar)" : filtro === "casi" ? "Casi liquidados" : filtro === "recientes" ? "Nuevos esta semana" : "Apartados abiertos"}
        accion={<select className="rounded-lg border border-linea px-2 py-1 text-sm" value={orden} onChange={(e) => setOrden(e.target.value as never)}>
          <option value="reciente">Abono más reciente primero</option><option value="saldo">Mayor saldo</option><option value="avance">Más cerca de liquidar</option></select>}>
        <input className={inputCls} placeholder="Buscar por teléfono, código o nombre del cliente" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        {!q && <p className="mt-1 text-xs text-stone-500">{soloMios ? `Tus apartados de ${ubicacion?.nombre || "todas las sucursales"}. Para cobrarle a otro cliente, búscalo por teléfono, código o nombre.` : `Los de ${ubicacion?.nombre || "todas las sucursales"}. Al buscar se ve toda la empresa.`}</p>}
        {err && <div className="mt-2"><Aviso tipo="error">{err}</Aviso></div>}
        <ul className="mt-3 space-y-2">
          {vista.map((a) => { const pct = Math.round((a.pagado / a.total) * 100); return (
            <li key={a.id} className={`rounded-xl border p-3 ${sel?.id === a.id ? "border-oro bg-crema/50" : "border-linea bg-white"}`}>
              <button onClick={() => abrir(a.id)} className="w-full text-left">
                <div className="flex items-start justify-between gap-3"><div><b>{a.cliente || "Sin nombre"}</b><div className="text-xs text-stone-500">{a.codigo} · {a.sucursal}{a.asesores ? ` · ${a.asesores}` : ""}</div></div>
                  <div className="text-right"><div className="font-semibold text-[#a65d4e]">{$(a.saldo)}</div><div className="text-[11px] text-stone-500">de {$(a.total)}</div></div></div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-crema"><div className={`h-full rounded-full ${pct >= 70 ? "bg-emerald-600" : "bg-oro"}`} style={{ width: `${pct}%` }} /></div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]"><span>{pct}% pagado</span>
                  <span className={`rounded-full px-2 py-0.5 ${color(a.dias_sin_abono)}`}>{a.dias_sin_abono === 0 ? "Abonó hoy" : `${a.dias_sin_abono} días sin abonar`}</span>
                  {(() => { const v = vence(a); return v && <span className={`rounded-full px-2 py-0.5 ${v.c}`}>{v.t}</span>; })()}
                  <span className="text-stone-500">abierto hace {a.dias_abierto} días</span></div>
              </button>
            </li>); })}
          {vista.length === 0 && <li className="py-6 text-center text-stone-500">{q ? "Sin resultados" : "Nada en esta lista."}</li>}
        </ul>
      </Tarjeta>
      {sel && (
        <Tarjeta titulo="Detalle del apartado">
          <DetalleVenta cliente={cli} venta={sel} version={ver} />
          {sel.estatus === "abierta" && <FechaLimite cli={cli} venta={sel as VentaRow & { fecha_limite?: string | null }} onCambio={(f) => { setSel({ ...sel, fecha_limite: f } as VentaRow); buscar(); }} />}
          {msg && <div className="mt-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
          {sel.estatus === "abierta" && (turno || usuario?.vende_sin_turno ? (
            <div className="mt-4 space-y-2 border-t pt-3">
              <div className="font-medium">Registrar abono</div>
              <div className="flex gap-2">
                <select className="min-w-0 flex-1 rounded border px-2 py-2" value={tc ? `efectivo:${moneda}` : metodo} onChange={(e) => { const [m, mon] = e.target.value.split(":"); setMetodo(m); if ((mon || "MXN") !== moneda) setMonto(""); setMoneda(mon || "MXN"); }}>
                  {["efectivo", "tarjeta_credito", "tarjeta_debito", "transferencia"].map((m) => <option key={m} value={m}>{METODOS[m]}</option>)}
                  {tcs.map((t) => <option key={t.moneda} value={`efectivo:${t.moneda}`}>Efectivo {t.moneda}</option>)}
                </select>
                <input className="w-32 rounded border px-2 py-2 text-right" placeholder={tc ? `${tc.simbolo} monto` : "Monto"} inputMode="decimal" value={monto} onChange={(e) => setMonto(soloMonto(e.target.value))} />
              </div>
              {tc && Number(monto) > 0 && <p className="rounded bg-[#f3ece0] px-2 py-1.5 text-sm">{fmtDivisa(Number(monto), tc.simbolo)} a {fmtTc(tc.casa)} = <b>{$(aPesos(Number(monto), tc.casa))}</b> de abono. Si te da más, el cambio va en pesos.</p>}
              <TarjetaCobro metodo={metodo} terminal={term} msi={msi} onCambio={(t, m) => { setTerm(t); setMsi(m); }} />
              {metodo.startsWith("tarjeta") && <input className={inputCls} placeholder="Últimos 4 dígitos" maxLength={4} value={u4} onChange={(e) => setU4(e.target.value.replace(/\D/g, ""))} />}
              <div className="flex gap-2">
                <Btn onClick={abonar} disabled={abonando || !(Number(monto) > 0)}>{abonando ? "Guardando…" : "Abonar"}</Btn>
                <Btn tipo="secundario" onClick={() => setMonto(String(tc ? cubrir(sel.total - sel.pagado, tc.casa) : Math.round((sel.total - sel.pagado) * 100) / 100))}>Liquidar todo</Btn>
              </div>
            </div>
          ) : <div className="mt-3"><Aviso tipo="info">Abre el día para recibir abonos.</Aviso></div>)}
        </Tarjeta>
      )}
      </div>
    </div>
  );
}

function FechaLimite({ cli, venta, onCambio }: { cli: Quien["cli"]; venta: VentaRow & { fecha_limite?: string | null }; onCambio: (f: string) => void }) {
  const [f, setF] = useState(venta.fecha_limite || "");
  const [msg, setMsg] = useState("");
  useEffect(() => { setF(venta.fecha_limite || ""); setMsg(""); }, [venta.id, venta.fecha_limite]);
  const guardar = async () => {
    const { error } = await cli.rpc("fijar_fecha_limite", { p_venta: venta.id, p_fecha: f });
    if (error) return setMsg(errorTexto(error));
    setMsg("Fecha límite guardada"); onCambio(f);
  };
  const vencida = venta.fecha_limite && venta.fecha_limite < hoyMX();
  return (
    <div className={`mt-3 rounded-xl border px-3 py-2 text-sm ${vencida ? "border-[#a65d4e] bg-[#a65d4e]/10" : "border-linea bg-crema/50"}`}>
      <div className="font-medium">{venta.fecha_limite ? `Liquidar a más tardar: ${diaLargo(venta.fecha_limite)}` : "Sin fecha límite"}{vencida ? " · vencida" : ""}</div>
      <div className="mt-1.5 flex items-center gap-2">
        <input type="date" min={hoyMX()} className="rounded border border-linea bg-white px-2 py-1" value={f} onChange={(e) => setF(e.target.value)} />
        <Btn tipo="secundario" onClick={guardar} disabled={!f || f === venta.fecha_limite}>{venta.fecha_limite ? "Cambiar fecha" : "Poner fecha"}</Btn>
      </div>
      {msg && <div className="mt-1 text-xs text-stone-600">{msg}</div>}
    </div>
  );
}
