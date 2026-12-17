# AGENTS.md

Contexto del proyecto para Claude (orquestador y subagentes). Se lee al inicio de cada sesión.
Si algo acá contradice tu criterio general, **gana esto**. Si algo acá contradice un ADR, gana el ADR y hay que corregir este archivo.

---

## Qué es JODA Parfums

Ecosistema ERP + e-commerce para una perfumería y relojería de nicho en Encarnación, Paraguay. Migra desde una PWA offline-first (React + Dexie/IndexedDB, sin backend) a una plataforma cloud desacoplada.

**Cuatro piezas:** storefront público (Next.js), backoffice/ERP (React+Vite), API central (Fastify+tRPC, único origen de escritura), PostgreSQL como fuente de verdad.

**Lo que hace único a este dominio:** se venden fracciones de perfume ("decants"). Un frasco de 125 ml se abre y se vende de a 5, 10 o 30 ml, descontando mililitros y merma de un lote con costo real de importación. Ningún ERP comercial resuelve esto. Es el corazón del sistema y el lugar donde los errores cuestan plata.

---

## Documentación

Antes de trabajar en un área, leé lo que corresponde. **No inventes decisiones que ya están tomadas.**

| Documento                                         | Cuándo leerlo                                                         |
| ------------------------------------------------- | --------------------------------------------------------------------- |
| `docs/architecture/JODA_Arquitectura_v5_Final.md` | Referencia maestra. Ante cualquier duda estructural.                  |
| `docs/adr/*.md`                                   | 27 decisiones cerradas, con su fundamento. **No las reabras.**        |
| `GLOSARIO.md`                                     | Siempre. Define el lenguaje ubicuo del dominio.                       |
| `docs/domain-rules.md`                            | Antes de tocar costeo, decants, merma, IVA o contabilidad.            |
| `docs/data-model.md`                              | Antes de tocar el esquema.                                            |
| `docs/api-conventions.md`                         | Antes de agregar endpoints.                                           |
| `docs/frontend-spec.md`                           | Antes de tocar interfaz, estilos, SEO o `packages/ui`.                |
| `docs/security-spec.md`                           | Antes de tocar auth, permisos o RLS.                                  |
| `packages/db/README.md`                           | Antes de escribir una migración.                                      |
| `docs/runbooks/entorno-local.md`                  | Para levantar el entorno local, entrar al admin y correr el humo e2e. |
| `docs/backlog.md` + `docs/wp/WP-<id>.md`          | Para tomar un WP: la fila del índice y su archivo (ver más abajo).    |

**Cómo se toma un WP (lectura acotada, menos de 60 KB).** `docs/backlog.md` es un índice de una línea por WP: no se lee entero, se busca la fila con `grep "WP-<id>" docs/backlog.md`. El detalle del WP (criterio de aceptación, decisiones, notas) está en `docs/wp/WP-<id>.md` si está abierto y en `docs/wp/cerrados/WP-<id>.md` si está hecho (con su resolución en 15 líneas y el enlace a sus PR). De los demás documentos de la tabla se leen **solo las secciones que el archivo del WP cite**, ubicadas con `grep -n`; nunca un documento entero. Los archivos de `docs/wp/cerrados/` no se leen salvo que el WP los cite, y `docs/runbooks/archivo/` es historia. Las dependencias se verifican en la columna de estado del índice.

Además, `.claude/rules/` contiene reglas con alcance por ruta que se cargan solas cuando trabajás con archivos que coincidan. Llevan los no negociables de cada área; la profundidad sigue estando en los documentos de arriba. Los seis archivos son estos. Claude Code carga cada uno solo cuando tocás un archivo de su alcance; si vas a trabajar un área sin haber abierto todavía un archivo suyo, leé el que corresponda antes de tocarla:

| Archivo                      | Alcance (paths)                                                                   | Qué cubre                                                                                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.claude/rules/domain.md`    | `packages/domain/**/*.ts`                                                         | Pureza mecánica (sin Prisma, React, `fetch`, `Date`, `Math.random`, etc.), `Result` vs. excepción, `Money`/`Quantity` en vez de `number`, dónde vive el redondeo, umbrales de cobertura 100% por módulo.                |
| `.claude/rules/database.md`  | `packages/db/**`                                                                  | SQL-first: prohibición de `prisma migrate dev` y de editar `schema.prisma` a mano o una migración ya aplicada, `tenant_id` obligatorio en tabla nueva, triggers solo para invariantes, expand/contract.                 |
| `.claude/rules/api.md`       | `apps/api/**/*.ts`                                                                | Rol `joda_api` (`NOBYPASSRLS`, nunca `service_role` en runtime), `set_config` con tercer parámetro `true`, 404 en vez de 403, capas router/service/repository/domain, bloqueo de lotes en orden ascendente de `lot_id`. |
| `.claude/rules/frontend.md`  | `apps/storefront/**`, `apps/admin/**`, `packages/ui/**`                           | Server components por defecto y `"use client"` lo más abajo posible, presupuesto de rendimiento, formateo solo desde `packages/ui/format`, stock mostrado como estado, defaults visuales genéricos prohibidos.          |
| `.claude/rules/contracts.md` | `packages/contracts/**/*.ts`                                                      | Zod `.strict()` en todo esquema, dinero como `string` (nunca número), DTOs públicos y administrativos como esquemas distintos con su test de claves prohibidas.                                                         |
| `.claude/rules/testing.md`   | `**/*.test.ts`, `**/*.test.tsx`, `**/*.spec.ts`, `e2e/**`, `packages/db/tests/**` | Cada `describe` cita la regla (`RN-XXX-nn`) que verifica, sin lógica dentro del test, determinismo (reloj e ids inyectados), integración con Postgres real vía Testcontainers.                                          |

## Herramientas

Se trabaja solo con Claude: una carpeta principal en `main` más los worktrees de los subagentes (ver «Carpeta principal compartida» y «Modo bloque autónomo» más abajo).

- **Claude Code** carga `AGENTS.md` (vía el import de `CLAUDE.md`) y los archivos de `.claude/rules/` que coincidan por ruta. Las skills (`.claude/skills/`: `tomar-wp`, `revisar-pr`), los subagentes (`.claude/agents/`: `desarrollo`, `revisor`, `revisor-critico`, `mecanico`, `auditor-bloque`, cada uno con su modelo y esfuerzo en el frontmatter) y los hooks están configurados en `.claude/`.
- **Los guardas mecánicos** —prettier automático, bloqueo de `prisma migrate`, bloqueo de edición de migraciones aplicadas— son hooks de `.claude/settings.json`: se aplican solos, en la sesión principal y en los subagentes. Los hooks de git (`commit-msg`, `pre-push`) también protegen, porque son de git y no del agente.
- **Next.js 16 escribe `AGENTS.md`/`CLAUDE.md` por su cuenta.** Su feature `agentRules` regenera esos dos archivos dentro de `apps/storefront/` en cada `next dev`/`next build` (ver `node_modules/next/dist/server/lib/generate-agent-files.js`), compitiendo con este archivo como fuente única de reglas para agentes. Desactivada con `agentRules: false` en `apps/storefront/next.config.ts` (WP-A02) — si alguien actualiza Next sin saber de esa opción, o la borra al tocar `next.config.ts` por otro motivo, el archivo reaparece en silencio en el próximo `dev`/`build`. Verificar que siga en `false` si ese archivo cambia.

---

## Estructura del repositorio

```
apps/
  storefront/   Next.js App Router · público · SSR/ISR
  admin/        React 19 + Vite · privado
  api/          Fastify + tRPC · ÚNICO ESCRITOR
packages/
  contracts/    Zod + tipos tRPC — fuente de verdad de tipos
  domain/       lógica pura, SIN I/O
  db/           migraciones SQL + seed + ETL + schema.prisma
  ui/           design system compartido
  sdk/          cliente tipado
  config/       tsconfig · eslint · tailwind
infra/          supabase · docker · deployment
docs/           architecture · adr · runbooks
```

---

## Comandos

```bash
pnpm install
pnpm dev                 # todos los apps
pnpm dev --filter=api    # uno solo
pnpm dev:setup            # entorno local completo: Docker, .env.local, db:reset, usuarios y datos de muestra
pnpm dev:totp <rol>      # código del segundo factor de un usuario de prueba
pnpm e2e:smoke           # humo de punta a punta (Playwright)
pnpm storefront:catalog  # catálogo público del storefront desde el snapshot del v2 (--snapshot <ruta>)
pnpm build
pnpm test                # vitest en todos los paquetes
pnpm test:domain         # solo packages/domain (rápido, corré esto seguido)
pnpm lint
pnpm typecheck

# base de datos
pnpm db:migrate          # aplica migrations/*.sql en orden
pnpm db:seed
pnpm db:pull             # regenera schema.prisma por introspección
pnpm db:test             # smoke_business_flow.sql + invariants.sql
pnpm db:reset            # drop + create + migrate + seed
```

---

## Reglas no negociables

Estas no son preferencias de estilo. Romper cualquiera de ellas produce pérdida de datos, fuga de información o descuadre contable.

### Inventario

- **Nunca `UPDATE stock SET cantidad = ...`.** El inventario es un ledger append-only (`inventory_movements`). El saldo es una proyección derivada. Corregir un error es insertar un movimiento de ajuste, jamás editar uno existente.
- **Nunca mezcles unidades de medida en un lote.** Un lote es `unit` o es `ml`, para siempre. Abrir un frasco es una _conversión_ entre dos lotes (ADR-009), no un cambio de estado.
- **Todo movimiento de salida registra sus capas de costo** en `movement_cost_allocations`. Sin eso el COGS es una aproximación y no cierra contra contabilidad.

### Dinero

- **Los guaraníes son `bigint` de unidades enteras.** Nunca `float`, nunca `numeric(x,2)`, nunca `number` de JavaScript para acumular.
- **Toda operación en moneda extranjera guarda cuatro campos:** `amount_minor`, `currency`, `fx_rate_to_pyg`, `amount_pyg`. El último es un snapshot, no un cálculo en vivo.
- **El redondeo vive en un solo lugar:** `packages/domain/src/shared/money.ts` y su espejo `app.round_pyg()`. Si escribís `Math.round` sobre un importe fuera de ahí, está mal.
- **IVA paraguayo va sobre precio con impuesto incluido:** 10% = total/11, 5% = total/21. Nunca `total * 0.10`.

### Seguridad

- **Solo `apps/api` escribe en la base.** El storefront lee vistas estables (`v_catalog_*`), nunca tablas. Excepción temporal ([ADR-027](docs/adr/027-storefront-temporada.md)): la tienda de temporada (bloque S, Fase 1) es un export estático que lee un catálogo generado desde el snapshot del v2, sin base de datos; la Fase 2 (bloque G) vuelve a esta regla.
- **Tres roles de base, y cada uno tiene su lugar.** `joda_api` (`NOBYPASSRLS`) para el runtime de la API; `joda_readonly` para la lectura del catálogo público desde el storefront, limitado a las vistas de `public`; `service_role` **solo** para migraciones y ETL desde CI. Nunca uses `service_role` ni el owner de las tablas en código de runtime: con credencial privilegiada RLS no se evalúa y toda la capa de aislamiento desaparece.
- **Toda transacción abre con `set_config('app.user_id'|'app.tenant_id'|'app.audience'|'app.session_id', ..., true)`.** El `true` final es obligatorio: hace el valor local a la transacción para que no se filtre por el pool.
- **Rutas administrativas no autorizadas devuelven 404, no 403.**
- **Los permisos no van en el JWT.** Se resuelven server-side con caché en Redis.
- **El número de tarjeta nunca toca este sistema.** Checkout hospedado. Solo se guardan `card_last4` y `card_brand`.
- **Los DTO públicos y administrativos son schemas Zod distintos**, no el mismo con campos opcionales. Costos, proveedores y márgenes jamás salen en una respuesta pública.

### Base de datos

- **SQL-first.** Las migraciones son SQL escrito a mano en `packages/db/migrations/`. `schema.prisma` se regenera con `pnpm db:pull`. **Nunca uses `prisma migrate dev`** ni edites `schema.prisma` a mano.
- **Triggers solo para invariantes**, nunca para lógica de negocio. Qué lote consumir, cómo prorratear un flete, qué asiento generar: eso va en `packages/domain` en TypeScript.
- **Migraciones expand/contract.** Nunca `DROP COLUMN` en el mismo deploy que deja de usarla.
- **`tenant_id` en toda tabla nueva**, sin excepción.

### Código

- **`packages/domain` no importa nada con I/O.** Ni Prisma, ni React, ni `fetch`, ni `process.env`. Si necesitás datos, se pasan por parámetro.
- **`packages/contracts` es la única fuente de verdad de tipos.** Todo body/query/param se valida con Zod `.strict()`.
- **`apps/*` no se importan entre sí.** Si dos apps necesitan lo mismo, va a `packages/`.
- **`$queryRawUnsafe` está prohibido** y el lint falla el build. Para SQL crudo, `Prisma.sql` con placeholders.
- **Sin `localStorage` para tokens.** Cookies `httpOnly`.

### Frontend

- **Componentes de servidor por defecto** en el storefront. `"use client"` lo más abajo posible del árbol.
- **Toda imagen lleva `width` y `height`** (o `aspect-ratio`). Sin eso hay salto de layout.
- **El formateo de guaraníes, cantidades y fechas sale de `packages/ui/format`**, nunca de un `toLocaleString` suelto.
- **Los formularios usan los esquemas Zod de `packages/contracts`**, nunca una copia.
- **El stock se muestra como estado** (Disponible / Últimas unidades / Agotado), nunca como cantidad exacta.
- **Framer Motion fuera del camino crítico del storefront.** Pesa 30–50 kB y fuerza `"use client"`.
- **El presupuesto de rendimiento bloquea la fusión**, igual que un test que falla.

---

## Cómo verificar tu trabajo

No des una tarea por terminada sin esto:

1. `pnpm typecheck && pnpm lint` — en verde.
2. `pnpm format:check` — en verde. No es decorativo: si queda en rojo por defecto, nadie distingue lo preexistente de lo que rompiste vos.
3. `pnpm test` — en verde. Si tocaste `packages/domain`, agregaste tests.
4. Si tocaste el esquema: `pnpm db:reset && pnpm db:test`. Las pruebas de invariantes existentes (todas las de `packages/db/tests/invariants.sql`; el número vigente está en `packages/db/README.md`) tienen que seguir pasando, y agregaste una por cada invariante nuevo.
5. Si tocaste código que **escribe** en el ledger o genera asientos (`apps/api`, ETL): verificá que `v_balance_drift` devuelva cero filas y que los asientos cuadren. No aplica a lógica pura de dominio (`packages/domain`), que no tiene forma de escribir nada.
6. Si tocaste algo que un ADR menciona, releé el ADR y confirmá que no lo violaste.

---

## Cómo trabajar

- **Toda tarea empieza creando la rama. Nunca trabajes sobre `main`.**
- **Preguntá antes de asumir una regla de negocio.** Este dominio tiene reglas contraintuitivas (la merma tiene tres componentes, la seña es pasivo, el frasco abierto no se vende sellado). Si `docs/domain-rules.md` no la cubre, preguntá en lugar de inventar. Una regla inventada que parece razonable es peor que una pregunta.
- **Alcance acotado.** Una tarea, un PR. Si mientras trabajás encontrás otro problema, anotalo y seguí; no lo arregles de paso.
- **No refactorices lo que no pediste tocar.**
- **Cambios de esquema: siempre una migración nueva.** Nunca edites una migración ya aplicada.
- **Si una decisión te parece equivocada, decilo.** Los ADRs se pueden reemplazar con otro ADR, pero no se ignoran en silencio. Argumentá primero, cambiá después.
- **Español para nombres de negocio en documentación y UI; inglés para identificadores de código y base de datos.** El `GLOSARIO.md` mapea ambos.

### Carpeta principal compartida

Varias sesiones o bloques pueden correr en paralelo sobre el mismo disco, así que la carpeta principal del repo es de todos y no es de nadie:

- **Queda SIEMPRE en la rama `main`.** Nunca `git switch`, `checkout`, `commit`, `stash` ni `reset` ahí. Lo único permitido es `git fetch` y `git pull --ff-only`, entre un WP y el siguiente (nunca en medio de uno).
- **Los merges se hacen con `gh` desde la carpeta principal**, que no toca el checkout.
- **Todo el trabajo va en worktrees `../joda-wt/<bloque>-<wp>`**, creados desde `origin/main` por los subagentes. Cada subagente borra SOLO su worktree, su rama y sus contenedores; nunca se borra, mueve ni desregistra un worktree que no creó el propio bloque.
- **Contenedores de prueba con nombre único** (`joda-<bloque>-<wp>-pg`) y puertos propios. El entorno de desarrollo de José usa 55432 (Postgres) y 6379 (Redis): no se toca.
- **Logs temporales dentro del worktree** (`.tmp/`, no versionado), nunca sueltos en `joda-wt/`.
- **Borrar un worktree en Windows:** `git worktree remove --force` y, si falla por rutas largas, `cmd /c rmdir /s /q <ruta>` y `git worktree prune`.

### Modo bloque autónomo

El humano entrega un «bloque» (lista ordenada de WPs) y el trabajo avanza sin pedir confirmación paso a paso. El detalle (estructura del encargo, reanudación con archivo de estado, plantilla, ciclo por WP, ajustes de eficiencia) está en `docs/runbooks/prompts-playbook.md` §8; acá van las reglas que no se negocian:

- **El orquestador no implementa.** Por cada WP lanza un subagente de DESARROLLO (agente `desarrollo`; worktree propio, verificación local mínima, un solo push, PR con descripción completa, `gh pr checks --watch` en 0; NO fusiona) y después un subagente REVISOR independiente (`revisor` o `revisor-critico`, según el nivel) que clasifica los hallazgos como bloqueante, media o baja. El orquestador deja su estado en `../joda-wt/ESTADO-<bloque>.md` (fuera del repo) para poder reanudarse.
- **Las correcciones las hace el MISMO subagente de desarrollo** (se lo retoma con `SendMessage`); el revisor hace una ronda acotada a los commits nuevos. Máximo 3 rondas en CRÍTICO y 2 en NORMAL: si tras la última persiste un bloqueante, el WP queda BLOQUEADO (se registra y se sigue). Las bajas triviales se corrigen; las demás van al backlog como WP con ID libre, verificado en `origin/main` y en las ramas remotas.
- **El merge lo hace el orquestador** desde la carpeta principal: `gh pr merge <n> --merge`, sin `--delete-branch`; después se borra la rama remota, el worktree y los contenedores, y `git pull --ff-only`. `main` está protegida (1 aprobación requerida y la única cuenta es la autora): `--admin` solo si José lo autorizó explícitamente para ese bloque.
- **Decisiones de negocio: el bloque no se detiene.** Se elige la opción más restrictiva y fácil de revertir y se registra como fila en `docs/decisiones/WP-<id>.md` (WP · pregunta · opción elegida · alternativa · cómo revertir), más la fila del WP en el índice `docs/decisiones-provisionales.md`, dentro del PR (`pnpm check:decisiones` lo verifica). Esto reemplaza al «preguntá antes de asumir» de arriba solo mientras corre un bloque autónomo; fuera de él, se pregunta.
- **Paradas duras** (las únicas razones para detener un bloque): CI de `main` en rojo que el bloque no causó; hacen falta credenciales o cuentas externas; una acción destructiva fuera de los worktrees del bloque; un cambio que debilite RLS, permisos o el manejo de secretos.
- **Cierre del bloque:** el agente `auditor-bloque` audita `git diff <SHA_INICIO>..origin/main` (backlog y docs sin contradicciones, decisiones registradas, migraciones nuevas solo si el bloque las tenía), se corre el entorno de punta a punta en un worktree limpio y se entrega un reporte: tabla WP · PR · commit de merge · rondas · estado, bloqueos, decisiones provisionales, WPs nuevos y pasos para que José pruebe.

### Niveles de proceso

El orquestador clasifica cada WP al tomarlo. El nivel fija el agente, el revisor y las rondas (la tabla de modelos y esfuerzo está en `docs/runbooks/prompts-playbook.md` §8.5; cada agente declara su modelo y esfuerzo en `.claude/agents/`).

- **CRÍTICO** si toca **migraciones, RLS o permisos; costos, COGS o dinero; auth o secretos; bloqueos o concurrencia.** Desarrollo `desarrollo` (sonnet, `high`), revisor `revisor-critico` (sonnet, `xhigh`), hasta 3 rondas; las mutaciones sobre los invariantes y guardas nuevos (máximo 5) solo valen en este nivel.
- **NORMAL** si es API o UI sin dinero, permisos ni base de datos. Desarrollo `desarrollo`, revisor `revisor` (sonnet, `medium`), hasta 2 rondas.
- **LIVIANO** si es pulido, documentación o refactor sin cambio de comportamiento. Se agrupan por módulo en un solo PR (hasta 6 WPs o ~400 líneas, un commit por WP), desarrollo `mecanico` (haiku, `low`) o `desarrollo` si hay código, una sola ronda de `revisor` y solo si el PR toca código, sin mutaciones. **Si toca dinero, permisos, base de datos o concurrencia, se reclasifica CRÍTICO** y sale del grupo.
- Ante la duda entre dos niveles, el más alto. El agente de desarrollo que descubre que el WP es de un nivel mayor lo avisa en su informe.

---

## Estado actual

El estado de cada bloque (A a H, más el bloque S de la tienda de temporada) y de cada WP vive en `docs/backlog.md` (índice, una línea por WP) y en `docs/wp/`, que son la fuente única: acá no se duplica.

El sistema v2 (Dexie) sigue en producción hasta el bloque F. Nada de lo que se escriba acá lo afecta: el ETL solo lee.

---

## Pendientes que bloquean decisiones

1. **Grupo SIFEN del RUC de JODA.** Determina si la facturación electrónica entra al MVP.
2. **Validación del plan de cuentas con el contador.** El de `packages/db/seed/` es una base razonable, no una verdad revelada.
3. **PITR contratado y simulacro de restauración** antes de migrar datos reales.
