"use client";
import { ReactNode } from "react";

export const Btn = ({ children, onClick, tipo = "primario", disabled, className = "", type = "button" }:
  { children: ReactNode; onClick?: () => void; tipo?: "primario" | "secundario" | "peligro"; disabled?: boolean; className?: string; type?: "button" | "submit" }) => {
  const estilos = {
    primario: "bg-carbon text-oro-claro hover:bg-black tracking-wide",
    secundario: "bg-white border border-linea text-carbon hover:border-oro",
    peligro: "bg-[#7a2e22] text-white hover:bg-[#62241a]",
  }[tipo];
  return (
    <button type={type} disabled={disabled} onClick={onClick}
      className={`rounded-xl px-5 py-2.5 font-medium transition disabled:opacity-35 ${estilos} ${className}`}>{children}</button>
  );
};

export const Campo = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-sm">
    <span className="mb-1 block text-xs font-medium uppercase tracking-wider text-stone-500">{label}</span>
    {children}
  </label>
);

export const inputBase = "rounded-xl border border-linea bg-white px-3 py-2.5";
export const inputCls = "w-full " + inputBase;

export const Tarjeta = ({ titulo, children, accion }: { titulo?: string; children: ReactNode; accion?: ReactNode }) => (
  <section className="rounded-2xl border border-linea bg-white p-5 shadow-[0_1px_2px_rgba(28,26,23,0.04),0_8px_24px_-12px_rgba(28,26,23,0.08)]">
    {(titulo || accion) && (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-crema pb-3">
        {titulo && <h2 className="text-2xl font-semibold text-carbon">{titulo}</h2>}
        {accion}
      </div>
    )}
    {children}
  </section>
);

export const Aviso = ({ tipo, children }: { tipo: "error" | "ok" | "info"; children: ReactNode }) => {
  const c = { error: "bg-[#fbeeea] text-[#7a2e22] border-[#ecc9bf]", ok: "bg-[#f3efe3] text-[#5a4a22] border-oro-claro", info: "bg-crema text-carbon border-linea" }[tipo];
  return <div className={`rounded-xl border px-4 py-2.5 text-sm ${c}`}>{children}</div>;
};
