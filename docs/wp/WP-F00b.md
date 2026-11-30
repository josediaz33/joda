# WP-F00b — Provisionar el proyecto de Supabase

**Estado:** ☐ pendiente · **Bloque:** F · **Depende de:** decisión de José · [Índice](../backlog.md)

## Paquete

Provisionar el proyecto de Supabase

## Criterio de aceptación

`SUPABASE_URL`/`SUPABASE_ANON_KEY` reales obtenidas; Auth configurado con MFA habilitado. Prerrequisito de WP-C03b y de todo lo que toque Auth o Storage real. **Además (revisión cruzada de WP-B10, no verificado fuera del contenedor):** confirmar que el rol que corre las migraciones en Supabase tiene `BYPASSRLS`. Las funciones `SECURITY DEFINER` del login (`find_staff_login_by_email`, `find_staff_refresh_token`, 0011/0012) corren como su dueño, que es ese rol; si no tiene `BYPASSRLS`, RLS se evalúa adentro sin tenant en contexto y el login deja de funcionar en producción. En el contenedor de desarrollo y en CI el dueño es `postgres` (superusuario)

## Decisiones y notas

**WP-F00b.** Crear el proyecto de Supabase, configurar Auth con MFA habilitado, y obtener `SUPABASE_URL`/`SUPABASE_ANON_KEY` reales — hoy vacías en `.env.example` (WP-C03 las dejó como variables obligatorias, pero ningún WP provisiona el proyecto real detrás de ellas). **No es trabajo de agente:** crear un proyecto en la plataforma de Supabase y decidir su configuración de Auth es una decisión y una acción que le corresponde a José, no algo que un agente pueda ejecutar de forma autónoma. Depende de esa decisión, no de otro WP. Es prerrequisito de **WP-C03b** (verificar el adaptador de Supabase Auth contra un proyecto real) y de cualquier WP futuro que integre Auth o Storage real de Supabase.
