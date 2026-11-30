# WP-E04b — La sesión del admin a veces sigue visible después de…

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E04 · [Índice](../../backlog.md)

## Paquete

La sesión del admin a veces sigue visible después de «Salir»

## Criterio de aceptación

**Resuelto con WP-M24 (2026-11-02, PR #117):** «Salir» desde el segundo factor deja la sesión observada sin consulta; `useLogout` ahora la reinicia (`resetQueries`). Test del admin y spec del humo, sin recargar.

**PRs:** #117

## Ver también

- La nota de [WP-M24](WP-M24.md) también menciona a este WP.
