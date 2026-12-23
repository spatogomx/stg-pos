// Impresión del recibo en la impresora de tickets de esta computadora (Star BSC10, 80 mm, USB).
// Se imprime desde un iframe oculto para no abrir pestañas. Con Chrome en modo --kiosk-printing sale directo, sin ventana.
const CLAVE = "stg_auto_imprimir";
export const autoImprimir = () => { try { return localStorage.getItem(CLAVE) === "1"; } catch { return false; } };
export const setAutoImprimir = (v: boolean) => { try { localStorage.setItem(CLAVE, v ? "1" : "0"); } catch {} };

export function imprimirRecibo(ventaId: number) {
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  f.src = `/recibo/${ventaId}?imprimir=1`;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 60000);
}

// Lista de conteo de inventario de la sucursal, en el mismo orden que la pantalla de apertura
export function imprimirListaConteo(ubicacionId: number) {
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  f.src = `/lista-conteo/${ubicacionId}?imprimir=1`;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 60000);
}
