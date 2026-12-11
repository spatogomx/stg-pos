export const $ = (n: number | string | null | undefined) =>
  Number(n || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

export const fecha = (s: string) =>
  new Date(s).toLocaleString("es-MX", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" });

export const hoyMX = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

export const METODOS: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta_credito: "Tarjeta crédito",
  tarjeta_debito: "Tarjeta débito",
  transferencia: "Transferencia",
  migracion: "Pagado en MasterPOS",
};

export const errorTexto = (e: unknown) => {
  const m = (e as { message?: string })?.message || String(e);
  return m.replace(/^.*?ERROR:\s*/, "");
};
