import { supabase } from "@/lib/supabase";

// El costo de los productos solo lo puede leer administración (Tom y Yuval), vía esta función
export async function costosProductos(): Promise<Map<number, number>> {
  const { data, error } = await supabase.rpc("costos_productos");
  if (error || !data) return new Map();
  return new Map((data as { id: number; costo: number }[]).map((r) => [r.id, Number(r.costo)]));
}
// Columnas de productos que se pueden leer sin ser administración
export const COLS_PRODUCTO = "id,sku,nombre,proveedor,precio_minimo,precio_lista,activo,imagen_url,lleva_tester,modo_uso,nota,es_paquete,es_servicio,categoria";
