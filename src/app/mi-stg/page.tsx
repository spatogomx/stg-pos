"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { emailDe } from "@/lib/supabase";
import { $, fecha, hoyMX } from "@/lib/fmt";
import { Btn, Campo, Tarjeta, Aviso, inputCls, inputBase } from "@/components/ui";

// Cliente aparte: la sesión de "Mi STG" vive solo en memoria y no toca la sesión de la caja
const nuevoCliente = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co",
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder",
  { auth: { persistSession: false, autoRefreshToken: false, storageKey: "stg-mi-stg" } });

type Com = { periodo: string; sucursal: string; venta_con_iva: number; porcentaje: number; base_comision: number; comision: number };
type Venta = { venta_id: number; codigo: string; fecha: string; sucursal: string; tipo: string; estatus: string; cliente: string | null; total: number; pagado: number; mi_porcentaje: number; mi_parte: number };
type Cli = { cliente_id: number; nombre: string; telefono: string | null; compras: number; total_comprado: number; ultima_compra: string; saldo_apartados: number };
type Yo = { nombre: string; nivel: string; esquema: string; fecha_ingreso: string | null };

const MIN_INACTIVO = 3;
const lunes = (d: string) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
const ESQ: Record<string, string> = { islas_diario: "Isla (diario)", tienda_semanal: "Tienda (semanal)", especial_semanal: "Especial", hibrido_medio_iva: "Isla · tienda ÷1.08" };

export default function MiMundo() {
  const [sb, setSb] = useState<SupabaseClient | null>(null);
  const [yo, setYo] = useState<Yo | null>(null);
  const [usuario, setUsuario] = useState("");
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const salir = useCallback(() => {
    sb?.auth.signOut().catch(() => {});
    setSb(null); setYo(null); setPass("");
  }, [sb]);

  // Se cierra solo tras unos minutos sin tocar nada
  const reiniciarReloj = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(salir, MIN_INACTIVO * 60 * 1000);
  }, [salir]);
  useEffect(() => {
    if (!yo) return;
    reiniciarReloj();
    const ev = ["click", "keydown", "scroll", "touchstart"];
    ev.forEach((e) => window.addEventListener(e, reiniciarReloj));
    return () => { ev.forEach((e) => window.removeEventListener(e, reiniciarReloj)); if (timer.current) clearTimeout(timer.current); };
  }, [yo, reiniciarReloj]);
  useEffect(() => () => { sb?.auth.signOut().catch(() => {}); }, [sb]);

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault(); setError("");
    const c = nuevoCliente();
    const { data, error } = await c.auth.signInWithPassword({ email: emailDe(usuario), password: pass });
    setPass("");
    if (error) return setError("Usuario o contraseña incorrectos");
    const { data: u } = await c.from("usuarios").select("nombre,nivel,esquema,fecha_ingreso").eq("auth_id", data.user.id).maybeSingle();
    if (!u) { await c.auth.signOut(); return setError("Tu acceso no está ligado a un usuario de la app"); }
    setSb(c); setYo(u as Yo); setUsuario("");
  };

  if (!sb || !yo) return (
    <div className="mx-auto max-w-sm pt-6">
      <Tarjeta titulo="Mi STG">
        <p className="mb-4 text-sm text-stone-600">Tus ventas, comisiones y clientes. Solo tú los puedes ver con tu contraseña. Se cierra solo tras {MIN_INACTIVO} minutos sin uso.</p>
        <form onSubmit={entrar} className="space-y-3" autoComplete="off">
          <Campo label="Tu usuario"><input className={inputCls} value={usuario} onChange={(e) => setUsuario(e.target.value)} autoCapitalize="none" autoComplete="off" /></Campo>
          <Campo label="Tu contraseña"><input className={inputCls} type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" /></Campo>
          {error && <Aviso tipo="error">{error}</Aviso>}
          <Btn type="submit" className="w-full py-3" disabled={!usuario || !pass}>Entrar a Mi STG</Btn>
        </form>
      </Tarjeta>
    </div>
  );

  return <Panel sb={sb} yo={yo} salir={salir} />;
}

function Panel({ sb, yo, salir }: { sb: SupabaseClient; yo: Yo; salir: () => void }) {
  const hoy = hoyMX();
  const [desde, setDesde] = useState(lunes(hoy));
  const [hasta, setHasta] = useState(hoy);
  const [com, setCom] = useState<Com[]>([]);
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [clientes, setClientes] = useState<Cli[]>([]);
  const [tab, setTab] = useState<"resumen" | "ventas" | "clientes">("resumen");
  const [q, setQ] = useState("");

  useEffect(() => {
    (async () => {
      const [a, b] = await Promise.all([
        sb.rpc("mis_comisiones", { p_desde: desde, p_hasta: hasta }),
        sb.rpc("mis_ventas", { p_desde: desde, p_hasta: hasta }),
      ]);
      setCom((a.data as Com[]) || []); setVentas((b.data as Venta[]) || []);
    })();
  }, [sb, desde, hasta]);
  useEffect(() => { (async () => { const { data } = await sb.rpc("mis_clientes"); setClientes((data as Cli[]) || []); })(); }, [sb]);

  const apoyo = useMemo(() => {
    if (!yo.fecha_ingreso) return 0;
    const ing = new Date(yo.fecha_ingreso + "T00:00:00Z"); let t = 0;
    for (let w = new Date(lunes(desde) + "T00:00:00Z"); w <= new Date(hasta + "T00:00:00Z"); w = new Date(w.getTime() + 7 * 864e5)) {
      if (w < new Date(desde + "T00:00:00Z") || w < ing) continue;
      const sem = Math.floor((w.getTime() - ing.getTime()) / (7 * 864e5)) + 1;
      const cuatro = new Date(ing); cuatro.setUTCMonth(cuatro.getUTCMonth() + 4);
      t += sem <= 8 ? 500 : w < cuatro ? 1000 : 0;
    }
    return t;
  }, [yo.fecha_ingreso, desde, hasta]);

  const ventaTotal = com.reduce((s, c) => s + Number(c.venta_con_iva), 0);
  const comTotal = com.reduce((s, c) => s + Number(c.comision), 0);
  const apartadosNuevos = ventas.filter((v) => v.tipo === "apartado").length;
  const vistaCli = clientes.filter((c) => !q || c.nombre.toLowerCase().includes(q.toLowerCase()) || (c.telefono || "").includes(q));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">Hola, {yo.nombre}</h1>
          <p className="text-sm text-stone-500">Nivel {yo.nivel} · {ESQ[yo.esquema] || yo.esquema}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input type="date" className={inputBase + " w-40"} value={desde} onChange={(e) => setDesde(e.target.value)} /> a
          <input type="date" className={inputBase + " w-40"} value={hasta} onChange={(e) => setHasta(e.target.value)} />
          <Btn tipo="secundario" onClick={() => { setDesde(lunes(hoy)); setHasta(hoy); }}>Esta semana</Btn>
          <Btn onClick={salir}>Cerrar Mi STG</Btn>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["Venta cobrada", $(ventaTotal)], ["Comisión estimada", $(comTotal)], ["Apoyo", $(apoyo)], ["Total a recibir", $(comTotal + apoyo)]].map(([t, v], i) => (
          <div key={t} className={`rounded-2xl border px-4 py-3 ${i === 3 ? "border-oro bg-carbon text-oro-claro" : "border-linea bg-white"}`}>
            <div className="font-serif text-3xl font-semibold">{v}</div>
            <div className={`text-xs uppercase tracking-wider ${i === 3 ? "text-stone-400" : "text-stone-500"}`}>{t}</div>
          </div>
        ))}
      </div>

      <div className="flex gap-2">
        {(["resumen", "ventas", "clientes"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-full px-4 py-1.5 text-sm ${tab === t ? "bg-carbon text-oro-claro" : "border border-linea bg-white"}`}>
            {{ resumen: "Comisión por día", ventas: `Mis ventas (${ventas.length})`, clientes: `Mis clientes (${clientes.length})` }[t]}</button>
        ))}
      </div>

      {tab === "resumen" && (
        <Tarjeta titulo="Cómo se calcula tu comisión">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-stone-500"><th>Día / semana</th><th>Sucursal</th><th className="text-right">Venta cobrada</th><th className="text-right">Base</th><th className="text-right">%</th><th className="text-right">Comisión</th></tr></thead>
            <tbody>{com.map((c) => (
              <tr key={c.periodo + c.sucursal} className="border-t border-crema">
                <td className="py-1.5">{new Date(String(c.periodo).slice(0, 10) + "T12:00:00Z").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</td>
                <td>{c.sucursal}</td><td className="text-right">{$(c.venta_con_iva)}</td><td className="text-right">{$(c.base_comision)}</td>
                <td className="text-right">{c.porcentaje}%</td><td className="text-right font-semibold">{$(c.comision)}</td>
              </tr>
            ))}
            {com.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-stone-500">Sin ventas cobradas en estas fechas</td></tr>}</tbody>
          </table>
          <p className="mt-3 text-xs text-stone-500">En islas la comisión es sobre el total; en tiendas sobre la venta sin IVA. Incluye abonos de apartados cobrados en el periodo. Es una estimación: el pago final lo confirma administración.</p>
        </Tarjeta>
      )}

      {tab === "ventas" && (
        <Tarjeta titulo={`Mis ventas · ${apartadosNuevos} apartados`}>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-stone-500"><th>Fecha</th><th>Código</th><th>Cliente</th><th>Sucursal</th><th className="text-right">Total</th><th className="text-right">Mi parte</th><th className="text-right">Pendiente</th></tr></thead>
            <tbody>{ventas.map((v) => (
              <tr key={v.venta_id} className="border-t border-crema">
                <td className="py-1.5">{fecha(v.fecha)}</td><td className="font-mono text-xs">{v.codigo}</td><td>{v.cliente || "—"}</td><td>{v.sucursal}</td>
                <td className="text-right">{$(v.total)}</td><td className="text-right">{$(v.mi_parte)} <span className="text-xs text-stone-400">({v.mi_porcentaje}%)</span></td>
                <td className={`text-right ${v.total - v.pagado > 0 ? "text-[#7a2e22]" : "text-stone-400"}`}>{v.total - v.pagado > 0 ? $(v.total - v.pagado) : "—"}</td>
              </tr>
            ))}
            {ventas.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-stone-500">Sin ventas en estas fechas</td></tr>}</tbody>
          </table>
        </Tarjeta>
      )}

      {tab === "clientes" && (
        <Tarjeta titulo="Mis clientes" accion={<input className={inputBase + " w-56"} placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />}>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-stone-500"><th>Cliente</th><th>Teléfono</th><th className="text-right">Compras</th><th className="text-right">Comprado (mi parte)</th><th>Última compra</th><th className="text-right">Saldo apartados</th></tr></thead>
            <tbody>{vistaCli.map((c) => {
              const tel = c.telefono?.replace(/\D/g, "");
              return (
                <tr key={c.cliente_id} className="border-t border-crema">
                  <td className="py-1.5">{c.nombre}</td>
                  <td>{tel ? <a className="text-oro-oscuro underline" target="_blank" rel="noreferrer" href={`https://wa.me/52${tel.slice(-10)}`}>{tel}</a> : "—"}</td>
                  <td className="text-right">{c.compras}</td><td className="text-right">{$(c.total_comprado)}</td><td>{fecha(c.ultima_compra)}</td>
                  <td className={`text-right ${Number(c.saldo_apartados) > 0 ? "font-semibold text-[#7a2e22]" : "text-stone-400"}`}>{Number(c.saldo_apartados) > 0 ? $(c.saldo_apartados) : "—"}</td>
                </tr>
              );
            })}
            {vistaCli.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-stone-500">Aún no hay clientes con ventas tuyas en la app</td></tr>}</tbody>
          </table>
        </Tarjeta>
      )}
    </div>
  );
}
