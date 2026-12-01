# WP-E07f — Mostrar en el admin que la ejecución cerró el frasco

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E07, C13e · [Índice](../backlog.md)

## Paquete

El diálogo de ejecución del fraccionamiento muestra el cierre del frasco y la merma del fondo no recuperable

## Criterio de aceptación

La respuesta de `inventory.decant.execute` trae `bulkLotDepleted` y `residueWriteOff` (WP-C13e) y el admin no los usa. En `ExecuteDecantDialog`, cuando `bulkLotDepleted` es verdadero, decir que el frasco se agotó y, si hay `residueWriteOff`, cuántos ml y cuánto costó, **aparte** del costo del decant (no es parte de su COGS). Formateo desde `packages/ui/format`. Verificable: una prueba del componente con y sin cierre.
