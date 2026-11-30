# WP-E04c — Admin: «Salir» del segundo factor sin error visible y…

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E04b · [Índice](../backlog.md)

## Paquete

Admin: «Salir» del segundo factor sin error visible y `SessionBoundary` ignora `isUnauthenticated`

## Criterio de aceptación

Hallado en la revisión de #117. (1) `Verify.tsx` y `Enroll.tsx` hacen `logout.mutate()` sin mostrar el error si el cierre falla. (2) `SessionBoundary` mira `!session.data` e ignora `isUnauthenticated`: con `refetchOnWindowFocus`, un 401 deja la pantalla con los datos viejos. Criterio: mostrar el error de cierre en ambas pantallas; (a) tratar `isUnauthenticated` como sin sesión en `SessionBoundary` (`App.tsx:29-30`) con la misma limpieza de cachés que `useLogout`; (b) la contraseña del ingreso (`Login.tsx:13`) y el TOTP quedan hasta 5 min en el `MutationCache` tras un ingreso sin «Salir»: evaluar `gcTime: 0` en mutaciones sensibles; tests del admin.
