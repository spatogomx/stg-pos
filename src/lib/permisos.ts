// Roles y a qué partes de la app entra cada uno
export type Rol = "asesor" | "gerente" | "admin" | "rrhh" | "logistica" | "cc_asesor" | "cc_gerente" | "operaciones";

export const ROLES: Record<Rol, string> = {
  admin: "Administración (Tom y Yuval)",
  gerente: "Gerente",
  asesor: "Asesor",
  rrhh: "RRHH",
  logistica: "Logística",
  cc_asesor: "Asesor call center",
  cc_gerente: "Gerente call center",
  operaciones: "Operaciones",
};

// Roles que trabajan en el punto de venta
const VENTA: Rol[] = ["asesor", "gerente", "admin"];
const VEN_SUCURSAL: Rol[] = [...VENTA, "rrhh", "operaciones"];
const CC: Rol[] = ["cc_asesor", "cc_gerente"];

// Ruta → roles que entran. Lo que no aparece aquí lo ve cualquiera con sesión.
export const RUTAS: Record<string, Rol[]> = {
  "/venta": VENTA,
  "/turno": [...VENTA, "operaciones"],
  "/reporte-dia": [...VENTA, "operaciones"],
  "/apartados": VEN_SUCURSAL,
  "/recibos": VEN_SUCURSAL,
  "/agenda": [...VEN_SUCURSAL, ...CC],
  "/clientes": [...VEN_SUCURSAL, ...CC],
  "/piso/equipo": ["admin", "gerente", "rrhh", "operaciones"],
  "/piso": [...VEN_SUCURSAL],
  "/checador": [...VEN_SUCURSAL, "logistica"],
  "/videos": VENTA,
  "/inventario": [...VEN_SUCURSAL, "logistica"],
  "/traspasos": ["admin", "gerente", "operaciones", "logistica"],
  "/proyecciones": ["admin", "logistica"],
  "/pedidos": ["admin", "logistica", "operaciones"],
  "/autorizaciones": ["admin", "gerente", "operaciones"],
  "/notificaciones": ["admin", "gerente", "operaciones"],
  "/dashboard": ["admin"],
  "/rh": ["admin", "rrhh", "operaciones"],
  "/metricas": ["admin", "operaciones"],
  "/ventas": ["admin", "asesor", "gerente"],
  "/facturacion": ["admin"],
  "/aperturas": ["admin"],
  "/admin": ["admin"],
  "/sistema": ["admin"],
  "/resumen": ["admin"],
  "/control": ["admin"],
  "/retiros": ["admin"],
  "/usuarios": ["admin", "rrhh", "operaciones"],
  "/crm": ["admin", ...CC],
  "/operaciones": ["admin", "operaciones"],
  "/seguimiento-recibos": ["admin", "operaciones", "cc_gerente", "cc_asesor"],
};

// Logística solo entra a la parte de sucursal desde una computadora de sucursal
const SOLO_EN_SUCURSAL = ["/", "/checador"];

export const rutaDe = (path: string) => Object.keys(RUTAS).filter((r) => path === r || path.startsWith(r + "/")).sort((a, b) => b.length - a.length)[0];

export function puedeEntrar(rol: string, path: string, extra: { crm?: boolean; comisiones?: boolean; pl?: boolean; asignaMercancia?: boolean; enSucursal?: boolean; rh?: boolean; vende?: boolean } = {}) {
  if (path.startsWith("/rh") && extra.rh) return true;
  if ((path === "/venta" || path === "/apartados") && extra.vende) return true;
  if (path.startsWith("/comisiones")) return rol === "admin" || !!extra.comisiones;
  if (path.startsWith("/pl")) return !!extra.pl;
  if (path.startsWith("/crm") && extra.crm) return true;
  if (path.startsWith("/traspasos") && extra.asignaMercancia) return true;
  if (rol === "logistica" && SOLO_EN_SUCURSAL.includes(path)) return !!extra.enSucursal;
  if (path === "/") return !CC.includes(rol as Rol);
  const r = rutaDe(path);
  return !r || RUTAS[r].includes(rol as Rol);
}

// Página de inicio de cada rol
export const inicioDe = (rol: string, enSucursal: boolean) =>
  CC.includes(rol as Rol) ? "/crm" : rol === "logistica" && !enSucursal ? "/inventario" : "/";

// No necesitan abrir el día para consultar
export const sinAbrirDia = (rol: string) => ["admin", "rrhh", "operaciones", "cc_asesor", "cc_gerente", "logistica"].includes(rol);
// No tienen que identificarse con contraseña en Apartados / Clientes / Métricas (usan su propio equipo)
export const sinIdentificarse = (rol: string) => ["admin", "rrhh", "operaciones", "cc_asesor", "cc_gerente"].includes(rol);
// Trato de gerente dentro de la sucursal (ve a su equipo, corrige asistencias, etc.)
export const esGerenteRol = (rol: string) => ["admin", "gerente", "operaciones", "cc_gerente"].includes(rol);
// Ven la cartera completa de clientes
export const veTodosLosClientes = (rol: string) => ["admin", "operaciones", "cc_asesor", "cc_gerente"].includes(rol);
