import Link from 'next/link';
import { tieneAcceso } from '../../lib/inventario/acceso';
import Activar from './Activar';
import './inventario.css';

export const dynamic = 'force-dynamic';

const secciones = [
  ['/proyecciones', 'Resumen'],
  ['/proyecciones/sucursal', 'Mercancía por sucursal'],
  ['/proyecciones/detalle', 'SKU por sucursal'],
  ['/proyecciones/pedidos', 'Pedidos'],
  ['/proyecciones/rotacion', 'Rotación y traspasos'],
  ['/proyecciones/proyeccion', 'Proyección'],
  ['/proyecciones/metas', 'Metas'],
  ['/proyecciones/cuadre', '¿Todo cuadra?'],
  ['/proyecciones/parametros', 'Parámetros'],
] as const;

export default async function LayoutProyecciones({ children }: { children: React.ReactNode }) {
  if (!(await tieneAcceso())) return <Activar />;
  return (
    <div className="inv">
      <header>
        <h1>Proyecciones, inventario y pedidos</h1>
        <nav>
          {secciones.map(([href, nombre]) => (
            <Link key={href} href={href}>{nombre}</Link>
          ))}
        </nav>
      </header>
      <main>{children}</main>
    </div>
  );
}
