"use client";
import { ReactNode, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorTexto, hoyMX } from "@/lib/fmt";
import { Aviso, Btn, Campo, Tarjeta, inputCls } from "@/components/ui";
import { Mio, hora, masDias, pesos } from "./comun";

const VACIO = { productos: [] as string[], compro: null as boolean | null, motivo: "", monto: "", venta_id: 0, nuevo: null as boolean | null, segundo: null as boolean | null, motivo_segundo: "", nota: "", nombre: "", telefono: "", seguimiento: "" };

const Op = ({ on, sel, children, alto = "min-h-14" }: { on: () => void; sel?: boolean; children: ReactNode; alto?: string }) => (
  <button type="button" aria-pressed={!!sel} onClick={on} className={`${alto} rounded-xl border px-4 py-3 text-left font-medium ${sel ? "border-carbon bg-carbon text-oro-claro" : "border-linea bg-white hover:border-oro"}`}>{children}</button>);

export default function Registrar({ mio, listo, venta }: { mio: Mio; listo: (msg: string, id: number) => void; venta: number }) {
  const [d, setD] = useState({ ...VACIO, ...(venta ? { compro: true, venta_id: venta } : {}) });
  const [paso, setPaso] = useState(1); const [err, setErr] = useState(""); const [ocupado, setOcupado] = useState(false); const [tel, setTel] = useState(false);
  const c = mio.catalogo; const j = mio.jornada!; const caja = mio.caja.includes(j.ubicacion_id || 0); const h = hoyMX();
  const total = d.compro ? 5 : 4; const ultimo = paso === total;
  const pon = (x: Partial<typeof VACIO>) => { setD((a) => ({ ...a, ...x })); setErr(""); };
  const ir = (n: number) => { setErr(""); setPaso(n); window.scrollTo(0, 0); };
  const ventaSel = mio.por_completar.find((v) => v.venta_id === d.venta_id);

  const seguir = () => {
    if (paso === 1 && !d.productos.length) return setErr("Elige al menos un producto");
    if (paso === 3 && d.compro && caja && !d.venta_id) return setErr("Elige la venta");
    if (paso === 3 && d.compro && !caja && !(Number(d.monto) > 0)) return setErr("Escribe el monto de la venta");
    if (paso === 3 && d.compro && !caja && d.nuevo === null) return setErr("Elige si el cliente es nuevo o recurrente");
    if (paso === 4 && d.compro && d.segundo === null) return setErr("Elige si hubo segundo ticket");
    if (paso === 4 && d.compro && d.segundo === false && !d.motivo_segundo) return setErr("Elige por qué no hubo segundo ticket");
    ir(paso + 1);
  };
  const guardar = async () => {
    if (ocupado) return; setOcupado(true); setErr("");
    const { data, error } = await supabase.rpc("crm_guardar_demo", { p: { ...d, venta_id: d.venta_id || "", ...(tel ? {} : { nombre: "", telefono: "", seguimiento: "" }) } });
    setOcupado(false); if (error) return setErr(errorTexto(error));
    listo(d.compro ? "Venta registrada" : "Demo registrada", data as number);
  };

  const titulo = paso === 1 ? "¿Qué productos demostraste?" : paso === 2 ? "¿El cliente compró?" : ultimo ? "Comentario y guardar" : !d.compro ? "¿Por qué no compró?" : paso === 3 ? (caja ? "¿Cuál fue la venta?" : "Datos de la venta") : "¿Hubo segundo ticket?";
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div><p className="text-sm text-stone-600">Paso {paso} de {total} · {j.sucursal}</p>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-crema"><div className="h-full bg-oro" style={{ width: `${(paso / total) * 100}%` }} /></div>
        <h2 className="mt-3 text-3xl font-semibold">{titulo}</h2></div>

      {paso === 1 && <><p className="text-sm text-stone-600">Puedes elegir varios.</p><div className="grid gap-2 sm:grid-cols-2">{c.productos.map((x) => <Op key={x} sel={d.productos.includes(x)} on={() => pon({ productos: d.productos.includes(x) ? d.productos.filter((y) => y !== x) : [...d.productos, x] })}>{x}</Op>)}</div></>}

      {paso === 2 && <div className="grid grid-cols-2 gap-3">
        <Op alto="min-h-28" sel={d.compro === true} on={() => { pon({ compro: true, motivo: "" }); ir(3); }}><span className="block text-center font-serif text-3xl">Sí</span></Op>
        <Op alto="min-h-28" sel={d.compro === false} on={() => { pon({ ...VACIO, productos: d.productos, nota: d.nota, compro: false }); ir(3); }}><span className="block text-center font-serif text-3xl">No</span></Op></div>}

      {paso === 3 && d.compro === false && <div className="grid gap-2 sm:grid-cols-2">{c.motivos.map((x) => <Op key={x} sel={d.motivo === x} on={() => { pon({ motivo: x }); ir(4); }}>{x}</Op>)}</div>}

      {paso === 3 && d.compro && caja && (mio.por_completar.length ? <><p className="text-sm text-stone-600">Estas son tus ventas cobradas en la caja que faltan por completar.</p><div className="grid gap-2">{mio.por_completar.map((v) => <Op key={v.venta_id} sel={d.venta_id === v.venta_id} on={() => pon({ venta_id: v.venta_id })}><span className="flex justify-between gap-3"><span>{v.nombre || v.codigo}<span className="block text-sm font-normal opacity-75">{hora(v.fecha)}</span></span><span className="tabular-nums">{pesos(v.monto)}</span></span></Op>)}</div></>
        : <Aviso tipo="info">No tienes ventas por completar. Primero cóbrala en la caja y luego regresa aquí.</Aviso>)}
      {paso === 3 && d.compro && !caja && <div className="space-y-5">
        <Campo label="Monto de la venta"><input autoFocus className={`${inputCls} text-2xl`} inputMode="decimal" placeholder="$0" value={d.monto} onChange={(e) => pon({ monto: e.target.value.replace(/[^\d.]/g, "") })} /></Campo>
        <div><p className="mb-2 font-medium">Tipo de cliente</p><div className="grid grid-cols-2 gap-2"><Op sel={d.nuevo === true} on={() => pon({ nuevo: true })}>Nuevo</Op><Op sel={d.nuevo === false} on={() => pon({ nuevo: false })}>Recurrente</Op></div></div></div>}

      {paso === 4 && d.compro && <div className="space-y-5"><div className="grid grid-cols-2 gap-2"><Op sel={d.segundo === true} on={() => { pon({ segundo: true, motivo_segundo: "" }); ir(5); }}>Sí</Op><Op sel={d.segundo === false} on={() => pon({ segundo: false })}>No</Op></div>
        {d.segundo === false && <div><p className="mb-2 font-medium">¿Por qué no intentaste?</p><div className="grid gap-2 sm:grid-cols-2">{c.motivos_segundo.map((x) => <Op key={x} sel={d.motivo_segundo === x} on={() => { pon({ motivo_segundo: x }); ir(5); }}>{x}</Op>)}</div></div>}</div>}

      {ultimo && paso > 2 && <div className="space-y-4">
        <Tarjeta titulo="Resumen"><dl className="space-y-1.5 text-sm">{([["Productos", d.productos.join(", ")], ["Resultado", d.compro ? "Compró" : "No compró"], ...(d.compro ? [["Monto", pesos(caja ? ventaSel?.monto || 0 : Number(d.monto))], ...(caja ? [] : [["Cliente", d.nuevo ? "Nuevo" : "Recurrente"]]), ["Segundo ticket", d.segundo ? "Sí" : `No, ${d.motivo_segundo.toLowerCase()}`]] : [["Razón", d.motivo]])] as string[][]).map(([a, b]) => <div key={a} className="flex justify-between gap-4"><dt className="text-stone-600">{a}</dt><dd className="text-right font-medium">{b}</dd></div>)}</dl></Tarjeta>
        <Campo label="Comentario (opcional)"><textarea rows={3} maxLength={500} className={inputCls} value={d.nota} onChange={(e) => pon({ nota: e.target.value })} /></Campo>
        {!tel ? <button className="py-2 text-sm text-oro-oscuro underline" onClick={() => setTel(true)}>Me dejó su teléfono</button> : <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Teléfono"><input className={inputCls} inputMode="tel" placeholder="10 dígitos" value={d.telefono} onChange={(e) => pon({ telefono: e.target.value })} /></Campo>
          <Campo label="Nombre"><input className={inputCls} value={d.nombre} onChange={(e) => pon({ nombre: e.target.value })} /></Campo>
          <Campo label="Recordarme escribirle"><select className={inputCls} value={d.seguimiento} onChange={(e) => pon({ seguimiento: e.target.value })}><option value="">No</option><option value={masDias(h, 1)}>Mañana</option><option value={masDias(h, 3)}>En 3 días</option><option value={masDias(h, 7)}>En una semana</option><option value={masDias(h, 15)}>En 15 días</option></select></Campo></div>}</div>}

      {err && <Aviso tipo="error">{err}</Aviso>}
      <div className="flex gap-2">{paso > 1 && <Btn tipo="secundario" className="py-4" onClick={() => ir(venta && paso === 4 ? 1 : paso - 1)}>Regresar</Btn>}
        {ultimo && paso > 2 ? <Btn className="flex-1 py-4" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar demostración"}</Btn> : paso !== 2 && <Btn className="flex-1 py-4" onClick={() => (venta && paso === 1 && d.productos.length ? ir(4) : paso === 3 && !d.compro && !d.motivo ? setErr("Elige la razón") : seguir())}>Continuar</Btn>}</div>
    </div>
  );
}
