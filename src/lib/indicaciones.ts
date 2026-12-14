import { supabase } from "./supabase";

// Arma el mensaje con las indicaciones de uso de lo que compró el cliente.
// Si un paquete no tiene indicaciones propias, usa las de los productos que lo forman.
export async function mensajeIndicaciones(cliente: string, productoIds: number[]) {
  const ids = [...new Set(productoIds)];
  const { data: ps } = await supabase.from("productos").select("id,nombre,modo_uso,es_paquete").in("id", ids);
  const { data: comps } = await supabase.from("paquete_componentes").select("paquete_id,productos(id,nombre,modo_uso)").in("paquete_id", ids);
  const vistos = new Set<number>();
  const bloques: string[] = [];
  const agregar = (p: { id: number; nombre: string; modo_uso: string | null }) => {
    if (vistos.has(p.id) || !p.modo_uso?.trim()) return;
    vistos.add(p.id);
    bloques.push(`*${p.nombre.replace(/^[A-Z]{1,4} - /, "")}*\n${p.modo_uso.trim()}`);
  };
  for (const p of ps || []) {
    if (p.es_paquete && !p.modo_uso?.trim()) {
      (comps || []).filter((c) => c.paquete_id === p.id).forEach((c) => agregar(c.productos as unknown as { id: number; nombre: string; modo_uso: string | null }));
    } else agregar(p);
  }
  if (bloques.length === 0) return null;
  const nombre = cliente.split(" ")[0];
  return `Hola ${nombre}, gracias por tu compra en Spa To Go ✨\n\nTe compartimos cómo usar tus productos para que veas los mejores resultados:\n\n${bloques.join("\n\n")}\n\nCualquier duda, aquí estamos. 💛`;
}
