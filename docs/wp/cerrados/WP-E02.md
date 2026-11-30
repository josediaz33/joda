# WP-E02 — packages/ui/primitives: shadcn sobre Radix con…

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E01 · [Índice](../../backlog.md)

## Paquete

`packages/ui/primitives`: shadcn sobre Radix con `components.json` configurado en el paquete

## Criterio de aceptación

`npx shadcn add` deposita en `packages/ui`, no en un app; mapear `background`, `foreground`, `primary`, `destructive`, `ring`, `input` y `muted` a los roles semánticos de `tokens.css`, sin segunda paleta; lint o CI falla si un `className` usa primitivos `joda-*`; evaluar migrar `tokens.test.mjs` a Vitest
