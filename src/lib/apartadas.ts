import { supabase } from "./supabase";

// Piezas apartadas que siguen en la tienda. Ya no se pueden vender, pero sí deben aparecer al contar.
export async function piezasApartadas(ubicacionId: number | string): Promise<Record<number, number>> {
  const { data } = await supabase.rpc("piezas_apartadas", { p_ubic: Number(ubicacionId) });
  return Object.fromEntries(((data as { producto_id: number; piezas: number }[] | null) || []).map((a) => [a.producto_id, a.piezas]));
}
