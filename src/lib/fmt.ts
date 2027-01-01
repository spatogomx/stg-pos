export const $ = (n: number | string | null | undefined) =>
  Number(n || 0).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

export const fecha = (s: string) =>
  new Date(s).toLocaleString("es-MX", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" });

export const hoyMX = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

// Netpay (terminal del banco) desactivada por ahora: para volverla a usar, agrégala aquí
export const TERMINALES: Record<string, string> = { mercadopago: "Mercado Pago", zettle: "Zettle" };
export const plazosDe = (t: string) => (t === "zettle" ? [0, 3, 6, 9, 12] : t === "mercadopago" ? [0, 3, 6, 9, 12, 18, 24] : [0, 3, 6, 9, 12, 18]);
export const terminalGuardada = () => { try { const t = localStorage.getItem("stg_terminal") || ""; return t in TERMINALES ? t : ""; } catch { return ""; } };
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

// Lo que se teclea en un monto: acepta "1,000" o "$1,000" y se queda con 1000
export const soloMonto = (s: string) => s.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");

export const errorTexto = (e: unknown) => {
  const m = (e as { message?: string })?.message || String(e);
  return m.replace(/^.*?ERROR:\s*/, "");
};

// Clave única para que un cobro repetido (doble clic o se cortó el internet) no se registre dos veces
export const nuevaClave = () => {
  try { return crypto.randomUUID(); } catch { return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`; }
};
