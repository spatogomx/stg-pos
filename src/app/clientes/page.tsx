"use client";
import { veTodosLosClientes, esGerenteRol, sinIdentificarse } from "@/lib/permisos";
import { useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import Identidad, { BarraQuien, type Quien } from "@/components/Identidad";
import { $ } from "@/lib/fmt";
import { Tarjeta, Aviso, Btn, inputCls, inputBase } from "@/components/ui";
import HistorialCliente from "@/components/HistorialCliente";

type C = { cliente_id: number; nombre: string; telefono: string | null; email: string | null; primera_compra: string; ultima_compra: string;
  compras: number; total_comprado: number; saldo_apartados: number; asesores: string | null; total_filas: number };
const POR_PAGINA = 50;
const f = (d: string) => new Date(d).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });

export default function ClientesPagina() {
  return <Identidad titulo="Clientes">{(q, salir) => <Clientes q={q} salir={salir} />}</Identidad>;
}

function Clientes({ q: quien, salir }: { q: Quien; salir: () => void }) {
  const cli = quien.cli;
  const { ubicacion } = useSesion();
  const [q, setQ] = useState("");
  const [orden, setOrden] = useState("ultima");
  const [pag, setPag] = useState(0);
  const [lista, setLista] = useState<C[]>([]);
  const [cargando, setCargando] = useState(false);
  const [err, setErr] = useState("");
  const [abierto, setAbierto] = useState<number | null>(null);

  useEffect(() => { setPag(0); }, [q, orden]);
  useEffect(() => {
    const t = setTimeout(async () => {
      setCargando(true); setErr("");
      const { data, error } = await cli.rpc("clientes_resumen", { p_q: q.trim() || null, p_orden: orden, p_limite: POR_PAGINA, p_offset: pag * POR_PAGINA, p_ubic: veTodosLosClientes(quien.rol) ? null : ubicacion?.id ?? null });
      if (error) setErr(error.message); else setLista((data as C[]) || []);
      setCargando(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q, orden, pag, cli, quien.rol, ubicacion]);

  const ger = esGerenteRol(quien.rol) || quien.rol === "cc_asesor";   // ve la columna de asesores
  const total = lista[0]?.total_filas ?? 0;

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-4xl">Clientes</h1>
      {!sinIdentificarse(quien.rol) && <BarraQuien q={quien} salir={salir} />}
      <Tarjeta>
        <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto]">
          <input className={inputCls} placeholder="Busca por nombre o teléfono" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <select className={inputBase} value={orden} onChange={(e) => setOrden(e.target.value)}>
            <option value="ultima">Compra más reciente</option>
            <option value="antiguos">Clientes más antiguos primero</option>
            <option value="nuevos">Clientes más nuevos primero</option>
            <option value="mayor">Mayor compra total</option>
            <option value="nombre">Nombre (A–Z)</option>
          </select>
        </div>
        <p className="mb-2 text-xs text-stone-500">{cargando ? "Buscando…" : `${total.toLocaleString("es-MX")} clientes con compras`} · toca uno para ver su historial completo</p>
        {err && <Aviso tipo="error">{err}</Aviso>}
        <div className={`hidden ${ger ? "lg:grid-cols-[1.5fr_0.9fr_0.9fr_0.5fr_1fr_0.9fr_1.3fr_0.8fr]" : "lg:grid-cols-[1.6fr_1fr_1fr_0.6fr_1fr_1fr_0.9fr]"} gap-3 px-3 pb-2 text-xs uppercase tracking-wider text-stone-500 lg:grid`}>
          <span>Cliente</span><span>Teléfono</span><span className="text-right">Cliente desde</span><span className="text-right">Compras</span><span className="text-right">Total comprado</span><span className="text-right">Última compra</span>{ger && <span>Asesor(es)</span>}<span className="text-right">Saldo apartados</span>
        </div>
        <ul className="divide-y divide-crema">{lista.map((c) => {
          const tel = c.telefono?.replace(/\D/g, "");
          const saldo = Number(c.saldo_apartados);
          return (
            <li key={c.cliente_id}>
              <div onClick={() => setAbierto(abierto === c.cliente_id ? null : c.cliente_id)}
                className={`grid cursor-pointer grid-cols-2 gap-x-3 gap-y-1 px-3 py-3 text-sm hover:bg-crema/50 ${ger ? "lg:grid-cols-[1.5fr_0.9fr_0.9fr_0.5fr_1fr_0.9fr_1.3fr_0.8fr]" : "lg:grid-cols-[1.6fr_1fr_1fr_0.6fr_1fr_1fr_0.9fr]"} lg:items-center ${abierto === c.cliente_id ? "bg-crema/60" : ""}`}>
                <span className="col-span-2 font-medium lg:col-span-1">{c.nombre}</span>
                <span>{tel ? <a onClick={(e) => e.stopPropagation()} className="text-oro-oscuro underline" target="_blank" rel="noreferrer" href={`https://wa.me/52${tel.slice(-10)}`}>{tel.slice(-10)}</a> : <span className="text-stone-400">—</span>}</span>
                <span className="lg:text-right"><span className="text-stone-400 lg:hidden">Desde: </span>{f(c.primera_compra)}</span>
                <span className="lg:text-right"><span className="text-stone-400 lg:hidden">Compras: </span>{c.compras}</span>
                <span className="lg:text-right"><span className="text-stone-400 lg:hidden">Total: </span>{$(c.total_comprado)}</span>
                <span className="lg:text-right"><span className="text-stone-400 lg:hidden">Última: </span>{f(c.ultima_compra)}</span>
                {ger && <span className="truncate text-stone-600" title={c.asesores || ""}><span className="text-stone-400 lg:hidden">Asesor: </span>{c.asesores || "—"}</span>}
                <span className={`lg:text-right ${saldo > 0 ? "font-semibold text-[#7a2e22]" : "text-stone-400"}`}><span className="font-normal text-stone-400 lg:hidden">Saldo: </span>{saldo > 0 ? $(saldo) : "—"}</span>
              </div>
              {abierto === c.cliente_id && <HistorialCliente clienteId={c.cliente_id} sb={cli} />}
            </li>
          );
        })}</ul>
        {!cargando && lista.length === 0 && !err && <p className="py-6 text-center text-sm text-stone-500">Ningún cliente coincide</p>}
        {total > POR_PAGINA && (
          <div className="mt-3 flex items-center justify-between text-sm">
            <Btn tipo="secundario" disabled={pag === 0} onClick={() => setPag(pag - 1)}>← Anteriores</Btn>
            <span className="text-stone-500">Página {pag + 1} de {Math.ceil(total / POR_PAGINA)}</span>
            <Btn tipo="secundario" disabled={(pag + 1) * POR_PAGINA >= total} onClick={() => setPag(pag + 1)}>Siguientes →</Btn>
          </div>
        )}
      </Tarjeta>
    </div>
  );
}
