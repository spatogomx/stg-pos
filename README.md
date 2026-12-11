# STG POS · Caja de Spa To Go

App propia de punto de venta (reemplazo de MasterPOS). Next.js + Supabase, desplegada en Vercel.

## Qué hace (v1)
- Abrir día con conteo de efectivo en pesos; cerrar día con arqueo obligatorio y diferencia.
- Venta con precio editable entre mínimo y lista, venta compartida por %, cliente, pagos mixtos.
- Apartados con anticipo mínimo configurable (1%), abonos y liquidación; búsqueda por código, nombre o teléfono.
- Inventario por sucursal y bodega: existencias, mermas/testers, traspasos con recepción.
- Comisiones con las escalas reales (islas diario, tienda semanal, especiales, híbrido ÷1.08) y apoyo a nuevos.
- Importación de datos de MasterPOS (productos, inventario, asesores, clientes, apartados).

## Instalación
1. Supabase → SQL Editor → pegar y correr `supabase/schema.sql` (una sola vez).
2. Supabase → Authentication → Add user: `tom@stg-pos.local` con contraseña y "Auto Confirm". Se liga solo al usuario admin `tom`.
3. Vercel → importar este repositorio y agregar variables de entorno:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (solo para crear accesos de asesores; nunca se expone al navegador)
4. Entrar con usuario `tom` → Administración → Importar de MasterPOS.

Los usuarios entran con su nombre de usuario; internamente su correo es `<usuario>@stg-pos.local`.
