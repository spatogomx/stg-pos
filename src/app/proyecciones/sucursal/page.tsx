/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@supabase/supabase-js';
import { leer, num, dinero } from '../../../lib/inventario/db';
import { verCostos } from '../../../lib/inventario/acceso';
import { Kpi, Etiqueta } from '../componentes';
import Editable from './Editable';
import Piezas from './Piezas';

// Revisión de mercancía por sucursal: lo que cada sucursal debe contar, con su mínimo y máximo
// proyectados (de la venta real) y su valor. Costos solo para administración (Tom y Yuval).
function pub() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
}
async function todo(armar: (desde: number) => any): Promise<any[]> {
  const filas: any[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data } = await armar(desde);
    filas.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return filas;
}

export default async function MercanciaSucursal({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const costos = await verCostos();
  const sb = pub();
  const { data: ubics } = await sb.from('ubicaciones').select('id,nombre,tipo').eq('activa', true).order('nombre');
  const ub = (ubics || []).find((u: any) => String(u.id) === sp.u) || (ubics || []).find((u: any) => u.tipo !== 'bodega');
  if (!ub) return <p className="nota">No hay sucursales.</p>;

  const inv = await todo((d) => sb.from('inventario').select('producto_id,cantidad,minimo,maximo').eq('ubicacion_id', ub.id).range(d, d + 999));
  const ids = inv.map((i) => i.producto_id);
  const prods = ids.length ? await todo((d) => sb.from('productos').select('id,sku,nombre,proveedor,costo,precio_minimo,precio_lista,activo,es_paquete,es_servicio').in('id', ids).range(d, d + 999)) : [];
  const { data: excl } = await sb.from('producto_excluido').select('producto_id').eq('ubicacion_id', ub.id);
  const quitados = new Set((excl || []).map((x: any) => x.producto_id));
  const porId = new Map(prods.map((p: any) => [p.id, p]));

  let det: any[] = [], par: any = null;
  try {
    det = await leer('v_detalle_sku_sucursal', (q) => q.eq('sucursal', ub.nombre).limit(5000));
    par = (await leer('parametros', (q) => q.limit(1)))[0];
  } catch { /* el modelo de proyecciones no está disponible: se muestra sin proyectado */ }
  const semMin = Number(par?.umbral_riesgo_sem ?? 4), semMax = Number(par?.cobertura_objetivo_sem ?? 8);
  const porSku = new Map(det.map((d: any) => [d.sku, d]));

  const marcas = Array.from(new Set(prods.map((p: any) => p.proveedor || 'Sin marca'))).sort();
  const q = (sp.buscar || '').toLowerCase();
  const filas = inv
    .map((i) => ({ i, p: porId.get(i.producto_id) as any }))
    .filter(({ p }) => p && p.activo && !p.es_paquete && !p.es_servicio)
    .filter(({ p }) => !sp.marca || (p.proveedor || 'Sin marca') === sp.marca)
    .filter(({ p }) => !q || p.nombre.toLowerCase().includes(q) || p.sku.includes(q))
    .map(({ i, p }) => {
      const d = porSku.get(p.sku);
      const sem = d ? Number(d.demanda_semanal) : 0;
      const piezas = Number(i.cantidad);
      const minProy = sem > 0 ? Math.ceil(sem * semMin) : 0;
      const maxProy = sem > 0 ? Math.ceil(sem * semMax) : 0;
      const minMan = Number(i.minimo) || 0, maxMan = Number(i.maximo) || 0;
      const min = minMan || minProy, max = maxMan || maxProy;
      return {
        id: p.id, minProy, maxProy, minMan, maxMan,
        sku: p.sku, nombre: p.nombre, marca: p.proveedor || 'Sin marca', piezas, sem, min, max,
        faltan: Math.max(0, min - piezas), sobran: max > 0 ? Math.max(0, piezas - max) : 0,
        cobertura: sem > 0 ? piezas / sem : null, estatus: quitados.has(p.id) ? 'Por regresar a bodega' : d?.estatus ?? 'Sin venta',
        costo: Number(p.costo), pmin: Number(p.precio_minimo), plista: Number(p.precio_lista),
      };
    })
    .filter((f) => !sp.estado || (sp.estado === 'faltan' ? f.faltan > 0 : sp.estado === 'sobran' ? f.sobran > 0 : sp.estado === 'cero' ? f.piezas <= 0 : true))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));

  const suma = (fn: (f: any) => number) => filas.reduce((s, f) => s + fn(f), 0);
  const piezas = suma((f) => Math.max(0, f.piezas));
  const vCosto = suma((f) => Math.max(0, f.piezas) * f.costo);
  const vMin = suma((f) => Math.max(0, f.piezas) * f.pmin);
  const vLista = suma((f) => Math.max(0, f.piezas) * f.plista);
  const faltan = suma((f) => f.faltan);
  const conFalta = filas.filter((f) => f.faltan > 0).length;
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b - 1) * 100).toLocaleString('es-MX')}%` : '—');

  return (
    <>
      <h2>Mercancía por sucursal</h2>
      <p className="nota">
        Lo que cada sucursal debe contar, con lo que tiene hoy y lo que debería tener según su venta real.
        Mínimo = {semMin} semanas de venta; máximo = {semMax} semanas (se cambian en Parámetros).
        El mínimo y el máximo se pueden fijar a mano por producto: escribe el número y se guarda solo. En gris = proyectado; en negritas = fijado a mano. Bórralo para volver al proyectado.
        {costos ? ' Las piezas también se pueden corregir: cambia el número, escribe el motivo y Guardar. Queda como ajuste manual con tu nombre en la bitácora.' : ''}
        {costos ? '' : ' Los costos solo los ve administración.'}
      </p>
      <form className="filtros">
        <label>Sucursal
          <select name="u" defaultValue={String(ub.id)}>
            {(ubics || []).map((u: any) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select></label>
        <label>Marca
          <select name="marca" defaultValue={sp.marca ?? ''}>
            <option value="">Todas</option>{marcas.map((m) => <option key={m} value={m}>{m}</option>)}
          </select></label>
        <label>Mostrar
          <select name="estado" defaultValue={sp.estado ?? ''}>
            <option value="">Todo</option><option value="faltan">Debajo del mínimo</option>
            <option value="sobran">Arriba del máximo</option><option value="cero">Sin piezas</option>
          </select></label>
        <label>Buscar<input name="buscar" defaultValue={sp.buscar ?? ''} placeholder="Producto o SKU" /></label>
        <button type="submit">Ver</button>
      </form>

      <div className="kpis">
        <Kpi titulo="Productos que cuenta" valor={num(filas.length)} />
        <Kpi titulo="Piezas" valor={num(piezas)} />
        {costos && <Kpi titulo="Valor a costo" valor={dinero(vCosto)} />}
        <Kpi titulo="Valor a precio mínimo" valor={dinero(vMin)} />
        <Kpi titulo="Valor a precio de lista" valor={dinero(vLista)} />
        {costos && <Kpi titulo="Margen sobre costo (mín / lista)" valor={`${pct(vMin, vCosto)} / ${pct(vLista, vCosto)}`} />}
        <Kpi titulo="Debajo del mínimo" valor={`${num(conFalta)} prod · ${num(faltan)} pzas`} />
      </div>

      <h2>{ub.nombre} · {num(filas.length)} productos</h2>
      {filas.length === 0 ? <p className="nota">Sin productos con estos filtros.</p> : (
        <div className="tabla">
          <table>
            <thead><tr>
              <th>Producto</th><th>SKU</th><th>Marca</th><th className="n">Piezas</th><th className="n">Venta / sem</th>
              <th className="n">Mínimo</th><th className="n">Máximo</th><th className="n">Faltan</th><th className="n">Semanas</th><th>Estatus</th>
              {costos && <><th className="n">Costo</th><th className="n">Valor costo</th></>}
              <th className="n">Precio mín.</th><th className="n">Precio lista</th>
            </tr></thead>
            <tbody>{filas.map((f) => (
              <tr key={f.sku + f.nombre}>
                <td>{f.nombre}</td><td>{f.sku}</td><td>{f.marca}</td>
                <td className="n" style={f.piezas < 0 ? { color: 'var(--rojo)' } : undefined}>{costos ? <Piezas key={`p${ub.id}-${f.id}`} ubicacion={ub.id} producto={f.id} piezas={f.piezas} /> : num(f.piezas)}</td>
                <td className="n">{f.sem ? num(f.sem, 2) : '—'}</td>
                <td className="n"><Editable key={`n${ub.id}-${f.id}`} ubicacion={ub.id} producto={f.id} campo="minimo" manual={f.minMan} proyectado={f.minProy} /></td>
                <td className="n"><Editable key={`x${ub.id}-${f.id}`} ubicacion={ub.id} producto={f.id} campo="maximo" manual={f.maxMan} proyectado={f.maxProy} /></td>
                <td className="n" style={f.faltan ? { color: 'var(--rojo)', fontWeight: 600 } : undefined}>{f.faltan || '—'}</td>
                <td className="n">{f.cobertura === null ? '—' : num(f.cobertura, 1)}</td>
                <td><Etiqueta texto={f.estatus} /></td>
                {costos && <><td className="n">{dinero(f.costo)}</td><td className="n">{dinero(Math.max(0, f.piezas) * f.costo)}</td></>}
                <td className="n">{dinero(f.pmin)}</td><td className="n">{dinero(f.plista)}</td>
              </tr>))}
            </tbody>
          </table>
        </div>)}
    </>
  );
}
