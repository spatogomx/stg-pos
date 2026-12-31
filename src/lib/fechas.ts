// Fechas AAAA-MM-DD sin que la zona horaria las recorra un día
const de = (d: string) => new Date(d.slice(0, 10) + "T12:00:00");
export const fechaCorta = (d: string) => de(d).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "2-digit" });
export const fechaDia = (d: string) => de(d).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
export const sumarDias = (d: string, n: number) => { const x = de(d); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA"); };
