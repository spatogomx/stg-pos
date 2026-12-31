"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { clienteTemporal } from "@/lib/clienteTemporal";
import { emailDe } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { $, fecha, hoyMX } from "@/lib/fmt";
import { Btn, Campo, Tarjeta, Aviso, inputCls, inputBase } from "@/components/ui";
import DetalleVenta from "@/components/DetalleVenta";
import HistorialCliente from "@/components/HistorialCliente";

const nuevoCliente = clienteTemporal;

type Com = { periodo: string; sucursal: string; venta_con_iva: number; porcentaje: number; base_comision: number; comision: number };
type Venta = { venta_id: number; codigo: string; fecha: string; sucursal: string; tipo: string; estatus: string; cliente: string | null; total: number; pagado: number; mi_porcentaje: number; mi_parte: number };
type Cli = { cliente_id: number; nombre: string; telefono: string | null; compras: number; total_comprado: number; primera_compra: string; ultima_compra: string; saldo_apartados: number };
type Yo = { nombre: string; nivel: string; esquema: string; fecha_ingreso: string | null; usuario: string };
type Prod = { nombre: string; piezas: number; importe: number };

const MIN_INACTIVO = 3;
const lunes = (d: string) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
const ESQ: Record<string, string> = { islas_diario: "Isla (diario)", tienda_semanal: "Tienda (semanal)", especial_semanal: "Especial", hibrido_medio_iva: "Isla · tienda ÷1.08" };

export default function MiMundo() {
  const [sb, setSb] = useState<SupabaseClient | null>(null);
  const [yo, setYo] = useState<Yo | null>(null);
  const [usuario, setUsuario] = useState("");
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const [temporal, setTemporal] = useState(false);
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
    const { data: u } = await c.from("usuarios").select("nombre,nivel,esquema,fecha_ingreso,usuario,cambiar_contrasena").eq("auth_id", data.user.id).maybeSingle();
    if (!u) { await c.auth.signOut(); return setError("Tu acceso no está ligado a un usuario de la app"); }
    setSb(c); setYo(u as Yo); setUsuario(""); setTemporal(!!(u as { cambiar_contrasena?: boolean }).cambiar_contrasena);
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

  if (temporal) return <PrimerCambio sb={sb} yo={yo} listo={() => setTemporal(false)} salir={salir} />;
  return <Panel sb={sb} yo={yo} salir={salir} />;
}

// Primera vez con la contraseña temporal: no se entra hasta poner una propia
function PrimerCambio({ sb, yo, listo, salir }: { sb: SupabaseClient; yo: Yo; listo: () => void; salir: () => void }) {
  const [nueva, setNueva] = useState("");
  const [otra, setOtra] = useState("");
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const sesion = useSesion();
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg("");
    if (nueva.length < 6) return setMsg("Tu nueva contraseña debe tener al menos 6 caracteres.");
    if (nueva === "2027") return setMsg("Elige una contraseña distinta a la temporal.");
    if (nueva !== otra) return setMsg("Las dos contraseñas no coinciden.");
    setOcupado(true);
    const { error } = await sb.auth.updateUser({ password: nueva });
    if (error) { setOcupado(false); return setMsg("No se pudo cambiar: " + error.message); }
    const { data: ok } = await sb.rpc("contrasena_ya_cambiada");
    setOcupado(false); setNueva(""); setOtra("");
    if (!ok) return setMsg("No se pudo confirmar el cambio. Intenta otra vez.");
    // Si es la misma persona con la sesión abierta en esta computadora, recargar para quitar el candado
    if (sesion.usuario?.usuario?.toLowerCase() === yo.usuario.toLowerCase()) { window.location.reload(); return; }
    listo();
  };
  return (
    <div className="mx-auto max-w-sm pt-6">
      <Tarjeta titulo={`Hola, ${yo.nombre.split(" ")[0]}`}>
        <p className="mb-4 text-sm text-stone-600">Entraste con la contraseña temporal. Antes de seguir, crea tu propia contraseña. Es personal: con ella cobras, abres el día, checas y ves tus comisiones, así que no se la compartas a nadie.</p>
        <form onSubmit={guardar} className="space-y-3" autoComplete="off">
          <Campo label="Tu nueva contraseña (mínimo 6)"><input className={inputCls} type="password" value={nueva} onChange={(e) => setNueva(e.target.value)} autoComplete="new-password" autoFocus /></Campo>
          <Campo label="Repítela"><input className={inputCls} type="password" value={otra} onChange={(e) => setOtra(e.target.value)} autoComplete="new-password" /></Campo>
          {msg && <Aviso tipo="error">{msg}</Aviso>}
          <Btn type="submit" className="w-full py-3" disabled={!nueva || !otra || ocupado}>{ocupado ? "Guardando…" : "Guardar mi contraseña"}</Btn>
          <button type="button" onClick={salir} className="w-full text-sm text-stone-500 underline">Salir</button>
        </form>
      </Tarjeta>
    </div>
  );
}

function Panel({ sb, yo, salir }: { sb: SupabaseClient; yo: Yo; salir: () => void }) {
  const hoy = hoyMX();
  const [desde, setDesde] = useState(lunes(hoy));
  const [hasta, setHasta] = useState(hoy);
  const [com, setCom] = useState<Com[]>([]);
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [clientes, setClientes] = useState<Cli[]>([]);
  const [prods, setProds] = useState<Prod[]>([]);
  const [meta, setMeta] = useState<{ meta: number | null; vendido: number } | null>(null);
  const [tab, setTab] = useState<"resumen" | "metricas" | "ventas" | "clientes" | "contrasena">("resumen");
  const [q, setQ] = useState("");
  const [abierta, setAbierta] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      const [a, b, c] = await Promise.all([
        sb.rpc("mis_comisiones", { p_desde: desde, p_hasta: hasta }),
        sb.rpc("mis_ventas", { p_desde: desde, p_hasta: hasta }),
        sb.rpc("mis_productos", { p_desde: desde, p_hasta: hasta }),
      ]);
      setCom((a.data as Com[]) || []); setVentas((b.data as Venta[]) || []); setProds((c.data as Prod[]) || []);
    })();
  }, [sb, desde, hasta]);
  useEffect(() => {
    (async () => {
      const [{ data }, m] = await Promise.all([sb.rpc("mis_clientes"), sb.rpc("mi_meta", { p_semana: hoy })]);
      setClientes((data as Cli[]) || []);
      const r = (m.data as { meta: number | null; vendido: number }[] | null)?.[0];
      setMeta(r ? { meta: r.meta === null ? null : Number(r.meta), vendido: Number(r.vendido) } : null);
    })();
  }, [sb, hoy]);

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
  const [orden, setOrden] = useState<"ultima" | "antiguos" | "nuevos" | "mayor" | "nombre">("ultima");
  const [abiertoCli, setAbiertoCli] = useState<number | null>(null);
  const qn = q.trim().toLowerCase(), qd = q.replace(/\D/g, "");
  const vistaCli = clientes
    .filter((c) => !qn || c.nombre.toLowerCase().includes(qn) || (qd.length >= 3 && (c.telefono || "").replace(/\D/g, "").includes(qd)))
    .sort((a, b) => orden === "nombre" ? a.nombre.localeCompare(b.nombre)
      : orden === "mayor" ? Number(b.total_comprado) - Number(a.total_comprado)
      : orden === "antiguos" ? +new Date(a.primera_compra) - +new Date(b.primera_compra)
      : orden === "nuevos" ? +new Date(b.primera_compra) - +new Date(a.primera_compra)
      : +new Date(b.ultima_compra) - +new Date(a.ultima_compra));

  // Métricas del periodo
  const validas = ventas.filter((v) => v.estatus !== "cancelada" && v.estatus !== "devuelta");
  const miParte = validas.reduce((s, v) => s + Number(v.mi_parte), 0);
  const ticketProm = validas.length ? miParte / validas.length : 0;
  const compartidas = validas.filter((v) => Number(v.mi_porcentaje) < 100).length;
  const apartados = validas.filter((v) => v.tipo === "apartado");
  const porDia = new Map<string, number>();
  com.forEach((c) => { const d = String(c.periodo).slice(0, 10); porDia.set(d, (porDia.get(d) || 0) + Number(c.venta_con_iva)); });
  const mejorDia = [...porDia.entries()].sort((a, b) => b[1] - a[1])[0];
  const porSuc = new Map<string, number>();
  validas.forEach((v) => porSuc.set(v.sucursal, (porSuc.get(v.sucursal) || 0) + Number(v.mi_parte)));
  const maxProd = Math.max(1, ...prods.map((p) => Number(p.importe)));

  // Meta de la semana
  const diaSemana = ((new Date(hoy + "T12:00:00Z").getUTCDay() + 6) % 7) + 1; // 1 = lunes … 7 = domingo
  const falta = meta?.meta ? Math.max(0, meta.meta - meta.vendido) : 0;
  const avance = meta?.meta ? Math.min(100, (meta.vendido / meta.meta) * 100) : 0;
  const diasRestantes = 8 - diaSemana;

  const dia = (d: string) => new Date(String(d).slice(0, 10) + "T12:00:00Z").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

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
          <Btn tipo="secundario" onClick={() => { setDesde(hoy.slice(0, 8) + "01"); setHasta(hoy); }}>Este mes</Btn>
          <Btn tipo="secundario" onClick={() => { setDesde(hoy.slice(0, 5) + "01-01"); setHasta(hoy); }}>Este año</Btn>
          <Btn onClick={salir}>Cerrar Mi STG</Btn>
        </div>
      </div>

      {/* Meta de la semana */}
      <div className="rounded-2xl border border-oro bg-carbon px-5 py-4 text-oro-claro">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-xs uppercase tracking-wider text-stone-400">Mi meta de esta semana</div>
          <div className="text-xs text-stone-400">{diasRestantes === 1 ? "Hoy es el último día" : `Quedan ${diasRestantes} días, contando hoy`}</div>
        </div>
        {meta?.meta ? (
          <>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <div><span className="font-serif text-4xl font-semibold">{$(meta.vendido)}</span><span className="text-stone-400"> de {$(meta.meta)}</span></div>
              <div className="text-lg">{falta > 0 ? <>Me faltan <b className="font-serif text-2xl">{$(falta)}</b></> : <b>¡Meta lograda! 🎉</b>}</div>
              {falta > 0 && <div className="text-sm text-stone-300">≈ {$(falta / diasRestantes)} por día</div>}
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-oro" style={{ width: `${avance}%` }} /></div>
          </>
        ) : (
          <div className="mt-1 text-stone-300">Llevas <b className="font-serif text-3xl text-oro-claro">{$(meta?.vendido || 0)}</b> esta semana. Tu meta aún no está cargada.</div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["Venta cobrada", $(ventaTotal)], ["Comisión estimada", $(comTotal)], ["Apoyo", $(apoyo)], ["Total estimado", $(comTotal + apoyo)]].map(([t, v]) => (
          <div key={t} className="rounded-2xl border border-linea bg-white px-4 py-3">
            <div className="font-serif text-3xl font-semibold">{v}</div>
            <div className="text-xs uppercase tracking-wider text-stone-500">{t}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {(["resumen", "metricas", "ventas", "clientes", "contrasena"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-full px-4 py-1.5 text-sm ${tab === t ? "bg-carbon text-oro-claro" : "border border-linea bg-white"}`}>
            {{ resumen: "Comisión por día", metricas: "Mis números", ventas: `Mis ventas (${ventas.length})`, clientes: `Mis clientes (${clientes.length})`, contrasena: "Cambiar contraseña" }[t]}</button>
        ))}
      </div>

      {tab === "resumen" && (
        <Tarjeta titulo="Cómo se calcula tu comisión">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-stone-500"><th>Día / semana</th><th>Sucursal</th><th className="text-right">Venta cobrada</th><th className="text-right">Base</th><th className="text-right">%</th><th className="text-right">Comisión</th></tr></thead>
            <tbody>{com.map((c) => (
              <tr key={c.periodo + c.sucursal} className="border-t border-crema">
                <td className="py-1.5">{dia(c.periodo)}</td>
                <td>{c.sucursal}</td><td className="text-right">{$(c.venta_con_iva)}</td><td className="text-right">{$(c.base_comision)}</td>
                <td className="text-right">{c.porcentaje}%</td><td className="text-right font-semibold">{$(c.comision)}</td>
              </tr>
            ))}
            {com.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-stone-500">Sin ventas cobradas en estas fechas</td></tr>}</tbody>
          </table>
          <p className="mt-3 text-xs text-stone-500">Si tus ventas se ingresaron correctamente, las comisiones mencionadas estarán expresadas con la estimación correspondiente. La comisión final se confirma con Administración.</p>
        </Tarjeta>
      )}

      {tab === "metricas" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Tarjeta titulo="Mis números del periodo">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
              {[
                ["Tickets", String(validas.length)],
                ["Ticket promedio (mi parte)", $(ticketProm)],
                ["Apartados abiertos", String(apartados.length)],
                ["Ventas compartidas", `${compartidas} de ${validas.length}`],
                ["Mejor día", mejorDia ? `${dia(mejorDia[0])} · ${$(mejorDia[1])}` : "—"],
                ["Clientes con compra", String(new Set(validas.map((v) => v.cliente).filter(Boolean)).size)],
              ].map(([t, v]) => (
                <div key={t}><dt className="text-xs uppercase tracking-wider text-stone-500">{t}</dt><dd className="mt-0.5 font-serif text-2xl font-semibold">{v}</dd></div>
              ))}
            </dl>
            {porSuc.size > 1 && (
              <div className="mt-5 border-t border-crema pt-3 text-sm">
                <div className="mb-1 text-xs uppercase tracking-wider text-stone-500">Por sucursal</div>
                {[...porSuc.entries()].sort((a, b) => b[1] - a[1]).map(([s, v]) => <div key={s} className="flex justify-between py-0.5"><span>{s}</span><b>{$(v)}</b></div>)}
              </div>
            )}
          </Tarjeta>
          <Tarjeta titulo="Mis productos más vendidos">
            {prods.length === 0 && <p className="py-4 text-center text-sm text-stone-500">Sin productos vendidos en estas fechas</p>}
            <ul className="space-y-3 text-sm">{prods.map((p) => (
              <li key={p.nombre}>
                <div className="flex justify-between gap-3"><span>{p.nombre}</span><span className="whitespace-nowrap text-stone-500">{Number(p.piezas)} pz · <b className="text-carbon">{$(p.importe)}</b></span></div>
                <div className="mt-1 h-1.5 rounded-full bg-crema"><div className="h-full rounded-full bg-oro" style={{ width: `${(Number(p.importe) / maxProd) * 100}%` }} /></div>
              </li>
            ))}</ul>
          </Tarjeta>
        </div>
      )}

      {tab === "ventas" && (
        <Tarjeta titulo="Mis ventas">
          <p className="mb-2 text-xs text-stone-500">Toca una venta para ver su ticket.</p>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-stone-500"><th>Fecha</th><th>Código</th><th>Cliente</th><th>Sucursal</th><th className="text-right">Total</th><th className="text-right">Mi parte</th><th className="text-right">Pendiente</th></tr></thead>
            <tbody>{ventas.map((v) => [
              <tr key={v.venta_id} onClick={() => setAbierta(abierta === v.venta_id ? null : v.venta_id)} className={`cursor-pointer border-t border-crema hover:bg-crema/50 ${abierta === v.venta_id ? "bg-crema/60" : ""}`}>
                <td className="py-2">{fecha(v.fecha)}</td><td className="font-mono text-xs text-oro-oscuro underline">{v.codigo}</td><td>{v.cliente || "—"}</td><td>{v.sucursal}</td>
                <td className="text-right">{$(v.total)}</td><td className="text-right">{$(v.mi_parte)} <span className="text-xs text-stone-400">({v.mi_porcentaje}%)</span></td>
                <td className={`text-right ${v.total - v.pagado > 0 ? "text-[#7a2e22]" : "text-stone-400"}`}>{v.total - v.pagado > 0 ? $(v.total - v.pagado) : "—"}</td>
              </tr>,
              abierta === v.venta_id && (
                <tr key={`d${v.venta_id}`} className="bg-crema/30"><td colSpan={7} className="px-4 py-3">
                  <div className="max-w-md rounded-xl border border-linea bg-white p-4">
                    <DetalleVenta cliente={sb} venta={{ id: v.venta_id, codigo: v.codigo, fecha: v.fecha, tipo: v.tipo, estatus: v.estatus, total: Number(v.total), pagado: Number(v.pagado), cliente_nombre: v.cliente, comentarios: null, ubicaciones: { nombre: v.sucursal } }} />
                  </div>
                </td></tr>
              ),
            ])}
            {ventas.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-stone-500">Sin ventas en estas fechas</td></tr>}</tbody>
          </table>
        </Tarjeta>
      )}

      {tab === "clientes" && (
        <Tarjeta titulo="Mis clientes">
          <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto]">
            <input className={inputCls} placeholder="Busca a tu cliente por nombre o teléfono" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className={inputBase} value={orden} onChange={(e) => setOrden(e.target.value as typeof orden)}>
              <option value="ultima">Compra más reciente</option>
              <option value="antiguos">Clientes más antiguos primero</option>
              <option value="nuevos">Clientes más nuevos primero</option>
              <option value="mayor">Mayor compra</option>
              <option value="nombre">Nombre (A–Z)</option>
            </select>
          </div>
          <p className="mb-2 text-xs text-stone-500">{vistaCli.length} de {clientes.length} clientes · toca uno para ver su historial de compras</p>
          <div className="hidden grid-cols-[1.5fr_1fr_1fr_0.5fr_1fr_1fr_1fr] gap-4 px-3 pb-2 text-xs uppercase tracking-wider text-stone-500 md:grid">
            <span>Cliente</span><span>Teléfono</span><span className="text-right">Cliente desde</span><span className="text-right">Compras</span><span className="text-right">Mi parte</span><span className="text-right">Última compra</span><span className="text-right">Saldo apartados</span>
          </div>
          <ul className="divide-y divide-crema">{vistaCli.map((c) => {
            const tel = c.telefono?.replace(/\D/g, "");
            const saldo = Number(c.saldo_apartados);
            const f = (d: string) => new Date(d).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
            return (
              <li key={c.cliente_id}>
                <div onClick={() => setAbiertoCli(abiertoCli === c.cliente_id ? null : c.cliente_id)}
                  className={`grid cursor-pointer grid-cols-2 gap-x-4 gap-y-1 px-3 py-3 text-sm hover:bg-crema/50 md:grid-cols-[1.5fr_1fr_1fr_0.5fr_1fr_1fr_1fr] md:items-center ${abiertoCli === c.cliente_id ? "bg-crema/60" : ""}`}>
                  <span className="col-span-2 font-medium md:col-span-1">{c.nombre}</span>
                  <span>{tel ? <a onClick={(e) => e.stopPropagation()} className="text-oro-oscuro underline" target="_blank" rel="noreferrer" href={`https://wa.me/52${tel.slice(-10)}`}>{tel.slice(-10)}</a> : <span className="text-stone-400">—</span>}</span>
                  <span className="md:text-right"><span className="text-stone-400 md:hidden">Desde: </span>{f(c.primera_compra)}</span>
                  <span className="md:text-right"><span className="text-stone-400 md:hidden">Compras: </span>{c.compras}</span>
                  <span className="md:text-right"><span className="text-stone-400 md:hidden">Mi parte: </span>{$(c.total_comprado)}</span>
                  <span className="md:text-right"><span className="text-stone-400 md:hidden">Última: </span>{f(c.ultima_compra)}</span>
                  <span className={`md:text-right ${saldo > 0 ? "font-semibold text-[#7a2e22]" : "text-stone-400"}`}><span className="font-normal text-stone-400 md:hidden">Saldo: </span>{saldo > 0 ? $(saldo) : "—"}</span>
                </div>
                {abiertoCli === c.cliente_id && <HistorialCliente sb={sb} clienteId={c.cliente_id} />}
              </li>
            );
          })}</ul>
          {vistaCli.length === 0 && <p className="py-6 text-center text-sm text-stone-500">{clientes.length ? "Ningún cliente coincide con la búsqueda" : "Aún no hay clientes con ventas tuyas en la app"}</p>}
        </Tarjeta>
      )}

      {tab === "contrasena" && <CambiarContrasena sb={sb} usuario={yo.usuario} />}
    </div>
  );
}

function CambiarContrasena({ sb, usuario }: { sb: SupabaseClient; usuario: string }) {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [otra, setOtra] = useState("");
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (nueva.length < 6) return setMsg({ t: "error", m: "La nueva contraseña debe tener al menos 6 caracteres" });
    if (nueva !== otra) return setMsg({ t: "error", m: "Las dos contraseñas nuevas no coinciden" });
    // Confirmar la contraseña actual con un cliente aparte, sin tocar la sesión
    const check = nuevoCliente();
    const { error: e1 } = await check.auth.signInWithPassword({ email: emailDe(usuario), password: actual });
    check.auth.signOut().catch(() => {});
    if (e1) return setMsg({ t: "error", m: "Tu contraseña actual no es correcta" });
    const { error } = await sb.auth.updateUser({ password: nueva });
    setActual(""); setNueva(""); setOtra("");
    setMsg(error ? { t: "error", m: "No se pudo cambiar: " + error.message } : { t: "ok", m: "Listo. Desde ahora entras con tu nueva contraseña." });
  };
  return (
    <div className="max-w-sm">
      <Tarjeta titulo="Cambiar mi contraseña">
        <form onSubmit={guardar} className="space-y-3" autoComplete="off">
          <Campo label="Contraseña actual"><input className={inputCls} type="password" value={actual} onChange={(e) => setActual(e.target.value)} autoComplete="current-password" /></Campo>
          <Campo label="Nueva contraseña (mínimo 6)"><input className={inputCls} type="password" value={nueva} onChange={(e) => setNueva(e.target.value)} autoComplete="new-password" /></Campo>
          <Campo label="Repite la nueva"><input className={inputCls} type="password" value={otra} onChange={(e) => setOtra(e.target.value)} autoComplete="new-password" /></Campo>
          {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
          <Btn type="submit" className="w-full" disabled={!actual || !nueva || !otra}>Cambiar contraseña</Btn>
        </form>
      </Tarjeta>
    </div>
  );
}

