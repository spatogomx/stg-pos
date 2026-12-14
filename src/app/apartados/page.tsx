"use client";
import { useCallback, useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { $, fecha, METODOS, errorTexto } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, inputCls } from "@/components/ui";
import DetalleVenta, { VentaRow } from "@/components/DetalleVenta";
import { avisar } from "@/lib/avisar";

const SEL = "id,codigo,fecha,tipo,estatus,total,pagado,cliente_nombre,comentarios,ubicaciones(nombre)";

export default function Apartados() {
  const { ubicacion, turno, usuario } = useSesion();
  const soloMios = usuario?.rol === "asesor";
  const [q, setQ] = useState("");
  const [lista, setLista] = useState<VentaRow[]>([]);
  const [sel, setSel] = useState<VentaRow | null>(null);
  const [ver, setVer] = useState(0);
  const [metodo, setMetodo] = useState("tarjeta_credito");
  const [monto, setMonto] = useState("");
  const [u4, setU4] = useState("");
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);

  const buscar = useCallback(async () => {
    const s = q.trim();
    let qry = supabase.from("ventas").select(SEL).eq("tipo", "apartado").eq("estatus", "abierta").order("fecha", { ascending: false }).limit(30);
    if (s) {
      const dig = s.replace(/\D/g, "");
      if (dig.length >= 7 && dig.length === s.replace(/\s/g, "").length) {
        const { data: cs } = await supabase.from("clientes").select("id").ilike("telefono", `%${dig}%`).limit(20);
        const ids = (cs || []).map((c) => c.id);
        qry = ids.length ? qry.in("cliente_id", ids) : qry.eq("id", -1);
      } else {
        qry = qry.or(`codigo.ilike.%${s}%,cliente_nombre.ilike.%${s}%`);
      }
    } else {
      if (ubicacion) qry = qry.eq("ubicacion_id", ubicacion.id);
      // Sin búsqueda, cada asesor solo ve sus propios apartados; buscando por código, nombre o teléfono encuentra cualquiera para poder cobrarlo
      if (soloMios && usuario) {
        const { data: mias } = await supabase.from("venta_asesores").select("venta_id").eq("usuario_id", usuario.id);
        const ids = (mias || []).map((m) => m.venta_id);
        qry = ids.length ? qry.in("id", ids.slice(0, 500)) : qry.eq("id", -1);
      }
    }
    const { data } = await qry;
    setLista((data as unknown as VentaRow[]) || []);
  }, [q, ubicacion, soloMios, usuario]);

  useEffect(() => { const t = setTimeout(buscar, 300); return () => clearTimeout(t); }, [buscar]);

  const abonar = async () => {
    if (!sel || !ubicacion) return;
    setMsg(null);
    if (metodo.startsWith("tarjeta") && u4.length !== 4) return setMsg({ t: "error", m: "Captura los últimos 4 dígitos" });
    const { data, error } = await supabase.rpc("registrar_abono", { p_venta: sel.id, p_ubic: ubicacion.id, p_metodo: metodo, p_monto: Number(monto), p_ultimos4: u4 || null });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    const d = data as { pagado: number; pendiente: number; estatus: string };
    if (d.estatus === "liquidada") avisar("apartado_liquidado", sel.id);
    setMsg({ t: "ok", m: d.estatus === "liquidada" ? "¡Apartado liquidado! Ya se puede entregar el producto." : `Abono registrado. Queda pendiente ${$(d.pendiente)}` });
    setSel({ ...sel, pagado: d.pagado, estatus: d.estatus }); setVer(ver + 1); setMonto(""); setU4(""); buscar();
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Tarjeta titulo="Apartados abiertos">
        <input className={inputCls} placeholder="Código, nombre del cliente o teléfono" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        {!q && <p className="mt-1 text-xs text-stone-500">{soloMios ? `Mostrando tus apartados de ${ubicacion?.nombre || "todas las sucursales"}. Para cobrarle a otro cliente, búscalo por código, nombre o teléfono.` : `Mostrando los de ${ubicacion?.nombre || "todas las sucursales"}. Al buscar se ve toda la empresa.`}</p>}
        <ul className="mt-2 divide-y">
          {lista.map((v) => (
            <li key={v.id}><button onClick={() => { setSel(v); setMsg(null); }} className={`w-full px-2 py-2 text-left hover:bg-stone-50 ${sel?.id === v.id ? "bg-crema" : ""}`}>
              <div className="flex justify-between"><b>{v.cliente_nombre || "Sin cliente"}</b><span className="text-red-700">{$(v.total - v.pagado)}</span></div>
              <div className="text-xs text-stone-500">{v.codigo} · {v.ubicaciones?.nombre} · {fecha(v.fecha)}</div>
            </button></li>
          ))}
          {lista.length === 0 && <li className="py-4 text-center text-stone-500">Sin resultados</li>}
        </ul>
      </Tarjeta>
      {sel && (
        <Tarjeta titulo="Detalle del apartado">
          <DetalleVenta venta={sel} version={ver} />
          {msg && <div className="mt-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
          {sel.estatus === "abierta" && (turno ? (
            <div className="mt-4 space-y-2 border-t pt-3">
              <div className="font-medium">Registrar abono</div>
              <div className="flex gap-2">
                <select className="flex-1 rounded border px-2 py-2" value={metodo} onChange={(e) => setMetodo(e.target.value)}>
                  {["efectivo", "tarjeta_credito", "tarjeta_debito", "transferencia"].map((m) => <option key={m} value={m}>{METODOS[m]}</option>)}
                </select>
                <input className="w-32 rounded border px-2 py-2 text-right" placeholder="Monto" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} />
              </div>
              {metodo.startsWith("tarjeta") && <input className={inputCls} placeholder="Últimos 4 dígitos" maxLength={4} value={u4} onChange={(e) => setU4(e.target.value.replace(/\D/g, ""))} />}
              <div className="flex gap-2">
                <Btn onClick={abonar} disabled={!(Number(monto) > 0)}>Abonar</Btn>
                <Btn tipo="secundario" onClick={() => setMonto(String(Math.round((sel.total - sel.pagado) * 100) / 100))}>Liquidar todo</Btn>
              </div>
            </div>
          ) : <div className="mt-3"><Aviso tipo="info">Abre el día para recibir abonos.</Aviso></div>)}
        </Tarjeta>
      )}
    </div>
  );
}
