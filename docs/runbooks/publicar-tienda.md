# Publicar la tienda de temporada (Windows)

Guía paso a paso para poner en internet la tienda estática ([ADR-027](../adr/027-storefront-temporada.md)) con dominio propio y HTTPS. Pensada para alguien que no es técnico: copiá y pegá cada comando en **PowerShell**, desde la carpeta del proyecto. WP-S06.

Los pasos marcados **[JOSÉ: cuenta o credenciales]** los tiene que hacer José con sus propias cuentas y datos: nadie más puede (ni debe) crearlos.

## Cómo funciona, en cuatro líneas

1. El sitio es un montón de archivos (carpeta `out/`): no hay servidor ni base de datos.
2. Se arma **en tu PC**, porque necesita el snapshot del sistema viejo (clientes y costos), que nunca sale de tu PC. A Cloudflare solo viaja el sitio ya armado y revisado.
3. El hosting es **Cloudflare Pages** (gratis, con HTTPS y dominio propio; por qué no Vercel está en [`docs/decisiones/WP-S06.md`](../decisiones/WP-S06.md)).
4. Un solo comando hace todo en orden: `pnpm storefront:publish`.

## Antes de empezar

- La PC tiene Node.js y pnpm, y el proyecto instalado (`pnpm install` ya corrido; si no, [entorno-local.md](entorno-local.md)).
- Tenés el snapshot del sistema viejo, hoy en `C:\Users\<tu usuario>\Desktop\joda-datos\snapshot-20261217.json`. Si está en otro lugar, anotá la ruta. **Nunca lo subas ni lo copies al proyecto.**
- Tenés a mano: el número real de WhatsApp del negocio, la dirección, horarios, zonas y costos de envío, bancos y titular (nunca números de cuenta ni alias) y políticas (la lista completa está en la checklist del paso 1).

## 1. Completar los textos del negocio

Es lo único que **no** puede hacer nadie por vos: son tus políticas, tus datos bancarios y tu número. Seguí [storefront-textos-de-negocio.md](storefront-textos-de-negocio.md) (una tabla con cada campo y dónde se ve) y completá `apps/storefront/src/config/business.ts`.

Comprobá cuánto falta:

```powershell
pnpm storefront:business-check
```

Mientras diga «Faltan N dato(s)», la publicación **se niega a seguir** (es a propósito: así no sale un sitio con «[COMPLETAR: José]»). Cuando diga «Datos de negocio completos», pasá al siguiente.

## 2. Crear la cuenta de Cloudflare [JOSÉ: cuenta o credenciales]

1. Entrá a <https://dash.cloudflare.com/sign-up> y creá la cuenta con un correo del negocio. Confirmá el correo.
2. Plan: **Free**. No hace falta tarjeta.
3. Anotá el **Account ID** (identificador de la cuenta): en el panel, entrá a **Workers & Pages** y copialo del costado derecho (también está en la dirección del navegador: `dash.cloudflare.com/<este-numero-largo>/...`).

## 3. Crear el token de publicación [JOSÉ: cuenta o credenciales]

El token es una contraseña que permite subir el sitio y nada más.

1. Arriba a la derecha, tu perfil → **My Profile** → **API Tokens** → **Create Token** → **Create Custom Token**.
2. Nombre: `joda-publicar-tienda`.
3. Permisos: **Account** · **Cloudflare Pages** · **Edit**. Cuenta: la tuya.
4. **Create Token** y copiá el valor (se muestra una sola vez).

Tratalo como una contraseña bancaria: no lo pegues en chats, correos, el repositorio ni capturas. Si se filtra, en la misma pantalla se revoca («Roll» o «Delete») y se crea otro.

## 4. El dominio propio y HTTPS [JOSÉ: cuenta o credenciales]

Necesitás un dominio registrado a tu nombre (si todavía no lo tenés, comprarlo es un paso previo; un `.com.py` lo gestiona NIC.py o un revendedor, y un `.com` cualquier registrador). Lo que sigue lo apunta a la tienda.

1. En Cloudflare: **Add a domain** (agregar sitio) → escribí tu dominio (sin `www`) → plan **Free**.
2. Cloudflare muestra **dos servidores de nombres** (nameservers, algo como `xxx.ns.cloudflare.com`). Entrá al panel de **tu registrador** (donde compraste el dominio), buscá «Servidores de nombres / DNS / Nameservers» y reemplazá los actuales por esos dos.
3. Esperá a que Cloudflare diga **Active** (de unos minutos a un día; te avisa por correo). Hasta entonces el dominio sigue funcionando como antes.

Tu dirección pública (`SITE_URL`) es `https://<tu-dominio>`: sin `www`, sin barra final y con `https://`. Si preferís `www`, usá `https://www.<tu-dominio>` en todo el runbook y en el paso 9 agregá ese en lugar del dominio raíz. **Es la dirección que figurará en Google**: elegila una vez y no la cambies.

## 5. Guardar las credenciales en tu PC (nunca en el repo)

Creá el archivo `apps\storefront\.env.publish.local` (git lo ignora; no se sube a ningún lado) con este contenido, cambiando los tres valores:

```text
SITE_URL=https://<tu-dominio>
CLOUDFLARE_API_TOKEN=<el token del paso 3>
CLOUDFLARE_ACCOUNT_ID=<el Account ID del paso 2>
```

Opcional: `CLOUDFLARE_PAGES_PROJECT=<nombre>` si no querés el nombre por defecto (`joda-parfums`: minúsculas, números y guiones). Si ya definiste esas variables en la consola, ganan las de la consola.

## 6. Crear el proyecto en Cloudflare (una sola vez) [JOSÉ: cuenta o credenciales]

```powershell
pnpm storefront:publish --create-project
```

Usa la herramienta de Cloudflare (`wrangler`), que viene fijada en el proyecto. Si dice que el proyecto ya existe, está bien.

## 7. Ensayo general (no sube nada)

```powershell
pnpm storefront:publish --dry-run
```

Hace todo menos subir: revisa que no falte nada, genera el catálogo con el snapshot, arma el sitio en modo producción y lo audita. Tarda unos minutos. Si algo falta, **lo dice todo junto y no hace nada más**. Qué significa cada aviso:

| Aviso                                          | Qué hacer                                                                                                            |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| «Textos de negocio sin completar (N)»          | Completá esos campos en `business.ts` (paso 1) y repetí.                                                             |
| «SITE_URL: …»                                  | Falta la dirección o está mal: `https://`, sin ruta, dominio real. Revisá el archivo del paso 5.                     |
| «No existe el snapshot…»                       | Pasá la ruta: `pnpm storefront:publish --dry-run --snapshot "C:\ruta\snapshot.json"`.                                |
| «CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID» | En el ensayo es solo un aviso; para subir de verdad hay que completarlos (paso 5).                                   |
| Falló «Auditar el export»                      | El sitio armado tiene algo que no puede salir (marcador, costo, dirección de relleno…). El mensaje dice qué y dónde. |
| «out/ no se puede subir»                       | Hay en `out/` un archivo que nunca se sube (snapshot, secretos). Pedí ayuda: no debería pasar.                       |

El ensayo termina con «No se subió nada» cuando todo está bien.

## 8. Medir la velocidad con el catálogo real (antes de publicar)

Con el sitio ya armado por el ensayo:

```powershell
pnpm storefront:lighthouse --serve --runs 5
```

Tiene que dar **rendimiento ≥ 90 y accesibilidad ≥ 95** en inicio, catálogo, ficha y pedido (el inicio y la ficha son los de menos margen: ~91-92 con el catálogo real, y varía unos puntos según la carga de la PC; si queda justo por debajo, cerrá otros programas y repetí). Detalle: [storefront-seo-rendimiento.md](storefront-seo-rendimiento.md).

## 9. Publicar

Opcional pero recomendado la primera vez: un **ensayo en vivo** que sube a una dirección de prueba (`preview.<proyecto>.pages.dev`) sin tocar el sitio real. **Ojo: esa dirección es pública** (cualquiera que la conozca la abre y Google podría encontrarla); no la compartas ni la dejes publicada, y no pongas nada en ella que no sea para el público. Sus páginas dicen que su dirección canónica es la del dominio real:

```powershell
pnpm storefront:publish --preview
```

Para publicar de verdad:

```powershell
pnpm storefront:publish
```

Hace en orden: revisión de todo lo que falta, catálogo, armado del sitio con las exigencias de producción, auditoría, y subida de la carpeta `out/` (solo esa). Al terminar, el sitio responde en `https://<proyecto>.pages.dev`.

### Conectar el dominio propio [JOSÉ: cuenta o credenciales]

1. Cloudflare → **Workers & Pages** → tu proyecto (`joda-parfums`) → pestaña **Custom domains** → **Set up a custom domain**.
2. Escribí tu dominio (el de `SITE_URL`) → **Continue** → **Activate domain**. Como el DNS ya está en Cloudflare, crea el registro solo.
3. Esperá a que el estado pase a **Active** y el certificado HTTPS quede emitido (minutos).
4. Repetí con `www.<tu-dominio>` para que también funcione, y creá una regla para que `www` redirija al dominio principal: **Rules → Redirect Rules → Create rule** (si el nombre de host es `www.<tu-dominio>`, redirigir a `https://<tu-dominio>` con el estado 301, conservando la ruta).

### Forzar HTTPS

En el dominio (no en el proyecto): **SSL/TLS → Edge Certificates** → activar **Always Use HTTPS**. Activá **HSTS** más adelante, cuando hayas comprobado que todo anda por HTTPS (se puede, pero cuesta deshacerlo).

## 10. Verificar lo publicado

Automático (comprueba HTTPS, canónicas, sitemap, robots, páginas limpias y el 404):

```powershell
pnpm storefront:verify-live https://<tu-dominio>
```

Tiene que decir «Todo en orden». Después, lo que solo se prueba a mano, con el sitio ya publicado:

- [ ] Abrí una **ficha** de perfume en el celular: foto, formatos con precio, estado de disponibilidad, botón de agregar.
- [ ] **Pedido por WhatsApp con el número real**: bolsa → «Finalizar pedido» → «Enviar pedido por WhatsApp». Seguí la prueba completa de [storefront-textos-de-negocio.md](storefront-textos-de-negocio.md) (retiro y delivery, notas con símbolos, se lee bien en Android y iPhone). El mensaje tiene que llegar al WhatsApp del negocio.
- [ ] `https://<tu-dominio>/sitemap.xml` abre y lista las páginas con **tu dominio** (no `.invalid` ni `.pages.dev`).
- [ ] `http://<tu-dominio>` te lleva a `https://`; `www.` te lleva al dominio principal.
- [ ] **Search Console**: <https://search.google.com/search-console> → **Agregar propiedad** → **Dominio** → copiá el registro TXT y pegalo en Cloudflare (**DNS → Records → Add record**, tipo TXT) → **Verificar**. Después, **Sitemaps** → escribí `sitemap.xml` → **Enviar**. Google tarda días en mostrar las páginas; es normal.
- [ ] Compartí el enlace en WhatsApp o Instagram y mirá la vista previa (título y foto).

## Actualizar el catálogo

Cuando cambien productos, precios o stock en el sistema viejo:

1. Exportá un snapshot nuevo (como la vez anterior) y guardalo **fuera** del proyecto.
2. `pnpm storefront:publish --snapshot "C:\ruta\snapshot-nuevo.json"` (o actualizá `LEGACY_SNAPSHOT_PATH` en el archivo del paso 5).
3. Mirá la línea `Snapshot: …` que imprime el comando antes de generar el catálogo: dice qué archivo usa y de qué fecha es, y avisa si tiene más de 7 días. Si no es el que esperabas, cortá y pasá `--snapshot`. Orden de prioridad: `--snapshot`, luego `LEGACY_SNAPSHOT_PATH`, luego la copia de `joda-datos`.

**Qué se publica.** En el sistema viejo, un producto oculto no sale nunca y uno marcado visible sale siempre. Sin marca («automático»), los decants salen siempre (sin stock dicen «Consultar») y los sellados, testers y relojes solo con stock. El comando lista los decants que no salen y por qué.

**Género y tipo.** Se editan en `apps/storefront/src/config/perfume-categories.ts`, una línea por perfume. Un perfume nuevo sin línea se publica igual, fuera de esos dos filtros, y el comando lo avisa. Las que tienen `doubt` están por confirmar.

Si cambian textos de negocio, editá `business.ts` y publicá de nuevo. Cada publicación es un sitio completo nuevo; el anterior queda guardado para volver atrás.

**Productos cargados a mano.** `apps/storefront/src/config/static-products.ts` suma al snapshot lo que el v2 todavía no tiene (solo datos públicos: el repositorio es público). Si el producto ya está en el v2 se completa, nunca se duplica. Un decant sin precio sale como «Consultar precio», con botón de WhatsApp, y no entra a la bolsa. En los formatos con precio (las ofertas de la campaña) el precio de este archivo le gana al del v2, así que un cambio de precio de esos productos se hace acá. El comando avisa qué líneas ya se pueden borrar, en qué precios le gana al v2, qué hay que corregir en el v2 antes de tocar una línea (tamaño o concentración), qué ofertas no se aplican y si hay un posible duplicado. Leé esos avisos antes de publicar.

**Fichas unidas.** `apps/storefront/src/config/merged-slugs.ts` junta dos fichas del v2 en una. Cada línea lleva su redirección en `apps/storefront/public/_redirects` (un test verifica que coincidan).

## Ofertas de campaña

`pnpm --filter @joda/storefront campaign-check` (con el catálogo ya generado) dice qué ofertas y combos se publican y por qué no los demás. Una oferta sin destino en `config/campaign.ts` (`target: null`) no se activa sola: después de cargar el producto en el v2 hay que escribirle el destino.

**Al terminar la campaña, republicá** (la de Navidad vence el 01/01/2027 a las 23:59, hora de Paraguay: publicá de nuevo el 2/1 con `pnpm storefront:publish`; los productos de oferta quedan al precio «antes»). El navegador ya oculta lo vencido y vuelve al precio de catálogo, pero el HTML publicado durante la campaña sigue llevando las ofertas: quien entra sin JavaScript las ve hasta que se republica.

## Portadas de producto

La foto de un perfume sale de `apps/storefront/src/config/covers.ts` (no del v2; los relojes sí usan la del v2). Sin portada aprobada, sale el placeholder.

- **Aprobar una pendiente:** mirá `joda-images\Catalogo\_nuevas\_hoja-de-contacto.jpg`, agregá el slug a `APPROVED_COVERS` (una línea), corré `pnpm storefront:covers` y guardá en git las WebP nuevas de `apps/storefront/covers/`. El número de cada ítem de la hoja no cambia: lo aprobado o resuelto queda marcado y lo nuevo se suma al final (`item` en la configuración).
- **Portada nueva o cambiada:** agregala o corregila en `COVERS` y corré `pnpm storefront:covers`. Si `joda-images` no está en el Escritorio, pasá `--images <ruta>` o definí `JODA_IMAGES_DIR`.
- **Nombre mal cargado en el v2:** `apps/storefront/src/config/name-overrides.ts` cambia el nombre que se muestra, sin cambiar el slug. Si después se corrige en el v2, el slug cambia: sacá la línea y actualizá las claves de `src/config`.
- **Componer una que falta** (mismo molde, con la foto real del frasco): sumala a `PENDING_COVERS` y corré `pnpm storefront:compose-cover --jobs trabajos.json`, con `[{ "slug": "…", "bottle": "Fotos Catalogo Joda/x.png" }]`. Un tester lleva su caja tester: `"withBox": true` para una foto de frasco y caja juntos, y `"cut"` (contornos en píxeles de la foto) para sacarle un fondo de color o carteles. Sellados y testers nuevos van con frasco solo sobre blanco (la caja tester queda como excepción en fotos existentes).

## Revertir una publicación

Cloudflare guarda cada subida. Para volver a la anterior: **Workers & Pages** → tu proyecto → **Deployments** → la versión buena → **⋯** → **Rollback to this deployment**. Es inmediato. Si el problema es un dato (un precio mal), corregí el origen y volvé a publicar.

## Si algo falla

| Síntoma                                              | Causa probable y solución                                                                                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `Authentication error` o `Invalid access token`      | El token está mal copiado, venció o no tiene el permiso **Cloudflare Pages: Edit**. Creá otro (paso 3) y actualizá el archivo del paso 5. |
| `Project not found`                                  | Falta el paso 6, o `CLOUDFLARE_PAGES_PROJECT` no coincide con el nombre del proyecto.                                                     |
| El dominio dice «Pending» o da error de certificado  | Los servidores de nombres todavía no cambiaron (paso 4), o el dominio no está agregado en **Custom domains**. Esperá y revisá el estado.  |
| `verify-live` marca `http:// redirige a https://`    | Activá **Always Use HTTPS** (paso 9).                                                                                                     |
| `verify-live` marca páginas con marcadores o muestra | Se publicó con un catálogo o textos de prueba. Corré de nuevo `pnpm storefront:publish` (el comando impide eso; si pasó, avisá).          |
| Una página nueva no aparece                          | Cada producto sale en la publicación siguiente al cambio del catálogo; hay que volver a publicar.                                         |

## Seguridad: lo que nunca se hace

- El token de Cloudflare y el Account ID solo viven en tu PC (`.env.publish.local` o la consola). No van al repositorio, al CI ni a ningún chat. El script nunca los imprime y solo se los pasa a `wrangler` (el resto de los programas que corre no los ve, ni ven otras variables de tu PC). `wrangler` oculta el token, pero en un mensaje de error puede mostrar el Account ID: no pegues esos mensajes en lugares públicos.
- El snapshot (clientes, costos, proveedores) nunca se copia al proyecto ni se sube: el sitio solo contiene lo público (nombre, marca, descripción, formatos con precio, disponibilidad e imágenes), y la auditoría corta la publicación si aparece otra cosa.
- No se guardan datos de clientes: el pedido viaja por WhatsApp.

## Límites y costos

Cloudflare Pages (plan gratis): sin costo por tráfico, hasta 20 000 archivos por sitio y 25 MiB por archivo. La tienda hoy tiene unos 900 archivos y ~19 MB. El dominio es el único gasto (su renovación anual en el registrador).
