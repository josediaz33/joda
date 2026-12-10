# WP-B26 — Fijar el search_path de app.vat_from_gross

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** C22 · [Índice](../backlog.md)

## Paquete

`app.vat_from_gross(gross pyg, rate vat_rate)` (0001) tiene el mismo defecto que `app.round_pyg` tenía hasta 0054 (WP-C22): es `LANGUAGE sql` sin `SET search_path`, así que resuelve los tipos `pyg` y `vat_rate` y la función `round_pyg` con el `search_path` de QUIEN LA LLAMA. `joda_api` no tiene `app` en el suyo: la primera vez que algo la llame en runtime (un CHECK, un trigger o una consulta de la API) fallará con `type "pyg" does not exist` (42704).

## Criterio de aceptación

Migración nueva (CRÍTICO por dinero: IVA): `ALTER FUNCTION app.vat_from_gross(pyg, vat_rate) SET search_path = app, pg_temp`, sin cambiar lo que calcula ni su volatilidad. Un invariante que llame a la función como `joda_api` (con el `search_path` de la API, no el del dueño) y verifique 10% = total/11 y 5% = total/21 (RN-DIN-04, `docs/domain-rules.md`). Barrer de paso el resto de `app.*` con `LANGUAGE sql` o `plpgsql` sin `search_path` que castee a `pyg` o llame a `round_pyg`: al cierre de C22 `vat_from_gross` es la única.
