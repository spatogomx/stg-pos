import { gunzipSync, gzipSync } from "node:zlib";
import { admin } from "./supabaseAdmin";
import { notificar } from "./push";

// Copia todas las tablas a un archivo privado, lo vuelve a bajar y confirma que está completo y se puede leer.
// Formato: un renglón por registro → {"t":"tabla","r":{...}}
export async function hacerRespaldo() {
  const sb = admin(), hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  const { data: reg, error: e0 } = await sb.from("respaldos").insert({}).select("id").single();
  if (e0) return { ok: false, error: e0.message };
  try {
    const { data: tablas, error } = await sb.rpc("respaldo_tablas");
    if (error) throw new Error(error.message);
    const lista = tablas as { tabla: string; renglones: number }[], partes: Buffer[] = [], cuenta: Record<string, number> = {};
    for (const { tabla, renglones } of lista) {
      cuenta[tabla] = 0;
      for (let desde = 0, tam = 5000; ; desde += tam) {
        const { data, error } = await sb.rpc("respaldo_pagina", { p_tabla: tabla, p_desde: desde, p_limite: tam });
        if (error) throw new Error(`${tabla}: ${error.message}`);
        const filas = data as unknown[];
        if (filas.length) partes.push(gzipSync(filas.map((r) => JSON.stringify({ t: tabla, r })).join("\n") + "\n"));   // gzip permite juntar partes
        cuenta[tabla] += filas.length;
        if (filas.length < tam) break;
      }
      if (cuenta[tabla] < renglones) throw new Error(`${tabla}: se copiaron ${cuenta[tabla]} de ${renglones}`);
    }
    const archivo = `stg-pos-${hoy}-${reg.id}.ndjson.gz`, cuerpo = Buffer.concat(partes);
    const sub = await sb.storage.from("respaldos").upload(archivo, cuerpo, { contentType: "application/gzip" });
    if (sub.error) throw new Error("No se pudo guardar: " + sub.error.message);

    // Comprobación: se baja de nuevo y se leen todos los renglones
    const baj = await sb.storage.from("respaldos").download(archivo);
    if (baj.error) throw new Error("No se pudo volver a leer: " + baj.error.message);
    const leido: Record<string, number> = {}, datos = gunzipSync(Buffer.from(await baj.data.arrayBuffer()));
    for (let i = 0, f; (f = datos.indexOf(10, i)) !== -1; i = f + 1) { const { t } = JSON.parse(datos.toString("utf8", i, f)) as { t: string }; leido[t] = (leido[t] || 0) + 1; }
    const mal = lista.find(({ tabla }) => (leido[tabla] || 0) !== cuenta[tabla]);
    if (mal) throw new Error(`El archivo no coincide en ${mal.tabla}`);

    const renglones = Object.values(cuenta).reduce((a, b) => a + b, 0);
    const fin = await sb.from("respaldos").update({ fin: new Date().toISOString(), estatus: "comprobado", archivo, bytes: cuerpo.length, tablas: lista.length, renglones, detalle: cuenta }).eq("id", reg.id);
    if (fin.error) throw new Error(fin.error.message);

    // Se conservan los últimos 14 y el primero de cada mes
    const { data: viejos } = await sb.from("respaldos").select("id,archivo").eq("estatus", "comprobado").not("archivo", "is", null).order("inicio", { ascending: false }).limit(400);
    const borrar = (viejos || []).slice(14).filter((v) => v.archivo && !/-01-\d+\.ndjson/.test(v.archivo));
    if (borrar.length) {
      const q = await sb.storage.from("respaldos").remove(borrar.map((v) => v.archivo as string));
      if (!q.error) await sb.from("respaldos").update({ archivo: null }).in("id", borrar.map((v) => v.id));
    }
    return { ok: true, archivo, renglones, bytes: cuerpo.length };
  } catch (e) {
    const error = (e as Error).message;
    await sb.from("respaldos").update({ fin: new Date().toISOString(), estatus: "fallo", error }).eq("id", reg.id);
    await notificar("respaldo_fallo", String(reg.id), { titulo: "⚠️ Falló el respaldo de STG POS", cuerpo: error.slice(0, 180), url: "/sistema" });
    return { ok: false, error };
  }
}
