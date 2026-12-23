# Textos de negocio de la tienda de temporada: checklist para José

La tienda estática ([ADR-027](../adr/027-storefront-temporada.md)) no inventa políticas, bancos ni zonas. Todo eso vive en **un solo archivo**: `apps/storefront/src/config/business.ts`. Cada valor que falta dice `[COMPLETAR: José]` y qué escribir. Las páginas (`/envios-y-pagos`, `/cambios-y-devoluciones`, `/contacto`, `/como-funcionan-los-decants`), el pie de página y el pedido por WhatsApp leen de ahí.

## Cómo completar

1. Abrí `apps/storefront/src/config/business.ts`.
2. Reemplazá el texto **completo** de cada campo (el marcador incluido) por el dato real. Para varios párrafos, separalos con una línea en blanco (`\n\n`). Solo dos campos pueden quedar en `""` (la fila no se muestra): `payments.cash.terms` y `payments.transfer.instructions`. Todos los demás exigen texto real, `instagramHandle` con arroba (`@usuario`) y debe haber al menos una zona de delivery: la publicación falla con un campo vacío igual que con un marcador.
3. Corré `pnpm storefront:business-check`: lista lo que falta (sale con error mientras quede algo). Con todo completo dice «Datos de negocio completos».
4. La publicación (`pnpm storefront:publish`, WP-S06) construye con `STOREFRONT_ENFORCE_BUSINESS=1`: **si queda un solo marcador, el build falla y lo lista**. También exige `SITE_URL` (la dirección pública del sitio, `https://…` sin ruta; WP-S05) y `pnpm storefront:check-export` verifica después que ningún marcador llegó al `<head>`, al JSON-LD, al sitemap ni a robots.txt. El build normal y el de CI siguen en verde con marcadores (para desarrollar y revisar); en ese caso las páginas los muestran con un recuadro punteado.

## Qué completar (campo → dónde se ve)

| Campo                                             | Qué escribir                                                           | Dónde se ve                                         |
| ------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------- |
| `whatsappNumber`                                  | Número internacional solo con dígitos (`595981123456`)                 | Botón de pedido, `/contacto`, pie. **Obligatorio.** |
| `instagramHandle` · `instagramUrl`                | Usuario con arroba y enlace `https://www.instagram.com/<usuario>/`     | `/contacto`, pie                                    |
| `address` · `hours`                               | Dirección o punto de retiro y días y horarios                          | `/envios-y-pagos` (Retiro), `/contacto`             |
| `deliveryZones[]` (`id`, `label`, `shippingNote`) | Una entrada por zona: id estable sin espacios, nombre y costo de envío | Selector del pedido, tabla de `/envios-y-pagos`     |
| `shipping.coverage`                               | Qué zonas cubre el delivery y cuáles no                                | `/envios-y-pagos`                                   |
| `shipping.deliveryTimes`                          | Plazos de entrega por zona                                             | `/envios-y-pagos`                                   |
| `shipping.pickupInstructions`                     | Cómo se coordina el retiro (cuándo, con quién, qué llevar)             | `/envios-y-pagos`                                   |
| `payments.confirmation`                           | Cuándo se paga y cuándo queda confirmado el pedido                     | `/envios-y-pagos`                                   |
| `payments.transfer.bank` · `holder`               | Banco o bancos y nombre del titular (nunca cuenta, documento ni alias) | `/envios-y-pagos`                                   |
| `payments.transfer.instructions`                  | Qué hace la clienta después de transferir (comprobante y plazo)        | `/envios-y-pagos`                                   |
| `payments.cash.terms`                             | Condiciones del efectivo (cambio, monto máximo, retiro y delivery)     | `/envios-y-pagos`                                   |
| `returns.deadline` · `conditions`                 | Plazo para pedir un cambio o devolución y estado del producto          | `/cambios-y-devoluciones`                           |
| `returns.sealedPerfumes` · `decants` · `watches`  | Política para cada tipo de producto                                    | `/cambios-y-devoluciones`                           |
| `returns.warranty`                                | Garantía de los relojes: quién la da, cuánto dura, qué cubre           | `/cambios-y-devoluciones`                           |
| `returns.howToRequest`                            | Cómo se pide y quién paga el envío                                     | `/cambios-y-devoluciones`                           |
| `decants.hygiene`                                 | Cómo se limpian los atomizadores y se trasvasa                         | `/como-funcionan-los-decants`                       |
| `decants.origin` · `decants.lot`                  | De dónde vienen los frascos que se fraccionan y qué lote se informa    | `/como-funcionan-los-decants`                       |
| `decants.duration`                                | Duración y conservación del decant ya trasvasado                       | `/como-funcionan-los-decants`                       |

El sitio **solo afirma** sobre decants lo que el producto ya establece: qué es, que se vende por mililitros con precio por ml, que la disponibilidad es un estado y que un frasco abierto para fraccionar no vuelve a venderse como sellado. Higiene, origen, lote y duración son tuyos: no se escribió nada por vos.

## Datos para transferir

El repositorio y la web son públicos: **los números de cuenta, el documento del titular y los alias no van en `business.ts` ni en ningún archivo del repo**. La página y el mensaje del pedido dicen que se envían por WhatsApp al confirmar; se los mandás a la clienta en ese chat. El chequeo de publicación corta si un texto (salvo `whatsappNumber`) trae 6 o más dígitos que parezcan cuenta, documento o teléfono, aunque estén separados por espacios, saltos de línea o signos. Pasan las fechas, los horarios y los importes redondos con «Gs.», «₲» o «guaraníes»; en un texto que hable de cuenta, CI, RUC o alias los importes no se exceptúan. **El chequeo solo detecta números**: un alias de texto (nombre o correo) no lo ve.

## Prueba del flujo de pedido con el número real

Con `whatsappNumber` real y las zonas cargadas, antes de publicar (y otra vez sobre el sitio ya publicado):

1. Agregá a la bolsa un perfume sellado, un decant y un reloj, y abrí «Finalizar pedido» (`/pedido`).
2. Probá **retiro** con transferencia (el mensaje avisa que los datos se envían al confirmar) y **delivery** con efectivo (elegí una zona: el costo de envío coincide con la tabla de `/envios-y-pagos`).
3. En las notas escribí `#1 ¿para Ana? ok=sí 🎁`. Al tocar «Enviar pedido por WhatsApp» el chat se abre con el mensaje completo, con la nota intacta y los totales en guaraníes.
4. Volvé a `/pedido/confirmacion`: «Abrir WhatsApp de nuevo» abre el mismo mensaje y «Vaciar mi bolsa» deja la bolsa en cero.
5. Mirá el mensaje que llegó al WhatsApp del negocio y confirmá que se lee bien en el teléfono (Android y iPhone).
