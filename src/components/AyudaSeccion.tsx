"use client";
import { useEffect, useState } from "react";

// Explicaciones de cada sección para los primeros días del POS.
// Se muestran hasta HASTA y cada quien puede ocultarlas en su computadora.
const HASTA = "2027-02-01";

type Ayuda = { titulo: string; puntos: string[] };
const AYUDAS: Record<string, Ayuda> = {
  "/": { titulo: "Inicio", puntos: [
    "Aquí ves el resumen de la sucursal de esta computadora.",
    "La sucursal se elige una sola vez; cambiarla pide autorización de administración.",
    "Si llega mercancía de bodega, aquí se recibe: cuenta las piezas que llegaron y confirma con tu usuario y contraseña.",
  ] },
  "/turno": { titulo: "Abrir y cerrar el día", puntos: [
    "Al abrir: imprime la lista para contar, cuenta cada producto y anota las piezas. Luego cuenta el efectivo con el que abres.",
    "Si falta algo, explica el faltante antes de abrir. Sin día abierto no se puede cobrar.",
    "Al cerrar: vuelve a contar, cuenta el efectivo y revisa que cuadre con lo que dice el sistema.",
    "Quien abre o cierra confirma con su usuario y contraseña; el movimiento queda a su nombre. Solo asesores y gerentes de la sucursal pueden abrir o cerrar (administración, call center, RH, logística y operaciones no).",
  ] },
  "/venta": { titulo: "Caja", puntos: [
    "Busca el producto por nombre o código, agrégalo y elige al cliente (o regístralo con su teléfono).",
    "Elige siempre al asesor o asesores de la venta; sin asesor no se puede cobrar.",
    "Si el precio está debajo del permitido, el sistema pide autorización del gerente.",
    "Con tarjeta: elige la terminal (Mercado Pago o Zettle) y los meses sin intereses que eligió el cliente, igual que en la terminal.",
    "Facial de cortesía: enciéndelo en el cobro, di cuántos, si es sencillo o doble y la fecha tentativa. Queda en la Agenda para apartar la hora.",
    "Apartado: el cliente deja un anticipo y se pone la fecha límite para liquidar (30 días si no cambias nada). Sale en su ticket.",
    "¿Paga en dólares o euros? Elige \"Efectivo USD\" o \"Efectivo EUR\", captura la cantidad en esa moneda y el sistema la convierte. El cambio se da en pesos; al cerrar el día esos billetes se cuentan aparte.",
  ] },
  "/apartados": { titulo: "Apartados", puntos: [
    "Aquí están los apartados abiertos de la sucursal. Si buscas por teléfono, código o nombre, ves los de toda la empresa.",
    "Para abonar, abre el apartado, escribe el monto y la forma de pago. Cuando se liquida, el producto se entrega.",
    "El producto apartado se queda en la tienda: ya no se puede vender a otra persona, pero sí se cuenta al abrir y al cerrar.",
    "Los que pasaron su fecha límite se marcan como vencidos: llama al cliente para que venga.",
  ] },
  "/agenda": { titulo: "Agenda de faciales", puntos: [
    "Aquí se agendan y consultan las citas de faciales de la sucursal.",
    "«Cortesías por agendar» son los faciales que se regalaron en la caja y todavía no tienen hora: toca Agendar y luego un espacio libre.",
    "Registra cada cita con el teléfono del cliente para que quede en su historial.",
    "Colores: amarillo = sin facialista (la atiende un asesor de isla), beige = VIP, gris = bloqueada.",
    "Solo la encargada de cabinas (Claudia) configura facialista y día de descanso de cada cabina, y bloquea cabinas, en \"Cabinas y bloqueos\".",
  ] },
  "/recibos": { titulo: "Recibos", puntos: [
    "Aquí están los tickets de la sucursal. Ábrelos para reimprimir o mandar la liga al cliente.",
    "Si a una venta le faltó el asesor, aquí se asigna. Cambiar un reparto ya hecho pide contraseña de un gerente.",
  ] },
  "/clientes": { titulo: "Clientes", puntos: [
    "Busca a un cliente por teléfono o nombre para ver sus compras, apartados y faciales.",
    "Cada asesor ve sus clientes; el gerente, los de su sucursal.",
  ] },
  "/piso": { titulo: "Métricas del asesor", puntos: [
    "Registra aquí tus demostraciones, clientes atendidos y faciales del día.",
    "Con eso ves tu avance contra la meta. Regístralo en el momento, no al final del día.",
  ] },
  "/piso/equipo": { titulo: "Piso del equipo", puntos: [
    "Aquí ves los registros de demos, clientes y faciales de todo tu equipo.",
    "Úsalo para ver quién no está registrando y quién va abajo de su meta.",
  ] },
  "/checador": { titulo: "Checador", puntos: [
    "Marca tu entrada, comida y salida con tu usuario y contraseña. La cámara toma una foto al marcar.",
    "Cada quien marca con su propio usuario; marcar por otro está prohibido.",
  ] },
  "/ventas": { titulo: "Ventas", puntos: [
    "Administración ve aquí las ventas de todas las sucursales y su detalle.",
    "Cada asesor ve las suyas en Mi STG, con su propia contraseña.",
  ] },
  "/mi-stg": { titulo: "Mi STG", puntos: [
    "Tu espacio personal: tus ventas, tu comisión, tus números y tus clientes. Nadie más ve lo que ganas.",
    "La primera vez entras con la contraseña temporal y te pide crear la tuya.",
    "Se cierra solo tras unos minutos sin uso. También lo puedes abrir desde tu celular.",
  ] },
  "/inventario": { titulo: "Inventario", puntos: [
    "Aquí ves las piezas de cada producto en la sucursal y en bodega.",
    "Si el número no coincide con lo que tienes en el mueble, avísale a tu gerente: no lo corrijas por tu cuenta.",
  ] },
  "/traspasos": { titulo: "Traspasos", puntos: [
    "Aquí se manda mercancía de bodega a sucursales o entre sucursales.",
    "La sucursal que recibe cuenta lo que llegó; si hay diferencia, se avisa a administración.",
  ] },
  "/proyecciones": { titulo: "Proyecciones y pedidos", puntos: [
    "Aquí ves la rotación de cada producto y cuánto pedir para no quedarte sin mercancía.",
  ] },
  "/autorizaciones": { titulo: "Autorizaciones", puntos: [
    "Aquí llegan las ventas que piden autorización por precio. Revisa y aprueba o rechaza rápido: el cliente está esperando.",
  ] },
  "/dashboard": { titulo: "Dashboard", puntos: ["Venta del día, de la semana y del mes por sucursal."] },
  "/pl": { titulo: "Estado de resultados", puntos: [
    "Utilidad por sucursal: venta menos mercancía, comisiones del banco, comisiones de vendedores, renta, sueldos y gastos.",
    "Los gastos fijos, los gastos del periodo y las tasas de las terminales se editan abajo.",
  ] },
  "/metricas": { titulo: "Métricas", puntos: ["Números de cada asesor: venta, ticket promedio, conversión y avance."] },
  "/facturacion": { titulo: "Facturación", puntos: ["Solicitudes de factura de los clientes y su estatus."] },
  "/comisiones": { titulo: "Comisiones", puntos: ["Cálculo de comisiones por asesor y periodo, según su esquema."] },
  "/aperturas": { titulo: "Aperturas y cierres", puntos: ["Quién abrió y cerró cada sucursal, el efectivo y las diferencias de conteo."] },
  "/crm": { titulo: "el CRM", puntos: [
    "Llamar: dale a “Empezar a llamar” y te sale un cliente a la vez, lo más urgente primero, con su guion y su última compra. Registra cómo terminó la llamada y pasa solo al siguiente.",
    "Arriba ves tus llamadas del día contra la meta de 100.",
    "Resultados y Reporte diario (gerencia): de la llamada a la venta en caja, por persona, cartera y sucursal.",
  ] },
  "/usuarios": { titulo: "Usuarios", puntos: [
    "Aquí se dan de alta los usuarios y se elige su puesto. Cada persona debe tener el suyo.",
    "Los nuevos entran por primera vez a Mi STG para crear su contraseña.",
  ] },
  "/notificaciones": { titulo: "Notificaciones", puntos: ["Avisos del sistema: autorizaciones, diferencias de mercancía y pendientes."] },
};

export default function AyudaSeccion({ path }: { path: string }) {
  const clave = AYUDAS[path] ? path : Object.keys(AYUDAS).filter((k) => k !== "/" && path.startsWith(k + "/")).sort((a, b) => b.length - a.length)[0];
  const ayuda = clave ? AYUDAS[clave] : undefined;
  const [oculta, setOculta] = useState(true);
  useEffect(() => {
    let v = false;
    try { v = localStorage.getItem("ayuda-oculta:" + clave) === "1"; } catch {}
    setOculta(v);
  }, [clave]);
  if (!ayuda || new Date().toISOString().slice(0, 10) >= HASTA || oculta) return null;
  const ocultar = () => { try { localStorage.setItem("ayuda-oculta:" + clave, "1"); } catch {} setOculta(true); };
  return (
    <div className="mb-5 rounded-2xl border border-oro/40 bg-oro/10 p-4 text-sm text-stone-700">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="font-semibold text-carbon">¿Cómo funciona {ayuda.titulo}?</div>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">{ayuda.puntos.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
        <button onClick={ocultar} className="shrink-0 rounded-full border border-oro/50 px-3 py-1 text-xs hover:bg-white">Entendido, ocultar</button>
      </div>
    </div>
  );
}
