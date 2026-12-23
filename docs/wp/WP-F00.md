# WP-F00 — Gestión de secretos de producción

**Estado:** ☐ pendiente · **Bloque:** F · **Depende de:** F01 · [Índice](../backlog.md)

## Paquete

Gestión de secretos de producción

## Criterio de aceptación

Gestor de secretos elegido y documentado; rotación de la credencial de `joda_api` sin downtime; ninguna credencial de producción commiteada, ni siquiera en `.env.example`

## Decisiones y notas

**WP-F00.** Ningún WP existente cubre cómo las credenciales reales (`DATABASE_URL_API`, el password de `joda_api`, las claves de Bancard/Pagopar, el secreto de sesión) llegan al proceso en producción — hoy solo existen en `.env` local y en los secretos del CI. Va antes de F03 en la secuencia del bloque, aunque no tenga dependencia formal con él: no se puede migrar a producción sin esto resuelto. Surgió como pendiente sin dueño en la revisión cruzada de WP-C02 (PR #38).

**Nota del cierre del Bloque T:** `pnpm db:seed` aplica `seed/0002_seed_joda_api_credential.sql`, que fija en `joda_api` la clave de desarrollo: correrlo contra producción pisa la credencial rotada. Este WP decide cómo se impide (que el seed de producción no incluya `0002`, o que el script lo rechace fuera de local).
