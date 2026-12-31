# STG POS — Resumen para continuar en Claude Code (30-dic-2026, 23:45)

## Qué es
POS propio de Spa To Go que **sustituye a MasterPOS a partir del 1-ene-2027** (MasterPOS no se renueva).
- Repo `spatogomx/stg-pos` (privado). Next.js 15.5 App Router + TS + Tailwind v4 + supabase-js.
- Supabase proyecto `hwxkqvydxbfurymqpwzx` (RPCs security definer + RLS, pg_cron + pg_net).
- Vercel: https://stg-pos.vercel.app (deploy automático al hacer push a `main`).
- Piloto desde 28-dic en STG Satélite, Tepeyac y Delta.
- **Etapa 1 (1-ene):** caja, apartados, recibos, inventario, traspasos, pedidos de proveedor, aperturas/cierres, comisiones.
- **Etapa 2 (después):** piso/métricas del asesor y CRM (reemplazo de GoNovaFlow). Los asesores NO usan GoNovaFlow por ahora.

## Reglas de trabajo con Tom
- Todo en español. Tom no es técnico: "a prueba de errores", todo a 1–2 clics.
- Cuando haya SQL que correr: pegar el SQL completo en un bloque de código; Tom lo corre en Supabase → SQL Editor (solo muestra el último resultado: juntar salidas en un solo SELECT).
- Llaves de Supabase solo en variables de Vercel; VAPID y `cron_token` en `app_secretos`. Nunca en el chat.
- Privacidad: nadie ve lo que gana otro; costos solo admin (Tom y Yuval); el recibo público `/r/[token]` no muestra costos ni ids.
- Borrar datos: mostrar la lista y pedir confirmación antes.
- Patrón para parchar funciones de BD: `pg_get_functiondef` + `replace()` + `execute`, con `raise` si no cambió y salto si ya estaba aplicado.
- Build local: `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=x npm run build`.
- Pruebas de BD con PGlite (cadena de migraciones + casos), antes de mandar SQL a Tom.

## Roles
asesor, gerente, admin (Tom, Yuval), rrhh, logistica (Gus, `asigna_mercancia`), cc_asesor (Ivonne), cc_gerente (Sandra), operaciones (Joseph).
`usuarios.vende_sin_turno` = Tom, Yuval y Joseph venden en cualquier sucursal sin abrir día. Solo asesores y gerentes abren/cierran día.

## Migraciones (carpeta `supabase/`)
- Confirmadas por Tom: 59, 68 ("ya corrí"). 63/64/65 dijo que las corría.
- **Por confirmar:** 60, 61, 62, 66, 67.
- **Por correr:** 69 (pedidos de proveedor).
- Siguiente número libre: **70**.

Resumen de las últimas:
- 59 solo piso abre/cierra día · 60–62 vender/abonar/cancelar sin día (flag) · 63–64 `recibos_seguimiento` (admin, operaciones, call center) · 65 call center ve asesores en Clientes · 66 Tablero de Operaciones (pods, metas empresa 750k/1M/1.35M semanal, semáforo, asesores, notas).
- 67 mermas: `registrar_merma` solo admin/gerente/operaciones/logística con motivo; mermas salen en Notas del Tablero.
- 68 cobros sin duplicar: `registrar_venta_unica(p jsonb)` y `registrar_abono_unico(p_clave, ...)` con tabla `operaciones_unicas`; rechaza pagos negativos; **revoca** `mover_inventario`, `cabina_estado`, `cabina_libre` de public/anon/authenticated (antes se podía mover inventario sin sesión).
- 69 pedidos de proveedor: tablas `pedidos_proveedor`, `pedido_items`; RPCs `crear_pedido_proveedor`, `pedidos_lista` (ciega para quien recibe, costos solo admin), `recibir_pedido_proveedor`, `resolver_pedido_proveedor`, `cancelar_pedido_proveedor`.

## Lo hecho hoy (todo desplegado)
- **Inicio** con botones grandes por rol (`src/components/Atajos.tsx`); Dashboard con fila de accesos (Tom pidió dejarla intacta).
- **Caja** (`src/app/venta/page.tsx`): ventas en espera (localStorage por sucursal), cálculo de cambio en efectivo, "Para cobrar falta: …", botón anticipo mínimo, aviso si venden más que la existencia, asesores solo asesor/gerente, filtro por marca, clave única por cobro con respaldo a la RPC vieja si no existe la nueva.
- **Apartados:** abono protegido contra doble clic + clave única.
- **Abrir/cerrar día:** botón bloqueado mientras guarda.
- **Inventario:** botón Merma por producto; historial de movimientos por producto (tracker) al tocar el nombre.
- **Pedidos de proveedor** (`src/app/pedidos/page.tsx`, menú Mercancía): cargar desde archivo .json/.csv que prepara Claude a partir de la foto de la factura (empata por SKU o nombre; renglones sin producto en rojo), recepción a ciegas por Gus, productos extra, diferencias con aviso push `pedido_diferencias` y cierre con nota por admin.
  - Formato JSON: `{proveedor, factura, fecha_factura, destino:"Bodega", items:[{sku, nombre_factura, cantidad, costo}]}`.
- Menú ya no ilumina dos secciones a la vez.

## Pendientes de Tom (antes del 1-ene)
1. Correr 69; confirmar 60, 61, 62, 66, 67.
2. Decidir si el conteo de inventario al abrir/cerrar es obligatorio (config `conteo_obligatorio`, hoy en false). Recomendación: obligatorio.
3. Export de inventario de MasterPOS (sucursal, SKU, producto, cantidad) para el arqueo contra STG POS.
4. Subir en "6. Historial" `historial_masterpos_23_al_28_dic.json` y `faltantes_STG_Satelite_28_dic.json`; carga final de MasterPOS 30–31 dic de sucursales fuera del piloto.
5. Resultado de la consulta de ventas de prueba (para borrarlas) y del diagnóstico de acceso de Vania y Leo.
6. Dar acceso a todos los asesores (Usuarios → "Dar acceso con 2027 a todos").
7. Santa Fe: producto "Máscara" pendiente; ticket $0 9-281226-13 por revisar.
8. Joseph: crear los pods.
9. Pregunta abierta: ¿esconder "Mis métricas" del Inicio de asesores hasta la etapa 2?

## Siguientes desarrollos propuestos (en orden)
1. Cambio de producto / devolución parcial en Recibos (hoy solo cancelación completa).
2. Retiro de efectivo a media jornada.
3. Agregar a una venta ya hecha (attach), ticket de regalo, tarjetas de regalo.
4. Etapa 2, Piso del equipo: filtro y vista por pod, meta vs avance por asesor, alerta "sin registrar" al gerente de pod, reporte diario automático, comparativo contra GoNovaFlow (30 días a 30-dic: 4,282 demos, 564 ventas, 13.2% conversión, ticket $4,290), demos sin venta con teléfono a la cola del call center.
5. RH: vista de asesores nuevos. Quitar "Usuarios" duplicado (menú y Configuración).
