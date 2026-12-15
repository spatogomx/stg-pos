/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { admin } from "@/lib/server/supabaseAdmin";
import { db } from "@/lib/inventario/db";

export const dynamic = "force-dynamic";

// Sugerido de traspaso con el modelo de proyecciones: de bodega = resurtido; entre sucursales = mover lo que no rota
export async function GET(req: Request) {
  const token = req.headers.get("authorization")?.replace("Bearer ", "") || "";
  const sb = admin();
  const { data: a } = await sb.auth.getUser(token);
  if (!a.user) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const { data: u } = await sb.from("usuarios").select("rol,asigna_mercancia").eq("auth_id", a.user.id).maybeSingle();
  if (!u || (u.rol === "asesor" && !u.asigna_mercancia)) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const qs = new URL(req.url).searchParams;
  const origenId = Number(qs.get("origen")), destinoId = Number(qs.get("destino"));
  const { data: ubs } = await sb.from("ubicaciones").select("id,nombre,tipo").in("id", [origenId, destinoId]);
  const o = ubs?.find((x) => x.id === origenId), d = ubs?.find((x) => x.id === destinoId);
  if (!o || !d) return NextResponse.json({ error: "Sucursal no encontrada" }, { status: 400 });
  const nombreModelo = (x: { nombre: string; tipo: string }) => (x.tipo === "bodega" && /franquicia/i.test(x.nombre) ? "Bodega para franquicias" : x.tipo === "bodega" ? "Storage" : x.nombre);

  let filas: { sku: string; cantidad: number; motivo: string }[] = [];
  try {
    if (o.tipo === "bodega") {
      const [{ data: det, error: e1 }, { data: par }] = await Promise.all([
        db().from("v_detalle_sku_sucursal").select("sku,demanda_semanal,stock_piso,estatus").eq("sucursal", nombreModelo(d)),
        db().from("parametros").select("surtido_max_sem").single(),
      ]);
      if (e1) throw e1;
      const sem = Number(par?.surtido_max_sem ?? 2.9);
      filas = (det || []).map((r: any) => ({ sku: r.sku, cantidad: Math.ceil(Number(r.demanda_semanal) * sem) - Number(r.stock_piso), motivo: `${r.estatus} · vende ${Number(r.demanda_semanal).toFixed(1)}/sem, hay ${r.stock_piso}` }))
        .filter((r) => r.cantidad > 0);
    } else {
      const { data: tr, error } = await db().from("v_traspasos_sugeridos").select("sku,piezas_a_mover,stock_origen,demanda_destino")
        .eq("de_sucursal", nombreModelo(o)).eq("a_sucursal", nombreModelo(d));
      if (error) throw error;
      filas = (tr || []).map((r: any) => ({ sku: r.sku, cantidad: Number(r.piezas_a_mover), motivo: `No rota aquí; allá vende ${Number(r.demanda_destino).toFixed(1)}/sem` }));
    }
  } catch (e) {
    return NextResponse.json({ error: "Las proyecciones no respondieron: " + (e as Error).message }, { status: 500 });
  }
  if (!filas.length) return NextResponse.json({ items: [] });
  const skus = filas.map((f) => f.sku);
  const { data: prods } = await sb.from("productos").select("id,nombre,sku").in("sku", skus).eq("activo", true);
  const { data: inv } = await sb.from("inventario").select("producto_id,cantidad").eq("ubicacion_id", origenId);
  const disp = new Map((inv || []).map((i) => [i.producto_id, Number(i.cantidad)]));
  const items = filas.flatMap((f) => {
    const p = prods?.find((x) => x.sku === f.sku || x.sku.padStart(8, "0") === f.sku);
    if (!p) return [];
    const cantidad = Math.min(f.cantidad, disp.get(p.id) ?? 0);
    return cantidad > 0 ? [{ producto_id: p.id, nombre: p.nombre, cantidad, motivo: f.motivo + (cantidad < f.cantidad ? ` (pedía ${f.cantidad}, solo hay ${cantidad})` : "") }] : [];
  });
  return NextResponse.json({ items });
}
