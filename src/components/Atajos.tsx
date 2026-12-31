"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { supabase } from "@/lib/supabase";
import { puedeEntrar } from "@/lib/permisos";

// Botones grandes con lo que cada puesto hace todos los días: todo a un toque desde Inicio
type Atajo = { href: string; txt: string; sub?: string; principal?: boolean; aviso?: number };

export default function Atajos({ porRecibir = 0, compacto = false }: { porRecibir?: number; compacto?: boolean }) {
  const { usuario, turno, ubicacion } = useSesion();
  const [pendAut, setPendAut] = useState(0);
  const [pendPed, setPendPed] = useState(0);
  const rol = usuario?.rol || "";
  const veAut = ["admin", "gerente", "operaciones"].includes(rol);
  useEffect(() => {
    if (rol !== "logistica") return;
    supabase.rpc("pedidos_lista", { p_estatus: "por_recibir" }).then(({ data }) => setPendPed(((data as unknown[]) || []).length));
  }, [rol]);

  useEffect(() => {
    if (!veAut) return;
    const ver = () => supabase.from("autorizaciones").select("id", { count: "exact", head: true }).eq("estatus", "pendiente")
      .then(({ count }) => setPendAut(count || 0));
    ver(); const t = setInterval(ver, 15000); return () => clearInterval(t);
  }, [veAut]);

  if (!usuario) return null;
  const caja = ["asesor", "gerente"].includes(rol) || (rol === "admin" && !!ubicacion);
  let lista: Atajo[] = [];

  if (["asesor", "gerente"].includes(rol)) {
    lista = turno ? [
      { href: "/venta", txt: "Nueva venta", sub: "Cobrar o apartar", principal: true },
      { href: "/apartados", txt: "Abonar / liquidar", sub: "Apartados" },
      { href: "/venta?tester=1", txt: "Abrir tester", sub: "Con foto" },
      { href: "/recibos", txt: "Recibos", sub: "Reimprimir o mandar" },
      { href: "/clientes", txt: "Clientes", sub: "Historial y WhatsApp" },
      { href: "/agenda", txt: "Agenda", sub: "Faciales" },
      { href: "/piso", txt: "Mis métricas", sub: "Registrar demos" },
      { href: "/checador", txt: "Checador", sub: "Entrada y salida" },
      { href: "/turno", txt: "Cerrar el día", sub: "Conteo y efectivo" },
    ] : [
      { href: "/turno", txt: "Abrir el día", sub: "Conteo y efectivo inicial", principal: true },
      { href: "/checador", txt: "Checador", sub: "Entrada y salida" },
      { href: "/piso", txt: "Mis métricas", sub: "Mi día" },
    ];
    if (rol === "gerente") lista.push({ href: "/autorizaciones", txt: "Autorizaciones", sub: "Precios y reposiciones", aviso: pendAut });
    lista.push({ href: "/mi-stg", txt: "Mi STG", sub: "Mi comisión" });
  } else if (rol === "admin") {
    lista = [
      { href: "/dashboard", txt: "Dashboard", sub: "Venta de hoy, semana y mes", principal: true },
      { href: "/operaciones", txt: "Tablero de Operaciones", sub: "Metas, sucursales y asesores" },
      { href: "/recibos", txt: "Recibos", sub: "Todas las sucursales" },
      { href: "/autorizaciones", txt: "Autorizaciones", sub: "Precios y reposiciones", aviso: pendAut },
      { href: "/ventas", txt: "Ventas", sub: "Detalle y comparativos" },
      { href: "/comisiones", txt: "Comisiones", sub: "Nómina semanal" },
      { href: "/pl", txt: "Estado de resultados", sub: "Utilidad por sucursal" },
      { href: "/inventario", txt: "Inventario", sub: "Piezas por sucursal" },
      { href: "/venta", txt: "Caja", sub: ubicacion ? `Vender en ${ubicacion.nombre}` : "Elige sucursal abajo" },
    ];
  } else if (rol === "operaciones") {
    lista = [
      { href: "/operaciones", txt: "Tablero de Operaciones", sub: "Metas, sucursales y asesores", principal: true },
      { href: "/recibos", txt: "Recibos", sub: "Todas las sucursales" },
      { href: "/autorizaciones", txt: "Autorizaciones", sub: "Precios y reposiciones", aviso: pendAut },
      { href: "/rh", txt: "Asistencia", sub: "Checador del equipo" },
      { href: "/piso/equipo", txt: "Piso del equipo", sub: "Demos y registro" },
      { href: "/seguimiento-recibos", txt: "Seguimiento", sub: "Apartados por cobrar" },
      { href: "/traspasos", txt: "Traspasos", sub: "Mercancía entre sucursales" },
      { href: "/usuarios", txt: "Usuarios", sub: "Altas, bajas y accesos" },
      { href: "/clientes", txt: "Clientes", sub: "Historial y contacto" },
      { href: "/inventario", txt: "Inventario", sub: "Piezas por sucursal" },
      { href: "/metricas", txt: "Métricas", sub: "Resultados del equipo" },
      { href: "/pedidos", txt: "Pedidos de proveedor", sub: "Lo que viene en camino" },
      { href: "/agenda", txt: "Agenda", sub: "Citas de faciales" },
      { href: "/checador", txt: "Checador", sub: "Mi entrada y salida" },
      { href: "/mi-stg", txt: "Mi STG", sub: "Mis ventas y comisiones" },
    ];
  } else if (rol === "rrhh") {
    lista = [
      { href: "/rh", txt: "Asistencia", sub: "Entradas, comidas y salidas", principal: true },
      { href: "/usuarios", txt: "Usuarios", sub: "Altas, bajas y contraseñas" },
      { href: "/checador", txt: "Checador", sub: "Mi entrada y salida" },
    ];
  } else if (rol === "logistica") {
    lista = [
      { href: "/traspasos", txt: "Traspasos", sub: "Mandar mercancía", principal: true },
      { href: "/pedidos", txt: "Pedidos de proveedor", sub: "Recibir lo que llega", aviso: pendPed },
      { href: "/inventario", txt: "Inventario", sub: "Piezas por sucursal" },
      { href: "/proyecciones", txt: "Proyecciones y pedidos", sub: "Qué mandar y qué pedir" },
      { href: "/checador", txt: "Checador", sub: "Mi entrada y salida" },
    ];
  } else if (rol === "cc_gerente" || rol === "cc_asesor") {
    lista = [
      { href: "/crm", txt: "CRM", sub: "Llamadas y seguimiento", principal: true },
      { href: "/clientes", txt: "Clientes", sub: "Historial y WhatsApp" },
      { href: "/seguimiento-recibos", txt: "Recibos", sub: "Todas las sucursales" },
      { href: "/agenda", txt: "Agenda", sub: "Citas de faciales" },
    ];
  }
  const extra = { crm: !!usuario.crm_rol, comisiones: !!usuario.ve_comisiones, pl: !!usuario.ve_pl, asignaMercancia: !!usuario.asigna_mercancia, enSucursal: !!ubicacion, rh: !!usuario.ve_rh, vende: !!usuario.vende_sin_turno };
  lista = lista.filter((a) => a.href.startsWith("/venta?") || puedeEntrar(rol, a.href.split("?")[0], extra));
  if (!lista.length) return null;
  if (compacto) return (
    <div className="flex flex-wrap gap-2">
      {lista.filter((a) => !a.principal).map((a) => (
        <Link key={a.href + a.txt} href={a.href} className="relative rounded-full border border-linea bg-white px-4 py-2 text-sm hover:border-oro">
          {a.txt}{!!a.aviso && <span className="ml-2 rounded-full bg-[#a33a2b] px-1.5 text-xs font-semibold text-white">{a.aviso}</span>}
        </Link>))}
    </div>);

  return (
    <div>
      {porRecibir > 0 && caja && <a href="#por-recibir" className="mb-3 block rounded-2xl bg-oro px-5 py-4 font-medium text-carbon">📦 Te llegó mercancía ({porRecibir}). Recíbela abajo para que cuente en tu inventario.</a>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {lista.map((a) => (
          <Link key={a.href + a.txt} href={a.href}
            className={`relative rounded-2xl p-4 transition active:scale-[.98] ${a.principal ? "col-span-2 bg-carbon text-oro-claro sm:col-span-1" : "border border-linea bg-white hover:border-oro"}`}>
            <div className={`font-serif ${a.principal ? "text-2xl" : "text-xl"}`}>{a.txt}</div>
            {a.sub && <div className={`text-sm ${a.principal ? "text-stone-300" : "text-stone-500"}`}>{a.sub}</div>}
            {!!a.aviso && <span className="absolute right-3 top-3 rounded-full bg-[#a33a2b] px-2 py-0.5 text-xs font-semibold text-white">{a.aviso}</span>}
          </Link>
        ))}
      </div>
    </div>
  );
}
