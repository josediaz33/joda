# WP-M14 — Mensajes de validación de Zod en español en el admin

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** E05, E05b · [Índice](../../backlog.md)

## Paquete

Mensajes de validación de Zod en español en el admin

## Criterio de aceptación

Los formularios del admin muestran el mensaje por defecto de Zod, en inglés («Too small: expected string to have >=1 characters»); ya pasaba en los de E05 y E05b lo repite. El criterio: `z.config(z.locales.es())` al arrancar el admin, o mensajes propios en los esquemas de `packages/contracts` que usan los formularios (se decide cuál; lo segundo también cubre los errores de la API), y una prueba que un campo vacío muestra un mensaje en español. Hallazgo de la revisión cruzada de #94

## Resolución

**Resolución (M14, 2026-12-09, admin y contracts, sin base ni dinero).**

- Se eligió `z.config(z.locales.es())` (global) y no mensajes propios en cada esquema: una sola línea cubre también las pantallas nuevas, sin tocar los esquemas de `packages/contracts`.
- `usarMensajesDeZodEnEspanol()` vive en `packages/contracts/src/locale.ts` (el admin no depende de `zod` directo, y debe configurar la misma instancia que usan los esquemas) y `apps/admin/src/main.tsx` la llama al arrancar. Es idempotente.
- La API NO la llama: sus errores de validación conservan el texto estable de Zod; si se quiere español también ahí, es un WP aparte.
- Una pantalla nueva (C22, C24, ...) no hace nada: hereda el mensaje al usar el esquema de contracts.
- Pruebas: `locale.test.ts` (inglés sin configurar, español configurado, idempotencia) y, en `CatalogForms.test.tsx`, un nombre vacío muestra «Demasiado pequeño: …» y no «Too small».
- Los mensajes de la locale de Zod son literales (p. ej. «se esperaba texto, recibido número»); un texto propio para un campo concreto sigue siendo posible con `message` en su esquema.

**PRs:** [#158](https://github.com/josediaz33/joda/pull/158)
