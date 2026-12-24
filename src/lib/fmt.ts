export const $ = (n: number | string | null | undefined) =>
  Number(n || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

export const fecha = (s: string) =>
  new Date(s).toLocaleString("es-MX", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" });

export const hoyMX = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

export const TERMINALES: Record<string, string> = { netpay: "Terminal banco (Netpay)", zettle: "Zettle", mercadopago: "Mercado Pago" };
export const plazosDe = (t: string) => (t === "zettle" ? [0, 3, 6, 9, 12] : [0, 3, 6, 9, 12, 18]);
export const terminalGuardada = () => { try { return localStorage.getItem("stg_terminal") || ""; } catch { return ""; } };
export const guardarTerminal = (t: string) => { try { localStorage.setItem("stg_terminal", t); } catch { /* */ } };
export const masDias = (n: number) => { const d = new Date(hoyMX() + "T12:00:00"); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
export const diaLargo = (s: string) => new Date(s.slice(0, 10) + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });

export const METODOS: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta_credito: "Tarjeta crédito",
  tarjeta_debito: "Tarjeta débito",
  transferencia: "Transferencia",
  migracion: "Histórico MasterPOS",
};

export const errorTexto = (e: unknown) => {
  const m = (e as { message?: string })?.message || String(e);
  return m.replace(/^.*?ERROR:\s*/, "");
};
