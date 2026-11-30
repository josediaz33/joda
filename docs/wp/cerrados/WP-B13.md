# WP-B13 — Endurecer has_permission

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B10 · [Índice](../../backlog.md)

## Paquete

Endurecer `has_permission`: sesión validada y `search_path` seguro en toda función `SECURITY DEFINER`

## Criterio de aceptación

**Amenaza exacta, antes de clasificar la urgencia.** Hallazgo de WP-B10: `has_permission` (`0002_identity_rbac.sql`) es `SECURITY DEFINER` con `search_path = app, public` y nombres sin calificar, así que `pg_temp` se busca PRIMERO. Verificado como `joda_api`: con tablas temporales `staff_user_roles`/`role_permissions` falsas, `has_permission('accounting.journal:read')` pasa de `f` a `t`. Pero explotarlo exige ejecutar SQL arbitrario como `joda_api`, y quien puede hacer eso también puede fijar `set_config('app.user_id', <el owner>)` y obtener los mismos permisos sin ningún truco: **el modelo de confianza que se desprende de ADR-016 es que RLS protege contra errores de la aplicación, no contra un proceso de API comprometido** (el ADR no lo escribe con esas palabras; conviene agregarlo al ADR cuando se tome este WP). La sombra en `pg_temp` no le da a ese atacante nada que el modelo no le conceda ya; la urgencia se decide con eso a la vista, no con "vacía el valor de B10". **Lo que sí vale:** (1) `has_permission` exige que `app.session_id` corresponda a una sesión activa y no revocada (`staff_sessions`) de ese mismo `app.user_id`. `app.session_id` no existe todavía: hay que agregarlo al `set_config` de `withTenantTx` (`apps/api/src/db/withTenantTx.ts`). Así, un error de la aplicación que fije un `user_id` equivocado no alcanza: también tendría que fabricar una sesión válida de ese usuario. (2) `SET search_path = app, pg_temp` y nombres calificados con `app.` en TODAS las funciones `SECURITY DEFINER` de `app.*` (0002, 0011, 0012, 0013, 0014), con una prueba como `joda_api` que intente la sombra en `pg_temp` y falle. Es prerrequisito de (1): sin esto, la verificación de sesión también se puede sombrear con una `staff_sessions` temporal. (3) Auditar TODOS los caminos de código que llaman a `set_config('app.user_id', ...)` y confirmar que todos salen de una sesión validada, nunca de entrada del cliente (hoy el único es `withTenantTx.ts`; la auditoría tiene que quedar escrita y tener una prueba que falle si aparece otro). Evaluar además `REVOKE TEMPORARY ON DATABASE ... FROM PUBLIC` para `joda_api`. Puede fusionarse con WP-B09 (mismo patrón de fix en las funciones)

## Resolución (resumen)

**Resolución (B13, 2026-09-25).** Los tres puntos de la fila:

1. **`has_permission` exige una sesión válida.** Está en `0019_has_permission_session_bound.sql`. `app.session_id` tiene que nombrar una fila de `staff_sessions` del mismo `app.user_id` y `app.tenant_id`, no revocada y no vencida. Sin sesión, la respuesta es `false`.

El modelo de confianza quedó escrito en ADR-016 ("Modelo de confianza"): RLS protege contra errores de la aplicación, no contra un proceso de API comprometido.

Pruebas, verificadas rojo antes y verde después:

- **Invariantes 40–46.** El 40 es estructural. Del 41 al 45 cubren sin sesión, revocada, vencida, de otro usuario y de otro tenant; el 46 es el control positivo. Sin 0019 fallan 6 de 7.

**Trampa encontrada al verificar.** `inventory.integration.test.ts` inyectaba un reloj fijo en el pasado (2026-01-01). La sesión nacía con `expires_at` vencido para el `now()` real de Postgres, y los ajustes daban 404. La expiración se sigue verificando en la base: sin ella, cualquier sesión vieja […]

_Texto completo (6 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 207–230._
