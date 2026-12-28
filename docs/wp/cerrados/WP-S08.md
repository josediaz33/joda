# WP-S08 — Datos de pago fuera de la web

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S06 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Sacar del repositorio y de `/envios-y-pagos` la cédula, las cuentas y los alias; se envían por WhatsApp al confirmar.

## Criterio de aceptación

- Ningún archivo del repositorio ni página del sitio trae esos datos; web y pedido dicen que se envían por WhatsApp al confirmar.
- La publicación se corta si un texto de la configuración vuelve a traer algo que parezca cuenta o documento.

## Resolución

- `business.ts` ya no tiene `account`, `holderDocument` ni `alias`; la frase vive en `TRANSFER_DATA_NOTICE` y la usan la página, la FAQ y el mensaje del pedido (con transferencia).
- `enforce.ts`: ya no exige alias. `accountDataProblems` marca 6 o más dígitos, separados o no (salvo `whatsappNumber`, fechas, horarios e importes redondos en guaraníes); solo detecta números. Un test la corre sobre la configuración real.
- Los valores **siguen en el historial de git** (no se reescribió) y en el tag `v0.7.0-tesoreria`. El sitio ya publicado los muestra hasta que se vuelva a publicar.
- Decisión provisional: [decisiones/WP-S08.md](../../decisiones/WP-S08.md).
- PR: [#188](https://github.com/josediaz33/joda/pull/188).
