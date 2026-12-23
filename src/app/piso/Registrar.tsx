"use client";
import { ReactNode, useState } from "react";
import { errorTexto, hoyMX } from "@/lib/fmt";
import { Aviso, Btn, Campo, Tarjeta, inputCls } from "@/components/ui";
import { Mio, masDias, useCli } from "./comun";

// Aquí solo se registran las demostraciones que NO terminaron en venta.
// Las ventas se cuentan solas desde la caja: monto, productos y si el cliente es nuevo o recurrente.
const VACIO = { productos: [] as string[], motivo: "", nota: "", nombre: "", telefono: "", seguimiento: "" };

const Op = ({ on, sel, children }: { on: () => void; sel?: boolean; children: ReactNode }) => (
  <button type="button" aria-pressed={!!sel} onClick={on} className={`min-h-14 rounded-xl border px-4 py-3 text-left font-medium ${sel ? "border-carbon bg-carbon text-oro-claro" : "border-linea bg-white hover:border-oro"}`}>{children}</button>);

export default function Registrar({ mio, listo }: { mio: Mio; listo: (msg: string, id: number) => void }) {
  const cli = useCli();
  const [d, setD] = useState({ ...VACIO });
  const [paso, setPaso] = useState(1); const [err, setErr] = useState(""); const [ocupado, setOcupado] = useState(false); const [tel, setTel] = useState(false);
  const c = mio.catalogo; const j = mio.jornada!; const h = hoyMX();
  const pon = (x: Partial<typeof VACIO>) => { setD((a) => ({ ...a, ...x })); setErr(""); };
  const ir = (n: number) => { setErr(""); setPaso(n); window.scrollTo(0, 0); };

  const guardar = async () => {
    if (ocupado) return; setOcupado(true); setErr("");
    const { data, error } = await cli.rpc("crm_guardar_demo", { p: { ...d, compro: false, venta_id: "", ...(tel ? {} : { nombre: "", telefono: "", seguimiento: "" }) } });
    setOcupado(false); if (error) return setErr(errorTexto(error));
    listo("Demostración sin venta registrada", data as number);
  };

  const titulo = paso === 1 ? "¿Qué productos demostraste?" : paso === 2 ? "¿Por qué no compró?" : "Comentario y guardar";
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div><p className="text-sm text-stone-600">Demostración sin venta · paso {paso} de 3 · {j.sucursal}</p>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-crema"><div className="h-full bg-oro" style={{ width: `${(paso / 3) * 100}%` }} /></div>
        <h2 className="mt-3 text-3xl font-semibold">{titulo}</h2></div>
      {paso === 1 && <Aviso tipo="info">Si el cliente compró no registres nada aquí: la venta se cuenta sola al cobrarla en la caja.</Aviso>}

      {paso === 1 && <><p className="text-sm text-stone-600">Puedes elegir varios.</p><div className="grid gap-2 sm:grid-cols-2">{c.productos.map((x) => <Op key={x} sel={d.productos.includes(x)} on={() => pon({ productos: d.productos.includes(x) ? d.productos.filter((y) => y !== x) : [...d.productos, x] })}>{x}</Op>)}</div></>}
      {paso === 2 && <div className="grid gap-2 sm:grid-cols-2">{c.motivos.map((x) => <Op key={x} sel={d.motivo === x} on={() => { pon({ motivo: x }); ir(3); }}>{x}</Op>)}</div>}

      {paso === 3 && <div className="space-y-4">
        <Tarjeta titulo="Resumen"><dl className="space-y-1.5 text-sm">{[["Productos", d.productos.join(", ")], ["Razón", d.motivo]].map(([a, b]) => <div key={a} className="flex justify-between gap-4"><dt className="text-stone-600">{a}</dt><dd className="text-right font-medium">{b}</dd></div>)}</dl></Tarjeta>
        <Campo label="Comentario (opcional)"><textarea rows={3} maxLength={500} className={inputCls} value={d.nota} onChange={(e) => pon({ nota: e.target.value })} /></Campo>
        {!tel ? <button className="py-2 text-sm text-oro-oscuro underline" onClick={() => setTel(true)}>Me dejó su teléfono</button> : <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Teléfono"><input className={inputCls} inputMode="tel" placeholder="10 dígitos" value={d.telefono} onChange={(e) => pon({ telefono: e.target.value })} /></Campo>
          <Campo label="Nombre"><input className={inputCls} value={d.nombre} onChange={(e) => pon({ nombre: e.target.value })} /></Campo>
          <Campo label="Recordarme escribirle"><select className={inputCls} value={d.seguimiento} onChange={(e) => pon({ seguimiento: e.target.value })}><option value="">No</option><option value={masDias(h, 1)}>Mañana</option><option value={masDias(h, 3)}>En 3 días</option><option value={masDias(h, 7)}>En una semana</option><option value={masDias(h, 15)}>En 15 días</option></select></Campo></div>}</div>}

      {err && <Aviso tipo="error">{err}</Aviso>}
      <div className="flex gap-2">{paso > 1 && <Btn tipo="secundario" className="py-4" onClick={() => ir(paso - 1)}>Regresar</Btn>}
        {paso === 3 ? <Btn className="flex-1 py-4" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar demostración"}</Btn>
          : paso === 1 && <Btn className="flex-1 py-4" onClick={() => (d.productos.length ? ir(2) : setErr("Elige al menos un producto"))}>Continuar</Btn>}</div>
    </div>
  );
}
