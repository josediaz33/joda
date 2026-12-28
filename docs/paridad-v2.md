# Paridad con el ERP v2

Qué hace el ERP v2 (PWA con Dexie) y qué de eso existe en el sistema nuevo. Regla de [WP-F02](wp/WP-F02.md): **el corte no pierde ninguna función del v2**. Todo lo que figura «parcial» o «falta» es compuerta del corte.

Verificado el 2026-12-10 sobre `main` (`2e56b46`): routers de `apps/api`, pantallas y cliente (`api.ts`) de `apps/admin` y migraciones 0001 a 0056. Las filas de tesorería se volvieron a verificar el 2026-12-23 sobre `main` (`6868891`, migraciones 0001 a 0061). El v2 se leyó de `src/pages/`, `src/components/ventas/`, `src/lib/` y `src/db/types.ts`.

- **cubierto:** existe en la API y se puede usar desde una pantalla.
- **parcial:** existe una parte, o está en la API o en la base sin pantalla.
- **falta:** no existe.

Quien cierra un WP de la columna «WP» actualiza sus filas.

## Pantallas

### Dashboard (`Dashboard.tsx`)

El inicio del admin es un tablero por rol desde WP-E15. La «utilidad» es margen bruto (venta sin IVA menos costo) y la ven solo dueño y encargado. Las cuentas ya existen (Bloque T); falta llevar al inicio los saldos y los movimientos, y el tablero de entregas: [WP-E15b](wp/WP-E15b.md).

| Función del v2                                  | Estado   | WP        |
| ----------------------------------------------- | -------- | --------- |
| Capital total y saldos por cuenta con su %      | parcial  | E15b      |
| Ventas de hoy, ingresos y utilidad del mes      | cubierto | E15       |
| Cantidad de productos y unidades selladas       | cubierto | E15       |
| Pedidos activos (pendientes, en preparación)    | parcial  | E15b, C31 |
| Gráfico de ventas y utilidad de 7 días          | cubierto | E15       |
| Alertas de stock bajo y de pedidos sin entregar | parcial  | E22, C31  |
| Últimos movimientos                             | parcial  | E15b      |

### Cuentas (`Cuentas.tsx`)

| Función del v2                                   | Estado   | WP       |
| ------------------------------------------------ | -------- | -------- |
| Alta de cuenta con saldo inicial; editar; borrar | cubierto | T01, T06 |
| Capital total disponible                         | cubierto | T06      |
| Corrección de saldo con motivo                   | cubierto | T01, T06 |
| Recalcular saldo desde movimientos               | cubierto | T01      |
| Historial por cuenta y mes con totales           | cubierto | T06      |
| Transferencia y su edición (anular y recargar)   | cubierto | T03, T06 |
| Caja en efectivo                                 | cubierto | T01, T06 |

### Contabilidad (`Contabilidad.tsx`, diario de movimientos)

El diario es «Movimientos» (`/cuentas/movimientos`, WP-T06); `/contabilidad` sigue siendo un marcador para los asientos.

| Función del v2                                    | Estado   | WP       |
| ------------------------------------------------- | -------- | -------- |
| Ingresos, egresos y balance neto del período      | cubierto | T06      |
| Filtros por mes, tipo y cuenta                    | cubierto | T06      |
| Ingreso o egreso manual con categoría             | cubierto | T06      |
| Editar o borrar un movimiento (aquí: se revierte) | cubierto | T01, T06 |
| Salto desde la seña de un pedido a su movimiento  | cubierto | T06b     |

### Inventario (`Inventario.tsx`)

| Función del v2                                       | Estado   | WP             |
| ---------------------------------------------------- | -------- | -------------- |
| Alta y edición de producto, atributos y precio       | cubierto | C08, E05       |
| Marca del producto                                   | parcial  | C32            |
| Categorías de un producto                            | cubierto | E05, E05b      |
| Imágenes: subir                                      | cubierto | C09, E05       |
| Imágenes: ver todas y quitar                         | falta    | C32            |
| Eliminar producto (aquí: archivar, sin botón)        | parcial  | E22            |
| Asignación masiva de categorías                      | falta    | E22            |
| Listado con stock, costo promedio, filtros y resumen | parcial  | E22            |
| Lotes de un producto con costo y disponible          | parcial  | C27, E06b      |
| Ingresar stock comprado, con proveedor y flete       | parcial  | E09b           |
| Pagar el lote desde una cuenta                       | parcial  | E09b           |
| Lote de envío (varios productos, flete prorrateado)  | parcial  | E09b           |
| Vista previa del costo del lote antes de guardar     | cubierto | E09, C15       |
| Corregir stock a mano                                | cubierto | E06            |
| Editar o borrar un lote (aquí: ajuste, sin editar)   | parcial  | E06b           |
| Abrir un frasco para decants                         | cubierto | C11, E06       |
| Stock mínimo y alerta                                | parcial  | E22            |
| Margen del producto al editar                        | falta    | E22            |
| Relojes con número de serie (no estaba en el v2)     | cubierto | C12, E08b/E08c |

### Decants (`Decants.tsx`)

| Función del v2                                  | Estado   | WP       |
| ----------------------------------------------- | -------- | -------- |
| Decant para una venta, con merma y costo        | cubierto | C13, E07 |
| Cancelar o deshacer una producción              | parcial  | E07b     |
| Producir un lote para stock                     | falta    | C13b     |
| Calculadora de costo y ganancia por tamaño      | falta    | E23      |
| Historial de producción con filtros             | parcial  | E23      |
| Alta y edición de insumos (variantes de insumo) | cubierto | C08, E05 |
| Lista de insumos por decant (BOM)               | parcial  | E23      |
| Stock y alerta de insumos                       | parcial  | E22, E23 |
| Compra de insumos que debita una cuenta         | parcial  | E09b     |

### Ventas (`Ventas.tsx`)

| Función del v2                                  | Estado   | WP       |
| ----------------------------------------------- | -------- | -------- |
| Nuevo pedido: sellado, decant e insumo          | cubierto | C17, E08 |
| Precio escrito por el vendedor                  | falta    | C33      |
| Venta parcial (ml libres)                       | falta    | C33      |
| Cliente nuevo al cargar el pedido               | falta    | E08e     |
| Totales de hoy y del mes, utilidad del mes      | parcial  | E11      |
| Filtro por mes y búsqueda                       | falta    | E22      |
| Detalle con costo, utilidad y margen por línea  | falta    | E11      |
| Medio de pago y cuenta de cada venta            | parcial  | T08      |
| Editar fecha, medio o cuenta (aquí: revertir)   | parcial  | T08      |
| Eliminar una venta (aquí: anular por reversión) | cubierto | C21, E08 |
| Anular una venta con decants                    | falta    | C21b     |

### Libro de ventas (`AsientosContables.tsx` y `libroVentasXlsx.ts`)

| Función del v2                                 | Estado | WP       |
| ---------------------------------------------- | ------ | -------- |
| N° de factura, CI/RUC y razón social por venta | falta  | C23, E20 |
| Totales gravada e IVA del período              | falta  | E20      |
| Exportación a Excel                            | falta  | E20      |

El IVA incluido de cada pedido sí se calcula y se ve (C17, E08).

### Logística (`Logistica.tsx`)

| Función del v2                                      | Estado   | WP         |
| --------------------------------------------------- | -------- | ---------- |
| Tablero pendiente, preparando, listo, entregado     | falta    | C31, C13l  |
| Dirección, fecha estimada, costo de envío y pagador | falta    | C31        |
| Insumos de empaque del pedido                       | falta    | C31        |
| Pre-pedido sin stock y validación al preparar       | falta    | C31        |
| Editar un pedido pendiente                          | falta    | C31        |
| Borrar o cancelar un pedido                         | cubierto | C17, E08   |
| Revertir preparación o entrega                      | falta    | C31, E07b  |
| Registrar, aplicar y devolver una seña              | cubierto | C20, E08   |
| Seña a una cuenta, con comisión                     | parcial  | T06c       |
| Revertir una seña ya aplicada                       | falta    | C20c       |
| Cobro del saldo, comisión y vuelto                  | parcial  | T04c, T06c |
| Envío pagado por el negocio como egreso             | parcial  | C31        |

### Presupuestos (`Presupuestos.tsx`)

| Función del v2                            | Estado | WP  |
| ----------------------------------------- | ------ | --- |
| Alta, edición, borrado y estados          | falta  | C30 |
| Descuentos, mayorista y carga ágil        | falta  | C30 |
| Líneas personalizadas y sobre pedido      | falta  | C30 |
| Análisis de rentabilidad interno          | falta  | C30 |
| PDF para el cliente                       | falta  | C30 |
| Convertir en pedido y generar el sourcing | falta  | C30 |

### Clientes (`Clientes.tsx`)

| Función del v2                          | Estado   | WP   |
| --------------------------------------- | -------- | ---- |
| Buscar cliente al armar un pedido       | cubierto | E08c |
| Alta y edición de la ficha              | falta    | E08e |
| Listado con búsqueda y totales          | falta    | E19  |
| Historial de compras y pedidos en curso | falta    | E19  |
| Dirección y notas                       | parcial  | E19  |
| Etiqueta de envío en PDF                | falta    | E19  |

### Proveedores (`Proveedores.tsx`)

| Función del v2                                  | Estado   | WP        |
| ----------------------------------------------- | -------- | --------- |
| Alta y datos del proveedor                      | parcial  | E09b      |
| Total gastado por proveedor                     | falta    | E11       |
| Pedido de compra cargado a mano                 | parcial  | E09b      |
| Avanzar estados y recibir                       | cubierto | E09, C15  |
| Editar o borrar un pedido pendiente             | parcial  | E09b      |
| Editar precios de un pedido recibido o borrarlo | falta    | F02       |
| Pago anticipado y pago al recibir               | cubierto | T05, T06b |

Una recepción contabilizada es inmutable por diseño: C15d solo corrige borradores. Es una pregunta abierta de [WP-F02](wp/WP-F02.md).

### Sourcing (`Sourcing.tsx`)

| Función del v2                              | Estado   | WP         |
| ------------------------------------------- | -------- | ---------- |
| Costo puesto y margen proyectado            | cubierto | C16, E09   |
| Guardar y convertir en orden de compra      | cubierto | C16b, C16d |
| Comparar cotizaciones de varios proveedores | parcial  | E09c       |
| Elegir producto por nombre; borrar          | parcial  | E09c       |
| Líneas de texto libre y destino cliente     | falta    | E09c       |

### Utilidades (`Utilidades.tsx`)

| Función del v2                           | Estado  | WP       |
| ---------------------------------------- | ------- | -------- |
| Indicadores, evolución mensual y detalle | falta   | E21, E11 |
| Balance personal, retirar y devolver     | parcial | E21      |
| Calculadora y registro de distribuciones | falta   | E21      |

### Catálogo (`Catalogo.tsx`)

| Función del v2                              | Estado   | WP       |
| ------------------------------------------- | -------- | -------- |
| Mostrar u ocultar un producto               | cubierto | C08g     |
| Vista con imágenes, precio y filtros        | parcial  | E22, E24 |
| Exportar PDF y HTML con pedido por WhatsApp | falta    | E24      |
| Publicar y compartir el enlace              | falta    | E24      |

### Configuración (`Configuracion.tsx`) y bloqueo

| Función del v2                          | Estado   | WP       |
| --------------------------------------- | -------- | -------- |
| PIN de bloqueo (aquí: sesión y MFA)     | cubierto | C03, C04 |
| Categorías (sin tipo, emoji ni color)   | cubierto | E05b     |
| Nombre, teléfono, dirección y logo      | falta    | E25      |
| Cotización USD/PYG, manual o automática | falta    | E25      |
| Color de la interfaz                    | falta    | E25      |
| Respaldo y restauración en JSON         | parcial  | F01, E25 |
| Datos de publicación en GitHub          | falta    | E24      |

## Entidades (`src/db/types.ts`)

«Modelo» es la base y la API; «Datos» es quién los migra.

| Entidad v2                 | Estado   | En el sistema nuevo                                 | Modelo    | Datos    |
| -------------------------- | -------- | --------------------------------------------------- | --------- | -------- |
| `Account`                  | cubierto | `financial_accounts` y su saldo proyectado          | T01       | D07      |
| `Movement` (y categorías)  | cubierto | `account_movements` y `movement_categories`         | T01, T02  | D07      |
| `Category`                 | cubierto | `categories` (árbol)                                | E05b      | D03      |
| `Product`                  | cubierto | `products`, `product_variants`, detalles            | C08       | D03      |
| `ProductImage`             | cubierto | `media`, `product_media` (sin quitar)               | C09, C32  | D06      |
| `StockEntry`               | cubierto | `inventory_lots`, `inventory_movements`             | C10       | D05      |
| `ShipmentBatch`            | cubierto | `goods_receipts` con prorrateo                      | C15       | D04      |
| `Supply`                   | cubierto | variante `supply` y `bom_components`                | C08, E23  | D03      |
| `DecantBatch`              | parcial  | `decant_work_orders`, sin producción a stock        | C13b      | D05      |
| `Sale`, `SaleItem`         | parcial  | `sale_orders` y `payments`; sin datos de factura    | E20, T08  | D07      |
| `Customer`                 | parcial  | `customers`; solo búsqueda                          | E08e, E19 | D09      |
| `Supplier`                 | parcial  | `suppliers`; sin sitio web, sin pantalla            | E09b      | D04      |
| `SupplierPrice`            | falta    | el v2 no la usa en ninguna pantalla                 | pregunta  | pregunta |
| `Order`, `OrderItem`       | parcial  | `purchase_orders` y `supplier_payments`             | E09b, T05 | D04      |
| `LocalOrder` y sus insumos | parcial  | `sale_orders`; sin entrega ni empaque               | C31       | D09      |
| `AdvancePayment`           | cubierto | `customer_deposits` y `payments` (cuenta, comisión) | T04, T06b | D07, D09 |
| `Budget`, `BudgetItem`     | falta    | —                                                   | C30       | D09      |
| `UtilityDistribution`      | falta    | —                                                   | E21       | D09      |
| `AppConfig`                | parcial  | `tenants` (nombre y RUC)                            | E25       | D09      |
| `ExchangeRate`             | parcial  | tipo de cambio por operación, sin vigente           | E25       | D09      |
| `SourcingRequest` y líneas | parcial  | `sourcing_scenarios` y sus líneas                   | E09c      | D09      |
| `SupplierQuote`            | parcial  | un escenario por alternativa                        | E09c      | D09      |

`SupplierPrice` solo aparece en el respaldo JSON: ¿tiene datos que conservar? (pregunta abierta de [WP-F02](wp/WP-F02.md)).

## Compuerta del corte

T01–T06, T04c, T06b, T06c, T08, T09, C13b, C20c, C21b, C23, C30–C33, E06b, E07b, E08e, E09b, E09c, E11, E15b, E19–E25 y D09 (con sus dependencias). WP-T07 no está en el v2 y no es compuerta.
