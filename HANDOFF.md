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
- **Todas corridas hasta la 77** (31-dic; 70 a 75 las corrió Tom, 76 y 77 se aplicaron por la conexión de Supabase con su permiso). Los interruptores siguen apagados.
- **77:** un solo sobre por sucursal y día aunque se cierre y reabra (suma los cierres).
- **76 (diciembre en modo prueba): corrida.** Etapas de la hoja de Drive (37 «Recibido», sin montos), efectivo cobrado en STG POS y total por día del reporte del mes (1 al 18). Falta el efectivo por sucursal y día de MasterPOS. No toca `conciliaciones` ni enero.
- **75 (bitácora de retiros): corrida.** Tabla `retiros` + RPC `retiros_mes`, `retiros_marcar`, `retiros_historia` (solo admin). Pantalla `/retiros` en Administración, desde el 1-ene-2027. Etapas y colores salen de la hoja de Drive «BITACORA DE RETIRO»: en sucursal, no retirado, retirado (Gus / Yuval / otro), recibido, robo confirmado. El monto sale de `turnos.retiro`; lo recibido pasa a `conciliaciones` (efectivo).
- **70 a 74: corridas** (`supabase/instalar_70_a_77.sql` trae las ocho juntas).
- **78 (ventas solo con contraseña): corrida (31-dic).** `buscar_ventas` solo para administración. Se quitó «Mis ventas» del menú: los asesores ven las suyas en Mi STG.
- **79 (teléfonos): corrida (31-dic).** Cada asesor ve solo sus clientes (y los compartidos) y solo sus ventas con ellos; en Caja, Agenda y recibos el teléfono sale tapado. RPCs `buscar_cliente`, `cliente_nuevo`, `contacto_de_venta`, `telefono_de_cita`.
- **80 (candado en `clientes`): corrida (31-dic).** Una pantalla sin refrescar que intente dar de alta avisa que presionen F5.
- **81 (teléfono en `citas`): corrida (31-dic).**
- **82 (Agenda): corrida (31-dic).** Desde la 68 nadie podía agendar desde la Agenda (`permission denied for function cabina_estado`); el CRM sí.
- **83 (Operaciones solo en teléfono): corrida (31-dic).** Joseph sigue como `asesor` + `ve_operaciones`; `mi_rol()` devuelve `operaciones` solo si la sesión viene de un teléfono que Tom/Yuval autorizaron en Usuarios. En una caja es asesor (Recibos ya no muestra todas las sucursales ahí).
- **84 (tasas del banco solo dirección): corrida (31-dic).** Su primera versión quitó el select de tabla en `ventas` y rompió la impresión de tickets de 1:50 a 3:30 pm; se regresó.
- **85 (costo de MasterPOS fuera de `ventas`): corrida el 1-ene-2027.** La columna `ventas.costo_mp` ya no existe; el costo vive en `ventas_costo_mp`, que la app no puede leer.
- Antes de quitar permisos en una tabla: `pruebas/pantallas.test.mjs` revisa que todo lo que leen las pantallas siga abierto (ojo con los `select("*")`).
- **89 (facial de cortesía): corrida y publicada el 1-ene-2027.** La caja guarda cuántos, doble/sencillo y fecha tentativa (`faciales_cortesia`); sale en el ticket y en la Agenda («Cortesías por agendar»). Comentarios de la venta opcionales.
- **88 (apartados en el conteo): corrida y publicada el 1-ene-2027.** El apartado sigue quitando la pieza de lo vendible, pero el conteo la espera en la tienda hasta que se liquida (`piezas_apartadas`).
- **86 (historial de sucursales cerradas): corrida el 31-dic.** Ventas viejas importadas no abren CRM ni vencimiento; `importar_historial` acepta `cli_seguro` y guarda el costo en `ventas_costo_mp`. Atizapán 1 (MasterPOS 16, mar-2023 a sep-2026) **ya está cargada** (31-dic): 1,291 ventas y 604 apartados; la sucursal quedó inactiva. También cargadas e inactivas (31-dic): Buenavista (20), Vía Vallejo (18), Satélite 2 (14) y STG Universidad (12), 5,212 registros. Salen de los `sales_export_AAAA.csv` por año, que ya traen todas las sucursales: no hace falta bajar un Sales Details por sucursal. También Tlalne 2 (22), Toreo 2 (8), Atizapán Gratiae (23), Serdán (19), Tezontle (4), Metepec (1), Parque Toreo (6) y Cosmopol (3): 14,433 registros. Con eso está todo el historial de MasterPOS 2016–2026 que traen los archivos; las cerradas entran sin productos por venta. Se puede correr antes o después de la 85.
- **87 (índice de pagos por venta): corrida el 31-dic.** El tablero de operaciones tardaba 8 s con el historial nuevo.
- 90: columna `productos.nota` (garantía, usos), visible en la ficha de la caja; ya corrida. 81 instructivos oficiales y 36 notas cargados directo en la base (20 por confirmar y 7 sin manual, en el Excel de Tom).
- Siguiente número libre: **91**.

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

## Funciones por etapas (31-dic, en la rama `claude/ecstatic-gates-ll6lwi`, sin publicar)
Todo llega **apagado**; se prende en Administración → Sistema (`/sistema`), guardado en `config.funciones`. En la app: `useSesion().funciones`; en SQL: `funcion_activa('x')`.
- **Etapa 1:** `sin_internet` (cola en localStorage `src/lib/sinInternet.ts`, franja `SinInternet.tsx`, copia de la Caja en `public/sw.js`, RPC `registrar_venta_sin_internet`; solo ventas completas, sin autorización, con el día ya abierto) y `cambios` (`CambioProducto.tsx` en Recibos, RPC `registrar_cambio`: recibo nuevo con `ventas.cambio_de` y renglones negativos; regla en `config.politica_cambios`, inicial 1 día y sin reembolso porque así lo dice el recibo; administración puede hacer excepciones).
- **Etapa 2 (solo admin):** `resumen` (`/resumen`, aviso 8:20 am), `conciliacion` y `alertas` (`/control`; umbrales en `config.alertas_umbrales`).
- **Etapa 3:** `sugerencias` (Caja), `rescate` y `recompra` (pestañas del CRM; `productos.duracion_dias` se pone en Sistema).
- **Siempre activo:** avisos de errores (`src/lib/errores.ts`, tabla `errores_app`) y respaldo diario 3:10 am (`src/lib/server/respaldo.ts`, bucket privado `respaldos`, se vuelve a leer para comprobarlo; 14 días + el del día 1 de cada mes). El respaldo vive en el mismo Supabase: hay que descargar uno por semana. No incluye contraseñas (auth), secretos ni fotos.
- **Pruebas:** `npm run pruebas` (PGlite, corre todas las migraciones). `vercel-build` las corre antes de publicar: si fallan, no se publica. También en GitHub Actions.
- Corregido en la 72: cancelar una venta cobrada en dólares restaba pesos del corte.
- Límite conocido: si un reembolso cae en un día en que el asesor no vendió nada más, la comisión de ese día queda en cero, no en negativo.

### Pendiente de decidir o más adelante
Mercado Pago ligado a la caja (falta modelo de terminal y credenciales) · recibos por WhatsApp automáticos con el número del call center (API oficial de Meta) · membresías/puntos/tarjetas de regalo · factura automática · importar AgendaPro y GoNovaFlow.

## Pendientes de Tom (antes del 1-ene)
1. Conteo al abrir/cerrar: **Tom decidió dejarlo opcional por ahora** (config `conteo_obligatorio` = false). No cambiarlo sin que él lo pida.
2. Export de inventario de MasterPOS (sucursal, SKU, producto, cantidad) para el arqueo contra STG POS: Tom lo hará en la conversación de Claude Code.
3. Subir en "6. Historial" `historial_masterpos_23_al_28_dic.json` y `faltantes_STG_Satelite_28_dic.json`; carga final de MasterPOS 30–31 dic de sucursales fuera del piloto.
4. Resultado de la consulta de ventas de prueba (para borrarlas) y del diagnóstico de acceso de Vania y Leo.
5. Dar acceso a todos los asesores (Usuarios → "Dar acceso con 2027 a todos").
6. Santa Fe: producto "Máscara" pendiente; ticket $0 9-281226-13 por revisar.
7. Joseph: crear los pods.
8. Pregunta abierta: ¿esconder "Mis métricas" del Inicio de asesores hasta la etapa 2?
9. Apartado `1564-1699LC13` (Toreo 1): totalmente pagado pero cancelado en el POS. Tom lo revisa por su cuenta.
10. Inventario: cargadas las hojas de corte del 30-dic de 8 sucursales (movimientos con referencia `CORTE-PAPEL-30DIC`, valor = cierre de la hoja). Faltan Tlalne 1 y los renglones dudosos que se le consultaron a Tom. **No aplicar** los conteos "pendiente" anteriores a esa carga: sumarían la diferencia dos veces.

## Siguientes desarrollos propuestos (en orden)
1. ~~Cambio de producto / devolución parcial~~ (hecho, etapa 1).
2. Retiro de efectivo a media jornada.
3. Agregar a una venta ya hecha (attach), ticket de regalo, tarjetas de regalo.
4. Etapa 2, Piso del equipo: filtro y vista por pod, meta vs avance por asesor, alerta "sin registrar" al gerente de pod, reporte diario automático, comparativo contra GoNovaFlow (30 días a 30-dic: 4,282 demos, 564 ventas, 13.2% conversión, ticket $4,290), demos sin venta con teléfono a la cola del call center.
5. RH: vista de asesores nuevos. Quitar "Usuarios" duplicado (menú y Configuración).
