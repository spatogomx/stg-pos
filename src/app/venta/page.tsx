"use client";
import { autoImprimir, imprimirRecibo } from "@/lib/impresora";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EnviarReciboDeVenta } from "@/components/EnviarRecibo";
import Link from "next/link";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $, METODOS, errorTexto, terminalGuardada, hoyMX, masDias, diaLargo, nuevaClave, soloMonto } from "@/lib/fmt";
import FacialCortesia, { type Cortesia } from "./FacialCortesia";
import TarjetaCobro from "@/components/TarjetaCobro";
import { Btn, Tarjeta, Aviso, inputCls } from "@/components/ui";
import BuscarCliente, { Cliente } from "@/components/BuscarCliente";
import { avisar } from "@/lib/avisar";
import AsignarAsesores from "@/components/AsignarAsesores";
import AbrirTester from "@/components/AbrirTester";
import { useAutorizacion, EstadoAutorizacion } from "@/components/PedirAutorizacion";
import { mensajeIndicaciones } from "@/lib/indicaciones";
import FichaProducto from "./FichaProducto";
import Sugerencias from "./Sugerencias";
import { conTiempo, esFallaDeRed, guardarCopia, guardarPendiente, leerCopia, type Pendiente } from "@/lib/sinInternet";
import { useTiposCambio, aPesos, cubrir, fmtDivisa, fmtTc, type TipoCambio } from "@/lib/divisas";

type Producto = { id: number; sku: string; nombre: string; proveedor: string | null; precio_minimo: number; precio_lista: number; existencia: number; imagen_url: string | null; es_paquete: boolean; lleva_tester?: boolean; es_servicio?: boolean };
type Linea = { p: Producto; cantidad: number; precio: string };
type Asesor = { id: string; nombre: string };
type Pago = { metodo: string; monto: string; ultimos4: string; terminal: string; msi: number; moneda?: string; recibido?: string };

export default function Venta() {
  const { usuario, ubicacion, turno, funciones } = useSesion();
  const [sinRed, setSinRed] = useState<Pendiente | null>(null);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [asesores, setAsesores] = useState<Asesor[]>([]);
  const [q, setQ] = useState("");
  const [marca, setMarca] = useState("");
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [ficha, setFicha] = useState<Producto | null>(null);
  const cerrarFicha = useCallback(() => setFicha(null), []);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [reparto, setReparto] = useState<{ id: string; pct: string }[]>([]);
  const [tipo, setTipo] = useState<"venta" | "apartado">("venta");
  const [limite, setLimite] = useState(() => masDias(30));
  const [pagos, setPagos] = useState<Pago[]>([{ metodo: "tarjeta_credito", monto: "", ultimos4: "", terminal: terminalGuardada(), msi: 0 }]);
  const [comentarios, setComentarios] = useState("");
  const [cortesia, setCortesia] = useState<Cortesia | null>(null);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [hecho, setHecho] = useState<{ id: number; codigo: string; total: number; pagado: number; tipo: string; conAsesor: boolean; limite?: string | null; aviso?: string } | null>(null);
  const [waUrl, setWaUrl] = useState<string | null>(null);
  const [anticipoPct, setAnticipoPct] = useState(1);
  const [verTester, setVerTester] = useState(false);
  // Desde Inicio: "Abrir tester" llega directo a esta pestaña
  useEffect(() => { if (new URLSearchParams(window.location.search).get("tester")) setVerTester(true); }, []);
  // Ventas en espera: el asesor guarda el carrito para atender a otra clienta y lo recupera después (como "pausar venta" de MasterPOS)
  type Espera = { t: number; cliente: Cliente | null; comentarios: string; cortesia?: Cortesia | null; lineas: { id: number; cantidad: number; precio: string }[] };
  const claveEspera = ubicacion ? `stg_espera_${ubicacion.id}` : "";
  const [espera, setEspera] = useState<Espera[]>([]);
  useEffect(() => { if (!claveEspera) return; try { setEspera(JSON.parse(localStorage.getItem(claveEspera) || "[]")); } catch { setEspera([]); } }, [claveEspera]);
  const guardarEspera = (l: Espera[]) => { setEspera(l); try { localStorage.setItem(claveEspera, JSON.stringify(l)); } catch {} };
  const tcs = useTiposCambio();
  const tcDe = (p: Pago): TipoCambio | undefined => (p.moneda && p.moneda !== "MXN" ? tcs.find((t) => t.moneda === p.moneda) : undefined);
  // Monto en pesos de cada pago (los de otra moneda se convierten al tipo de cambio de la casa)
  const pesosDe = (p: Pago) => { const t = tcDe(p); return t ? aPesos(Number(p.monto) || 0, t.casa) : Number(p.monto) || 0; };
  const [recarga, setRecarga] = useState(0);
  // Clave única del cobro: si se va el internet y vuelven a tocar "Cobrar", el servidor no duplica la venta
  const claveCobro = useRef("");
  useEffect(() => { claveCobro.current = ""; }, [lineas, pagos, tipo, cliente, reparto, cortesia]);

  useEffect(() => {
    if (!ubicacion) return;
    (async () => {
      // Sin internet: la caja abre con la última copia de productos y asesores de esta sucursal
      const copia = "caja_" + ubicacion.id;
      const usarCopia = () => { const c = leerCopia<{ productos: Producto[]; asesores: Asesor[]; anticipo: number }>(copia); if (c) { setProductos(c.productos); setAsesores(c.asesores); setAnticipoPct(c.anticipo); } };
      if (!navigator.onLine) return usarCopia();
      const { data: ps } = await conTiempo(supabase.from("productos").select("id,sku,nombre,proveedor,precio_minimo,precio_lista,imagen_url,es_paquete,lleva_tester,es_servicio").eq("activo", true).order("nombre"), 12_000);
      if (!ps) return usarCopia();
      const { data: inv } = await supabase.from("inventario").select("producto_id,cantidad").eq("ubicacion_id", ubicacion.id);
      // Solo la mercancía asignada a esta sucursal; los paquetes aparecen si la sucursal tiene todos sus productos
      const ex = new Map((inv || []).map((i) => [i.producto_id, i.cantidad]));
      // Productos que administración quitó de esta sucursal: no se venden aquí
      const { data: excl } = await supabase.from("producto_excluido").select("producto_id").eq("ubicacion_id", ubicacion.id);
      (excl || []).forEach((x) => ex.delete(x.producto_id));
      const { data: comps } = await supabase.from("paquete_componentes").select("paquete_id,producto_id,cantidad");
      const porPaquete = new Map<number, { producto_id: number; cantidad: number }[]>();
      (comps || []).forEach((c) => porPaquete.set(c.paquete_id, [...(porPaquete.get(c.paquete_id) || []), c]));
      const existencia = (p: { id: number; es_paquete: boolean }) => {
        if (!p.es_paquete) return ex.get(p.id) ?? 0;
        const cs = porPaquete.get(p.id) || [];
        return cs.length ? Math.min(...cs.map((c) => Math.floor((ex.get(c.producto_id) ?? 0) / c.cantidad))) : 0;
      };
      const visible = (p: { id: number; es_paquete: boolean }) => p.es_paquete
        ? (porPaquete.get(p.id) || []).length > 0 && (porPaquete.get(p.id) || []).every((c) => ex.has(c.producto_id))
        : ex.has(p.id);
      const lista = (ps || []).filter(visible).map((p) => ({ ...p, precio_minimo: Number(p.precio_minimo), precio_lista: Number(p.precio_lista), existencia: existencia(p) }));
      setProductos(lista);
      const { data: us } = await supabase.from("usuarios").select("id,nombre,rol").eq("activo", true).in("rol", ["asesor", "gerente"]).order("nombre");
      setAsesores((us as Asesor[]) || []);
      const { data: cfg } = await supabase.from("config").select("valor").eq("clave", "anticipo_minimo_pct").single();
      if (cfg) setAnticipoPct(Number(cfg.valor));
      if (lista.length && us?.length) guardarCopia(copia, { productos: lista, asesores: us, anticipo: Number(cfg?.valor ?? 1) });
    })();
  }, [ubicacion, recarga]);

  // Si quien tiene la sesión es asesor, se propone como asesor de la venta; se puede quitar y asignar después en Recibos
  const repartoInicial = () => (usuario?.rol === "asesor" ? [{ id: usuario.id, pct: "100" }] : []);
  useEffect(() => { if (usuario?.rol === "asesor") setReparto((r) => (r.length ? r : [{ id: usuario.id, pct: "100" }])); }, [usuario]);

  const filtrados = useMemo(() => {
    const s = q.trim().toLowerCase();
    const porMarca = marca ? productos.filter((p) => (p.proveedor || "Otros") === marca) : productos;
    const base = s ? porMarca.filter((p) => p.nombre.toLowerCase().includes(s) || p.sku.includes(s)) : porMarca;
    return [...base].sort((a, b) => Number(b.existencia > 0 || !!b.es_servicio) - Number(a.existencia > 0 || !!a.es_servicio) || a.nombre.localeCompare(b.nombre));
  }, [q, productos, marca]);
  const marcas = useMemo(() => [...new Set(productos.map((p) => p.proveedor || "Otros"))].sort(), [productos]);

  const total = lineas.reduce((s, l) => s + (Number(l.precio) || 0) * l.cantidad, 0);
  const cobrado = Math.round(pagos.reduce((s, p) => s + pesosDe(p), 0) * 100) / 100;
  const sumaPct = reparto.reduce((s, r) => s + (Number(r.pct) || 0), 0);
  const anticipoMin = Math.round(total * anticipoPct) / 100;
  // Mínimo GLOBAL: cada artículo puede ir a cualquier precio (hasta regalo en $0); el total no puede quedar debajo
  const minimoGlobal = lineas.reduce((s, l) => s + l.p.precio_minimo * l.cantidad, 0);
  const extra = Math.round((total - minimoGlobal) * 100) / 100;
  const { aut, pedir: pedirAut, limpiar: limpiarAut } = useAutorizacion();
  const [autTotal, setAutTotal] = useState<number | null>(null);
  const autValida = aut?.estatus === "aprobada" && autTotal !== null && total >= autTotal - 0.01;
  const pedirAutorizacion = async () => {
    setError("");
    if (comentarios.trim().length < 3) return setError("Escribe en comentarios el motivo del precio: es lo que ve el gerente para autorizar");
    try {
      setAutTotal(total);
      await pedirAut("bajo_minimo", ubicacion!.id, { total, minimo: minimoGlobal, diferencia: -extra, comentarios: comentarios.trim(),
        productos: lineas.map((l) => `${l.cantidad} × ${l.p.nombre} a ${l.precio}`) });
    } catch (e) { setError(errorTexto(e as never)); }
  };

  if (!ubicacion) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;
  if (!turno && !usuario?.vende_sin_turno) return <Aviso tipo="info">El día no está abierto. <Link className="underline" href="/turno">Abrir el día</Link></Aviso>;

  const nuevaVenta = () => {
    setHecho(null); setWaUrl(null); setLineas([]); setCliente(null); setTipo("venta"); setLimite(masDias(30)); setComentarios(""); setCortesia(null);
    setPagos([{ metodo: "tarjeta_credito", monto: "", ultimos4: "", terminal: terminalGuardada(), msi: 0 }]); setReparto(repartoInicial());
  };

  if (sinRed) return (
    <div className="mx-auto max-w-md"><Tarjeta titulo="Venta guardada sin internet">
      <div className="space-y-1 text-lg">
        <div>Código provisional: <b className="font-mono">{sinRed.provisional}</b></div>
        <div>Total: <b>{$(sinRed.total)}</b></div>
      </div>
      <p className="mt-3 text-sm text-stone-600">Quedó guardada en esta computadora y se sube sola cuando regrese el internet. <b>No la vuelvas a cobrar.</b> No borres el historial del navegador ni cierres el día hasta que se suba.</p>
      <p className="mt-2 text-sm text-stone-600">Anota el teléfono de la clienta: el recibo con su código definitivo se manda después desde Recibos.</p>
      <Btn className="mt-4" onClick={() => { setSinRed(null); nuevaVenta(); }}>Nueva venta</Btn>
    </Tarjeta></div>
  );

  if (hecho) return (
    <div className="mx-auto max-w-md space-y-4">
      <Tarjeta titulo={hecho.tipo === "apartado" ? "Apartado registrado" : "Venta registrada"}>
        <div className="space-y-1 text-lg">
          <div>Código: <b className="font-mono">{hecho.codigo}</b></div>
          <div>Total: <b>{$(hecho.total)}</b></div>
          <div>Pagado: <b>{$(hecho.pagado)}</b></div>
          {hecho.tipo === "apartado" && <div>Pendiente: <b className="text-red-700">{$(hecho.total - hecho.pagado)}</b></div>}
          {hecho.tipo === "apartado" && hecho.limite && <div>Liquidar a más tardar: <b>{diaLargo(hecho.limite)}</b></div>}
        </div>
        {hecho.aviso && <div className="mt-3"><Aviso tipo="error">{hecho.aviso}</Aviso></div>}
        {cortesia && <p className="mt-3 rounded-lg bg-crema px-3 py-2 text-sm">{cortesia.cantidad === 1 ? "1 facial" : `${cortesia.cantidad} faciales`} de cortesía{cortesia.fecha ? ` · tentativa ${diaLargo(cortesia.fecha)}` : ""}. <Link className="underline" href="/agenda">Apartar la hora en la Agenda</Link></p>}
        <p className="mt-3 text-sm text-stone-500">Dale el código al cliente: con él (o con su teléfono) se busca para abonar.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {waUrl && <a href={waUrl} target="_blank" rel="noreferrer" className="rounded-xl bg-[#1f7a4d] px-4 py-2.5 font-medium text-white">Enviar indicaciones por WhatsApp</a>}
          <Btn onClick={() => imprimirRecibo(hecho.id)} tipo="secundario">Imprimir recibo</Btn>
          <Btn onClick={nuevaVenta}>Nueva venta</Btn>
        </div>
        {cliente && !cliente.telefono && <p className="mt-2 text-xs text-stone-500">El cliente no tiene teléfono para mandarle las indicaciones.</p>}
        <div className="mt-4"><EnviarReciboDeVenta ventaId={hecho.id} /></div>
      </Tarjeta>
      {!hecho.conAsesor && (
        <Tarjeta titulo="Asesor(es) de esta venta">
          <AsignarAsesores ventaId={hecho.id} compacto onListo={() => setHecho({ ...hecho, conAsesor: true })} />
        </Tarjeta>
      )}
    </div>
  );

  const agregar = (p: Producto, n = 1) => {
    setLineas((ls) => {
      const i = ls.findIndex((l) => l.p.id === p.id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + n } : l));
      return [...ls, { p, cantidad: n, precio: String(p.precio_lista) }];
    });
    setQ("");
  };


  const repartirIgual = (ids: string[]) => {
    if (ids.length === 0) return setReparto([]);
    const base = Math.floor(10000 / ids.length) / 100;
    const resto = Math.round((100 - base * ids.length) * 100) / 100;
    setReparto(ids.map((id, i) => ({ id, pct: String(i === 0 ? base + resto : base) })));
  };

  const cobrar = async () => {
    setError("");
    if (lineas.some((l) => !(Number(l.precio) >= 0) || l.precio.trim() === "")) return setError("Revisa los precios: cada artículo necesita precio (0 si es regalo)");
    if (extra < 0 && !autValida) return setError("Este precio necesita autorización del gerente.");
    if (reparto.length === 0) return setError("Elige al asesor de la venta");
    if (Math.round(sumaPct * 100) !== 10000) return setError("El reparto entre asesores debe sumar 100%");
    if (cortesia && !cliente) return setError("Elige al cliente para darle su facial de cortesía");
    if (cortesia?.fecha && cortesia.fecha < hoyMX()) return setError("La fecha tentativa del facial ya pasó");
    if (tipo === "apartado" && !cliente) return setError("Los apartados necesitan cliente (para poder localizarlo después)");
    if (tipo === "apartado" && (!limite || limite < hoyMX())) return setError("Pon la fecha límite para liquidar el apartado");
    if (pagos.some((p) => p.metodo.startsWith("tarjeta") && Number(p.monto) > 0 && p.ultimos4.length !== 4)) return setError("Captura los últimos 4 dígitos de la tarjeta");
    if (pagos.some((p) => p.metodo.startsWith("tarjeta") && Number(p.monto) > 0 && !p.terminal)) return setError("Elige con qué terminal se cobró la tarjeta");
    setEnviando(true);
    if (!claveCobro.current) claveCobro.current = nuevaClave();
    const cuerpo = {
      ubicacion_id: ubicacion.id, tipo, comentarios: comentarios.trim(),
      cliente_id: cliente?.id ?? null, cliente_nombre: cliente?.nombre ?? null,
      facial_cortesia: cortesia, items: lineas.map((l) => ({ producto_id: l.p.id, cantidad: l.cantidad, precio_unitario: Number(l.precio) })),
      asesores: reparto.map((r) => ({ usuario_id: r.id, porcentaje: Number(r.pct) })),
      pagos: pagos.filter((p) => Number(p.monto) > 0).map((p) => { const t = tcDe(p); return { metodo: p.metodo, monto: pesosDe(p), ultimos4: p.ultimos4,
        terminal: p.metodo.startsWith("tarjeta") ? p.terminal : null, msi: p.metodo === "tarjeta_credito" ? p.msi : 0,
        ...(t ? { moneda: t.moneda, monto_moneda: Number(p.monto), tipo_cambio: t.casa } : {}) }; }),
      autorizacion_id: extra < 0 && autValida ? aut!.id : null,
    };
    // Sin internet solo se guardan ventas completas y sin autorización: lo demás necesita consultar la base
    const puedeGuardar = !!funciones.sin_internet && tipo === "venta" && !cuerpo.autorizacion_id && extra >= 0 && Math.abs(total - cobrado) < 0.01;
    const guardarAqui = () => {
      try {
        const v = guardarPendiente({ clave: claveCobro.current, hora: new Date().toISOString(), ubicacion_id: ubicacion.id, total, vendio: usuario?.nombre || "", cuerpo,
          resumen: lineas.map((l) => `${l.cantidad} × ${l.p.nombre}`).join(", ") + (cliente ? ` · ${cliente.nombre}` : "") });
        claveCobro.current = ""; setEnviando(false); setSinRed(v);
      } catch { setEnviando(false); setError("Esta computadora no pudo guardar la venta. Anótala en papel y regístrala cuando regrese el internet."); }
    };
    if (puedeGuardar && !navigator.onLine) return guardarAqui();
    const pedido = supabase.rpc("registrar_venta_unica", { p: { ...cuerpo, clave: claveCobro.current } });
    let { data, error } = await (puedeGuardar ? conTiempo(pedido, 20_000) : pedido);
    // Misma clave: si la venta sí alcanzó a entrar, al subirla no se duplica
    if (error && puedeGuardar && esFallaDeRed(error)) return guardarAqui();
    // Mientras no se corra la migración 68, se usa la función de siempre
    if (error && (error.code === "PGRST202" || /registrar_venta_unica/.test(error.message || ""))) ({ data, error } = await supabase.rpc("registrar_venta", { p: cuerpo }));
    setEnviando(false);
    if (error) return setError(/fetch|network|Failed/i.test(error.message || "") ? "Se cortó el internet. Vuelve a tocar «Cobrar»: el sistema no la duplica." : errorTexto(error));
    claveCobro.current = "";
    const d = data as { id: number; codigo: string; total: number; pagado: number };
    avisar("venta", d.id);
    let aviso = "";
    if (tipo === "apartado") { const r = await supabase.rpc("fijar_fecha_limite", { p_venta: d.id, p_fecha: limite }); if (r.error) aviso = ("El apartado quedó registrado, pero no se guardó la fecha límite: " + errorTexto(r.error)); }
    setHecho({ ...d, tipo, conAsesor: reparto.length > 0, limite: tipo === "apartado" ? limite : null, aviso }); limpiarAut(); setAutTotal(null);
    if (autoImprimir()) imprimirRecibo(d.id);
    if (cliente?.telefono) mensajeIndicaciones(cliente.nombre, lineas.map((l) => l.p.id)).then(async (m) => {
      if (!m) return;
      const { data: c } = await supabase.rpc("contacto_de_venta", { p_venta: d.id });
      const tel = String((c as { telefono: string | null } | null)?.telefono || "").replace(/\D/g, "").slice(-10);
      if (tel.length === 10) setWaUrl(`https://wa.me/52${tel}?text=${encodeURIComponent(m)}`);
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        {!turno && <Aviso tipo="info">Vendes en <b>{ubicacion?.nombre}</b> sin día abierto: la venta descuenta inventario y cuenta para comisiones, pero no entra a ningún corte de caja. El efectivo lo guardas tú.</Aviso>}
        {espera.length > 0 && !verTester && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-crema px-3 py-2 text-sm">
            <span className="text-stone-600">En espera:</span>
            {espera.map((e) => (
              <span key={e.t} className="flex items-center gap-1 rounded-full bg-white px-3 py-1 ring-1 ring-linea">
                <button className="font-medium" onClick={() => {
                  if (lineas.length && !confirm("Tienes productos en el carrito. ¿Cambiarlos por la venta en espera? (los de ahora se pierden)")) return;
                  const ls = e.lineas.map((x) => { const pr = productos.find((pp) => pp.id === x.id); return pr ? { p: pr, cantidad: x.cantidad, precio: x.precio } : null; }).filter(Boolean) as Linea[];
                  setLineas(ls); setCliente(e.cliente); setComentarios(e.comentarios); setCortesia(e.cortesia ?? null);
                  guardarEspera(espera.filter((y) => y.t !== e.t));
                }}>{e.cliente?.nombre || "Sin cliente"} · {e.lineas.reduce((a, x) => a + x.cantidad, 0)} pz · {new Date(e.t).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}</button>
                <button className="px-1 text-stone-400 hover:text-[#7a2e22]" title="Descartar" onClick={() => { if (confirm("¿Descartar esta venta en espera?")) guardarEspera(espera.filter((y) => y.t !== e.t)); }}>✕</button>
              </span>))}
          </div>)}
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setVerTester(false)} className={`rounded-full px-4 py-1.5 text-sm ${!verTester ? "bg-carbon text-oro-claro" : "border border-linea bg-white"}`}>Venta</button>
          <button onClick={() => setVerTester(true)} className={`rounded-full px-4 py-1.5 text-sm ${verTester ? "bg-carbon text-oro-claro" : "border border-linea bg-white"}`}>Abrir tester</button>
          {lineas.length > 0 && !verTester && <button className="ml-auto rounded-full border border-linea bg-white px-4 py-1.5 text-sm" title="Guarda este carrito para atender a otra clienta"
            onClick={() => { guardarEspera([...espera, { t: Date.now(), cliente, comentarios, cortesia, lineas: lineas.map((l) => ({ id: l.p.id, cantidad: l.cantidad, precio: l.precio })) }]);
              setLineas([]); setCliente(null); setComentarios(""); setCortesia(null); }}>⏸ Poner en espera</button>}
        </div>
        {verTester && <AbrirTester ubicacionId={ubicacion.id} onCambio={() => setRecarga((r) => r + 1)}
          productos={productos.filter((p) => p.lleva_tester && !p.es_paquete).map((p) => ({ id: p.id, nombre: p.nombre, cantidad: p.existencia }))} />}
        <Tarjeta titulo="Productos">
          <input className={inputCls} placeholder="Busca por nombre o SKU" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          {marcas.length > 1 && <div className="mt-2 flex flex-wrap gap-1.5">
            {["", ...marcas].map((m) => <button key={m || "todas"} onClick={() => setMarca(m)} className={`rounded-full px-3 py-1 text-xs ${marca === m ? "bg-carbon text-oro-claro" : "border border-linea bg-white"}`}>{m || "Todas las marcas"}</button>)}
          </div>}
          <p className="mt-2 text-xs text-stone-500">{filtrados.length === productos.length ? `${productos.length} productos de ${ubicacion.nombre}` : `${filtrados.length} de ${productos.length} productos`}</p>
          <div className="mt-3 grid max-h-[27rem] grid-cols-2 content-start gap-1.5 overflow-auto pr-1 lg:grid-cols-3">
            {filtrados.map((p) => (
              <button key={p.id} onClick={() => setFicha(p)} title={p.nombre}
                className="flex items-center gap-2 rounded-lg border border-linea bg-marfil p-1.5 text-left transition hover:border-oro hover:bg-white">
                {p.imagen_url
                  ? <img src={p.imagen_url} alt="" className="h-11 w-11 shrink-0 rounded-md bg-white object-contain" />
                  : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-white font-serif text-sm text-oro-oscuro">{p.nombre.slice(0, 2)}</span>}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-xs font-medium leading-tight text-carbon">{p.es_paquete && <span className="mr-1 rounded bg-oro/20 px-1 py-px text-[9px] uppercase tracking-wider text-oro-oscuro">Paquete</span>}{p.nombre}</span>
                  <span className="mt-0.5 flex items-baseline justify-between gap-1">
                    <span className="text-sm font-semibold tabular-nums text-oro-oscuro">{$(p.precio_lista)}</span>
                    <span className={`text-[11px] tabular-nums ${p.existencia > 0 || p.es_servicio ? "text-stone-500" : "text-[#7a2e22]"}`}>{p.es_servicio ? "Servicio" : `${p.existencia} pz`}</span>
                  </span>
                </span>
              </button>
            ))}
            {filtrados.length === 0 && <p className="col-span-full py-6 text-center text-stone-500">Ningún producto de esta sucursal coincide.</p>}
            {ficha && <FichaProducto p={ficha} enCarrito={lineas.find((l) => l.p.id === ficha.id)?.cantidad || 0} onCerrar={cerrarFicha} onAgregar={(n) => { agregar(ficha, n); setFicha(null); }} />}
          </div>
          {lineas.length > 0 && (
            <table className="mt-4 w-full text-sm">
              <thead><tr className="text-left text-stone-500"><th>Producto</th><th className="w-16">Cant.</th><th className="w-36">Precio</th><th className="w-28 text-right">Importe</th><th /></tr></thead>
              <tbody>
                {lineas.map((l, i) => {
                  const regalo = Number(l.precio) === 0 && l.precio.trim() !== "";
                  return (
                    <tr key={l.p.id} className="border-t align-top">
                      <td className="py-2">{l.p.nombre}{!l.p.es_servicio && l.cantidad > l.p.existencia && <div className="text-xs font-medium text-[#7a2e22]">En sistema hay {Math.max(0, l.p.existencia)}. Revisa que sí lo tengas físicamente.</div>}
                        <div className="text-xs text-stone-400">Lista {$(l.p.precio_lista)}{regalo && <span className="ml-2 rounded bg-oro/20 px-1.5 py-0.5 uppercase tracking-wider text-oro-oscuro">Regalo</span>}</div></td>
                      <td className="py-2"><input className="w-14 rounded border px-1 py-1" inputMode="numeric" value={l.cantidad}
                        onChange={(e) => setLineas(lineas.map((x, j) => j === i ? { ...x, cantidad: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) } : x))} /></td>
                      <td className="py-2"><input className="w-32 rounded border px-2 py-1" inputMode="decimal" value={l.precio}
                        onChange={(e) => setLineas(lineas.map((x, j) => j === i ? { ...x, precio: soloMonto(e.target.value) } : x))} />
                        <button className="mt-1 block text-xs text-stone-500 underline" onClick={() => setLineas(lineas.map((x, j) => j === i ? { ...x, precio: regalo ? String(x.p.precio_lista) : "0" } : x))}>{regalo ? "Quitar regalo" : "Marcar regalo"}</button></td>
                      <td className="py-2 text-right">{$((Number(l.precio) || 0) * l.cantidad)}</td>
                      <td className="py-2 text-right"><button className="text-red-600" onClick={() => setLineas(lineas.filter((_, j) => j !== i))}>✕</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Tarjeta>
        {funciones.sugerencias && lineas.length > 0 && <Sugerencias ubic={ubicacion.id} enCarrito={lineas.map((l) => l.p.id)} cliente={cliente?.id ?? null} onVer={(id) => { const p = productos.find((x) => x.id === id); if (p) setFicha(p); }} />}
        <Tarjeta titulo="Cliente"><BuscarCliente valor={cliente} onElegir={setCliente} /></Tarjeta>
        <Tarjeta titulo="Asesor(es)" accion={
          <select className="rounded border px-2 py-1 text-sm" value="" onChange={(e) => e.target.value && repartirIgual([...reparto.map((r) => r.id), e.target.value])}>
            <option value="">+ Agregar asesor</option>
            {asesores.filter((a) => !reparto.some((r) => r.id === a.id)).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>}>
          <ul className="space-y-2">
            {reparto.map((r, i) => (
              <li key={r.id} className="flex items-center gap-2">
                <span className="flex-1">{asesores.find((a) => a.id === r.id)?.nombre || usuario?.nombre}</span>
                <input className="w-20 rounded border px-2 py-1 text-right" inputMode="decimal" value={r.pct}
                  onChange={(e) => setReparto(reparto.map((x, j) => j === i ? { ...x, pct: e.target.value } : x))} /> %
                <button className="text-red-600" onClick={() => repartirIgual(reparto.filter((_, j) => j !== i).map((x) => x.id))}>✕</button>
              </li>
            ))}
          </ul>
          {reparto.length > 0 && Math.round(sumaPct * 100) !== 10000 && <p className="mt-2 text-sm text-red-700">El reparto suma {sumaPct}%; debe sumar 100%.</p>}
        </Tarjeta>
      </div>

      <div className="space-y-4">
        <Tarjeta titulo="Cobro">
          <div className="mb-3 grid grid-cols-2 gap-2">
            {(["venta", "apartado"] as const).map((t) => (
              <button key={t} onClick={() => setTipo(t)} className={`rounded-lg border px-3 py-2 font-medium ${tipo === t ? "border-carbon bg-carbon text-oro-claro" : "border-stone-300"}`}>
                {t === "venta" ? "Venta" : "Apartado"}</button>
            ))}
          </div>
          <div className="mb-3 font-serif text-5xl font-semibold text-carbon">{$(total)}</div>
          {tipo === "apartado" && total > 0 && <p className="mb-2 text-sm text-stone-600">Anticipo mínimo ({anticipoPct}%): <b>{$(anticipoMin)}</b></p>}
          {tipo === "apartado" && <label className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-oro/50 bg-crema/60 px-3 py-2 text-sm">
            <span><b>Liquidar a más tardar</b><span className="block text-xs text-stone-500">Acuérdala con el cliente; sale en su ticket</span></span>
            <input type="date" className="rounded border border-linea bg-white px-2 py-1" min={hoyMX()} value={limite} onChange={(e) => setLimite(e.target.value)} /></label>}
          {tcs.length > 0 && <p className="mb-2 text-xs text-stone-500">Tipo de cambio hoy: {tcs.map((t) => `${t.simbolo}1 = ${fmtTc(t.casa)}`).join(" · ")}</p>}
          <div className="space-y-2">
            {pagos.map((p, i) => (
              <div key={i} className="rounded-lg border border-stone-200 p-2">
                <div className="flex gap-2">
                  <select className="min-w-0 flex-1 rounded border px-2 py-1" value={tcDe(p) ? `efectivo:${p.moneda}` : p.metodo} onChange={(e) => {
                    const [m, mon] = e.target.value.split(":");
                    setPagos(pagos.map((x, j) => j === i ? { ...x, metodo: m, moneda: mon || "MXN", monto: (mon || "MXN") !== (x.moneda || "MXN") ? "" : x.monto, recibido: "" } : x)); }}>
                    {["efectivo", "tarjeta_credito", "tarjeta_debito", "transferencia"].map((m) => <option key={m} value={m}>{METODOS[m]}</option>)}
                    {tcs.map((t) => <option key={t.moneda} value={`efectivo:${t.moneda}`}>Efectivo {t.moneda}</option>)}
                  </select>
                  <input className="w-28 rounded border px-2 py-1 text-right" placeholder={tcDe(p) ? `${tcDe(p)!.simbolo} monto` : "Monto"} inputMode="decimal" value={p.monto}
                    onChange={(e) => setPagos(pagos.map((x, j) => j === i ? { ...x, monto: soloMonto(e.target.value) } : x))} />
                  {pagos.length > 1 && <button className="text-red-600" onClick={() => setPagos(pagos.filter((_, j) => j !== i))}>✕</button>}
                </div>
                {tcDe(p) && (() => { const t = tcDe(p)!; const cubre = Number(p.monto) || 0; const rec = Number(p.recibido) || 0;
                  return <div className="mt-2 rounded bg-[#f3ece0] px-2 py-1.5 text-sm">
                    <div className="flex justify-between"><span>{fmtDivisa(cubre, t.simbolo)} a {fmtTc(t.casa)}</span><b>{$(aPesos(cubre, t.casa))}</b></div>
                    <label className="mt-1 flex items-center justify-between gap-2 text-xs text-stone-600">Billete(s) recibido(s) {t.moneda}
                      <input className="w-24 rounded border bg-white px-2 py-0.5 text-right" inputMode="decimal" value={p.recibido || ""} onChange={(e) => setPagos(pagos.map((x, j) => j === i ? { ...x, recibido: soloMonto(e.target.value) } : x))} /></label>
                    {rec > cubre && <div className="mt-1 flex justify-between text-xs"><span>Cambio en pesos</span><b>{$(aPesos(rec - cubre, t.casa))}</b></div>}
                    {rec > 0 && rec < cubre && <div className="mt-1 text-xs text-red-700">Lo recibido no alcanza.</div>}
                  </div>; })()}
                {p.metodo === "efectivo" && !tcDe(p) && Number(p.monto) > 0 && (() => { const rec = Number(p.recibido) || 0; return (
                  <div className="mt-2 rounded bg-[#f3ece0] px-2 py-1.5 text-sm">
                    <label className="flex items-center justify-between gap-2 text-xs text-stone-600">¿Con cuánto paga? (opcional)
                      <input className="w-24 rounded border bg-white px-2 py-0.5 text-right" inputMode="decimal" value={p.recibido || ""} onChange={(e) => setPagos(pagos.map((x, j) => j === i ? { ...x, recibido: soloMonto(e.target.value) } : x))} /></label>
                    {rec > Number(p.monto) && <div className="mt-1 flex justify-between"><span>Cambio a entregar</span><b className="text-lg">{$(rec - Number(p.monto))}</b></div>}
                    {rec > 0 && rec < Number(p.monto) && <div className="mt-1 text-xs text-red-700">Lo que da no alcanza para este pago.</div>}
                  </div>); })()}
                <TarjetaCobro metodo={p.metodo} terminal={p.terminal} msi={p.msi} onCambio={(t, m) => setPagos(pagos.map((x, j) => j === i ? { ...x, terminal: t, msi: m } : x))} />
                {p.metodo.startsWith("tarjeta") && (
                  <input className="mt-2 w-full rounded border px-2 py-1" placeholder="Últimos 4 dígitos" maxLength={4} inputMode="numeric" value={p.ultimos4}
                    onChange={(e) => setPagos(pagos.map((x, j) => j === i ? { ...x, ultimos4: e.target.value.replace(/\D/g, "") } : x))} />
                )}
              </div>
            ))}
            <div className="flex justify-between text-sm">
              <button className="underline" onClick={() => setPagos([...pagos, { metodo: "efectivo", monto: "", ultimos4: "", terminal: terminalGuardada(), msi: 0 }])}>+ Otro método de pago</button>
              {tipo === "apartado" && total > 0 && cobrado < anticipoMin && <button className="underline" onClick={() => setPagos(pagos.map((x, j) => j !== pagos.length - 1 || tcDe(x) ? x : { ...x, monto: String(Math.round((Number(x.monto) + anticipoMin - cobrado) * 100) / 100) }))}>Poner anticipo mínimo</button>}
              {tipo === "venta" && total > cobrado && <button className="underline" onClick={() => setPagos(pagos.map((x, j) => { if (j !== pagos.length - 1) return x; const t = tcDe(x);
                return { ...x, monto: String(t ? cubrir(pesosDe(x) + total - cobrado, t.casa) : Math.round((Number(x.monto) + total - cobrado) * 100) / 100) }; }))}>Completar total</button>}
            </div>
          </div>
          <div className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between"><span>Cobrado</span><b>{$(cobrado)}</b></div>
            <div className="flex justify-between"><span>{tipo === "apartado" ? "Queda pendiente" : "Falta"}</span><b className={total - cobrado > 0.009 ? "text-red-700" : ""}>{$(Math.max(0, total - cobrado))}</b></div>
          </div>
          <FacialCortesia v={cortesia} onCambio={setCortesia} />
          <textarea className={inputCls + " mt-3"} rows={2} placeholder={extra < 0 ? "Motivo del precio, para el gerente" : "Comentarios (opcional)"} value={comentarios} onChange={(e) => setComentarios(e.target.value)} />
          {error && <div className="mt-3"><Aviso tipo="error">{error}</Aviso></div>}
          {lineas.length > 0 && extra < 0 && (
            <div className="mt-3 space-y-2">
              {!aut ? <Btn tipo="secundario" className="w-full" onClick={pedirAutorizacion}>Pedir autorización al gerente</Btn>
                : <EstadoAutorizacion aut={aut} onOtra={() => { limpiarAut(); setAutTotal(null); }} />}
              {aut?.estatus === "aprobada" && !autValida && <p className="text-xs text-[#7a2e22]">El total cambió después de la autorización. Pide otra.</p>}
            </div>)}
          {lineas.length > 0 && (() => { const falta = [reparto.length === 0 && "elegir asesor", cortesia && !cliente && tipo !== "apartado" && "elegir cliente para el facial",
              tipo === "apartado" && !cliente && "elegir cliente", tipo === "venta" && total - cobrado > 0.009 && `cobrar ${$(total - cobrado)}`,
              tipo === "apartado" && cobrado < anticipoMin && "poner el anticipo", extra < 0 && !autValida && "autorización del gerente"].filter(Boolean);
            return falta.length > 0 && <p className="mt-3 rounded-lg bg-[#f6e7e3] px-3 py-2 text-sm text-[#7a2e22]">Para cobrar falta: {falta.join(" · ")}</p>; })()}
          <Btn className="mt-3 w-full py-3 text-lg" onClick={cobrar} disabled={enviando || lineas.length === 0}>
            {enviando ? "Guardando…" : tipo === "apartado" ? "Registrar apartado" : "Cobrar"}
          </Btn>
          {/* Número discreto: cuánto queda arriba del mínimo global de la venta */}
          {lineas.length > 0 && <div className={`mt-1 text-right font-mono text-[11px] text-stone-300`} title="Extra">{extra.toLocaleString("es-MX", { maximumFractionDigits: 2 })}</div>}
        </Tarjeta>
      </div>
    </div>
  );
}
