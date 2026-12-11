"use client";
import { ReactNode } from "react";

export const Btn = ({ children, onClick, tipo = "primario", disabled, className = "", type = "button" }:
  { children: ReactNode; onClick?: () => void; tipo?: "primario" | "secundario" | "peligro"; disabled?: boolean; className?: string; type?: "button" | "submit" }) => {
  const estilos = {
    primario: "bg-teal-700 text-white hover:bg-teal-800",
    secundario: "bg-white border border-stone-300 text-stone-800 hover:bg-stone-50",
    peligro: "bg-red-600 text-white hover:bg-red-700",
  }[tipo];
  return (
    <button type={type} disabled={disabled} onClick={onClick}
      className={`rounded-lg px-4 py-2 font-medium disabled:opacity-40 ${estilos} ${className}`}>{children}</button>
  );
};

export const Campo = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-sm">
    <span className="mb-1 block font-medium text-stone-600">{label}</span>
    {children}
  </label>
);

export const inputCls = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:border-teal-600 focus:outline-none";

export const Tarjeta = ({ titulo, children, accion }: { titulo?: string; children: ReactNode; accion?: ReactNode }) => (
  <section className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
    {(titulo || accion) && (
      <div className="mb-3 flex items-center justify-between">
        {titulo && <h2 className="text-lg font-semibold text-stone-800">{titulo}</h2>}
        {accion}
      </div>
    )}
    {children}
  </section>
);

export const Aviso = ({ tipo, children }: { tipo: "error" | "ok" | "info"; children: ReactNode }) => {
  const c = { error: "bg-red-50 text-red-800 border-red-200", ok: "bg-emerald-50 text-emerald-800 border-emerald-200", info: "bg-amber-50 text-amber-900 border-amber-200" }[tipo];
  return <div className={`rounded-lg border px-3 py-2 text-sm ${c}`}>{children}</div>;
};
