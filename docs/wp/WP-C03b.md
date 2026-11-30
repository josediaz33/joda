# WP-C03b — Verificar el adaptador de Supabase Auth contra un…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C03, F00b · [Índice](../backlog.md)

## Paquete

Verificar el adaptador de Supabase Auth contra un proyecto real

## Criterio de aceptación

Los tests de contrato de `StaffAuthProvider` pasan contra el adaptador real, no solo contra la falsa, incluido el flujo de MFA

## Decisiones y notas

**Avance de WP-C03b por M18 (no lo cierra).** El contrato de `StaffAuthProvider` corre ahora también contra el adaptador real y un GoTrue local (`pnpm test:auth-local`, y en el job `e2e` de CI), con usuario correcto, contraseña incorrecta, correo inexistente y `apikey` inválida. C03b sigue ☐: es contra un proyecto real de Supabase (F00b), y falta el flujo de MFA de ese proveedor.
