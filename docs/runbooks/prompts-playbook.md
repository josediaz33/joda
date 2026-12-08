# Playbook de Prompts

Lo vigente para avanzar el proyecto con Claude: los prompts auxiliares que se siguen usando (§4), los puntos donde hay que frenar (§7) y el **modo bloque autónomo** (§8), con su plantilla de encargo. Las sesiones escritas de los bloques A a E, las trampas por área y la versión previa de estas reglas son historia: están en [`archivo/prompts-playbook-historico.md`](archivo/prompts-playbook-historico.md) y **no se leen para tomar un WP** (la profundidad de cada WP está en `docs/wp/WP-<id>.md`).

**Regla de oro: una sesión, un paquete de trabajo.** Sesiones que abarcan tres paquetes producen PRs que nadie puede revisar y decisiones que nadie tomó conscientemente. La única excepción son los WPs LIVIANOS agrupados (§8.5).

---

## 4. Prompts auxiliares

### 4.1 Verificación antes de cerrar

Al final de cada sesión, antes del PR:

```
Antes de dar esto por terminado, recorré la lista de CLAUDE.md
"Cómo verificar tu trabajo" y reportame el resultado de cada punto,
uno por uno, con la salida real de los comandos.

Después revisá la lista de docs/engineering-principles.md
"Antes de abrir un PR" y decime honestamente cuáles no cumplís.

Confirmá también que el trabajo está en una rama propia, creada antes
de empezar, y commiteado — no suelto en el árbol de trabajo sobre main.

Si algo no está, no lo arregles todavía: listalo primero.
```

Pedir el listado antes del arreglo evita que corrija tres cosas de apuro y rompa una cuarta.

### 4.2 Revisión cruzada

En un **subagente revisor en contexto limpio** (agente `revisor` o `revisor-critico`, skill `revisar-pr`), sin el contexto de quien escribió el código:

```
Revisá el PR de la rama <rama> como si no lo hubieras escrito vos.

Leé CLAUDE.md, docs/engineering-principles.md y los documentos del área
que toca el cambio.

Decime, en este orden:
1. ¿Resuelve el problema declarado en el PR?
2. ¿Viola alguna regla no negociable de CLAUDE.md o algún ADR? Citá cuál.
3. ¿Los tests prueban comportamiento o implementación?
4. ¿Qué no va a entender alguien que lea esto en seis meses?
5. Verificá las afirmaciones sobre el esquema, los documentos o el
   comportamiento de terceros que haga el código o el PR. No las des por
   buenas: abrí packages/db/migrations, los tests SQL y los documentos
   citados, y confirmá que dicen lo que el PR dice que dicen. Si el PR toca
   `.claude/settings.json` o los scripts de `scripts/hooks/`, esto incluye
   verificar que cada guarda tenga un test que confirme que BLOQUEA el caso
   que dice bloquear, no solo que corre sin explotar — un guarda roto falla
   permitiendo, en silencio, y ese es el peor modo de falla posible para un
   hook de seguridad.
6. Si el PR declara algo como "anotado en el backlog", "pendiente de otra
   WP" o "fuera de alcance", verificá que exista realmente, con ID y
   criterio de aceptación. Un comentario que promete una WP inexistente es
   peor que un pendiente declarado.
7. Si algo no se puede verificar con la evidencia disponible, decilo así.
   No completes con la explicación más plausible.

No arregles nada. Solo reportá.
```

Que sea un contexto limpio importa: un agente que acaba de escribir el código está sesgado a validarlo. Por eso el revisor nunca es la misma conversación que el desarrollador, aunque ambos sean Claude. El CI verifica que el código funcione; la revisión verifica que sea el correcto, y ningún pipeline contesta la segunda pregunta.

El circuito es de una sola vía: el revisor solo reporta. Los hallazgos vuelven al subagente de desarrollo (se lo retoma con `SendMessage`), que es el que tiene la rama y el contexto de por qué cada cosa quedó como quedó. Una vez entregado el análisis, el revisor se cierra; si hace falta una segunda ronda, es una pasada acotada a los commits nuevos (§8).

---

## 7. El punto donde hay que frenar

Momentos en los que la sesión se detiene y decide José, no el agente:

- **WP-A10b, casos reales del dataset dorado.** Los valores esperados salen de la operación real (planillas de costos, ventas históricas del v2). Si los genera el código, los tests miden contra sí mismos.
- **WP-D08, la reconciliación.** El reporte tiene que cerrar con tolerancia cero en stock, caja y señas. Si no cierra, el corte no procede; ningún agente decide que una diferencia «es aceptable».
- **WP-Gc01, el contenido de las fichas.** Las descripciones propias las escribe José. Un agente puede ayudar a redactar a partir de sus notas, pero no inventar cómo proyecta un perfume.
- **WP-F03, el corte.** Decisión de negocio con ventana de indisponibilidad: se ejecuta con el guion en la mano y con José mirando.

---

## 8. Modo bloque autónomo

Un «bloque» es una lista ordenada de WPs que José entrega de una vez y que avanza sin pedirle confirmación paso a paso. Las reglas que no se negocian están en `AGENTS.md` (§Carpeta principal compartida, §Modo bloque autónomo y §Niveles de proceso); acá va el cómo: la estructura, el ciclo, la plantilla del encargo y los ajustes de eficiencia.

### 8.1 Estructura de un encargo de bloque

- **El orquestador** es la sesión que recibe el bloque. **No implementa**: lanza subagentes, lee sus informes, fusiona y lleva el registro (tabla de WPs, bloqueos, decisiones provisionales, WPs nuevos) en su archivo de estado (§8.2).
- **Un subagente de DESARROLLO por WP** (agente `desarrollo`, o `mecanico` para lo LIVIANO sin lógica). Recibe el encargo común (§8.3) más el WP. Trabaja en su worktree `../joda-wt/<bloque>-<wp>`, hace la verificación local mínima, un solo push, abre el PR con descripción completa y espera `gh pr checks <n> --watch` en 0. No fusiona.
- **Un subagente REVISOR por WP** según el nivel del WP (`AGENTS.md` §Niveles de proceso): `revisor-critico` para CRÍTICO, `revisor` para NORMAL, ninguno o `revisor` para LIVIANO. Skill `revisar-pr`, contexto limpio, las siete preguntas de §4.2. Solo reporta y clasifica cada hallazgo como **bloqueante**, **media** o **baja**.
- **Una auditoría de cierre** por bloque (agente `auditor-bloque`, §8.4).

### 8.2 Ciclo por WP y reanudación

1. El orquestador verifica que `main` está en verde y que la carpeta principal sigue en `main` (`git fetch` y `git pull --ff-only` entre WPs, nunca en medio de uno).
2. Clasifica el WP (CRÍTICO, NORMAL o LIVIANO) y lanza el subagente de desarrollo; este entrega PR, rama y worktree.
3. Lanza el revisor que corresponde; recibe los hallazgos clasificados.
4. **Correcciones: las hace el MISMO subagente de desarrollo**, retomado con `SendMessage` (ya tiene el contexto de por qué cada cosa quedó como quedó). El revisor hace una ronda acotada a los commits nuevos.
5. **Máximo 3 rondas en CRÍTICO y 2 en NORMAL.** Si tras la última persiste un bloqueante, el WP queda **BLOQUEADO**: se registra y se sigue con el siguiente. Las bajas triviales se corrigen; las demás van al backlog como WP con ID libre, verificado en `origin/main` y en las ramas remotas.
6. **El merge lo hace el orquestador** desde la carpeta principal: `gh pr merge <n> --merge`, sin `--delete-branch`. Después se borran la rama remota, el worktree y los contenedores del WP, y se corre `git pull --ff-only`. `main` está protegida (1 aprobación requerida y la única cuenta es la autora): `--admin` solo se usa si José lo autorizó explícitamente para ese bloque.
7. **Decisiones de negocio: el bloque no se detiene.** Se elige la opción más restrictiva y fácil de revertir y se registra como fila en `docs/decisiones/WP-<id>.md` (WP · pregunta · opción elegida · alternativa · cómo revertir), más la fila del WP en el índice `docs/decisiones-provisionales.md`, dentro del PR (`pnpm check:decisiones` lo verifica).
8. **Paradas duras** (las únicas razones para detener un bloque): CI de `main` en rojo que el bloque no causó; hacen falta credenciales o cuentas externas; una acción destructiva fuera de los worktrees del bloque; un cambio que debilite RLS, permisos o el manejo de secretos.

**Reanudación: archivo de estado fuera del repo.** El orquestador mantiene `../joda-wt/ESTADO-<bloque>.md` (junto a los worktrees, nunca dentro de un repo ni versionado) y lo actualiza después de cada paso que cambia algo (PR abierto, revisión recibida, ronda cerrada, merge). Si la sesión del orquestador se corta, una sesión nueva retoma leyendo ese archivo y `gh pr list`, sin reconstruir nada de memoria. Contenido mínimo:

```
# ESTADO — Bloque <n>
SHA_INICIO: <sha de origin/main al arrancar>   Admin autorizado: sí/no
Encargo común: <ruta del archivo>              Última actualización: <fecha y hora>

| WP | Nivel | PR | Rama | Worktree | Agente de desarrollo (id) | Ronda | Estado | Siguiente paso |

Bloqueos: ...
Decisiones provisionales (WP · pregunta · opción): ...
WPs nuevos (ID · por qué): ...
```

Estados: `pendiente`, `en desarrollo`, `en revisión`, `en correcciones`, `listo para merge`, `fusionado`, `BLOQUEADO`. El id del agente de desarrollo permite retomarlo con `SendMessage`; si ya no existe, se lanza uno nuevo con el PR y la rama como contexto.

### 8.3 Plantilla del encargo común

Un archivo (en el scratchpad del orquestador, no versionado) que cada subagente de desarrollo lee primero. Estructura:

```
# Encargo común — Bloque <n> (modo bloque autónomo)
Respondé siempre en español. Mensajes cortos: el detalle vive en el PR.

## Contexto
- Repo y carpeta principal; leé AGENTS.md. Tomar un WP: grep de su fila en
  docs/backlog.md (el índice), leer docs/wp/WP-<id>.md y, de los demás
  documentos, solo las secciones que ese archivo cite (grep -n). Nunca el
  índice ni un documento entero.
- Qué otros bloques corren en paralelo, en el mismo disco y con el mismo Docker.
- Ruta de gh si no está en el PATH.

## Reglas duras del bloque
1. Qué NO se toca (migraciones si el carril DB es de otro bloque; módulos que
   otro bloque está cambiando). Si el WP lo necesita: BLOQUEADO, se reporta y se frena.
2. Carpeta principal: siempre en main. Nunca switch, checkout, commit, stash ni
   reset ahí; solo git fetch. Todo el trabajo va en el worktree propio.
3. Worktree: git worktree add ../joda-wt/<bloque>-<wp> -b <rama> origin/main.
   Se borra SOLO el propio (worktree, rama y contenedores), nunca otro.
4. Contenedores: nombre único joda-<bloque>-<wp>-pg y puerto propio de un rango
   reservado al bloque; no se tocan los de desarrollo (55432, 6379) ni los de otros.
5. Sin líneas de atribución en commits ni en la descripción del PR.
6. Decisiones de negocio: no parar; opción más restrictiva y reversible,
   registrada en docs/decisiones/WP-<id>.md (con su fila en el índice
   docs/decisiones-provisionales.md) dentro del PR.
7. Paradas duras (las de §8.2).
8. docs/backlog.md es un índice: una fila por WP con celdas cortas (Prettier
   re-alinea la tabla entera si una celda excede el ancho). Al cerrar un WP:
   estado ☑ en su fila, su archivo de docs/wp/ a docs/wp/cerrados/ con la
   resolución en 15 líneas como máximo y el enlace a su PR. Lo descubierto
   fuera de alcance, como WP nuevo (fila + docs/wp/WP-<id>.md) con ID libre.
   Una tarea, un PR.

## Entorno de trabajo en el worktree
- pnpm install --offline --frozen-lockfile; build de los paquetes de los que
  depende lo que se toca; los paquetes se consumen por dist/.
- Tipos con tsc -p tsconfig.json --noEmit dentro de CADA paquete tocado.
- Suite de apps/api con --maxWorkers=2; la salida va a un archivo, no a | head.
- Logs temporales en .tmp/ dentro del worktree.
- Borrar un worktree en Windows: git worktree remove --force; si falla por
  rutas largas, cmd /c rmdir /s /q <ruta> y git worktree prune.

## Verificación obligatoria antes del PR
tipos y lint · tests del paquete tocado · format:check · releer el ADR que el
cambio mencione. Push, PR con descripción completa (qué, por qué, cómo se
verificó, decisiones provisionales, lo que queda fuera) y gh pr checks <n>
--watch sin filtros con código 0. NO fusionar. Devolver: PR, rama, worktree y
un resumen de 5 líneas (más cualquier bloqueo).

## Ajustes de eficiencia
(los de §8.5)
```

### 8.4 Cierre del bloque

El agente `auditor-bloque` (el modelo más fuerte) audita `git diff <SHA_INICIO>..origin/main`: índice, archivos de `docs/wp/` y documentos sin contradicciones, decisiones registradas, migraciones nuevas solo si el bloque las tenía. Después se corre el entorno de punta a punta (`docs/runbooks/entorno-local.md`) en un worktree limpio y se entrega el reporte a José: tabla WP · PR · commit de merge · rondas · estado; bloqueos; decisiones provisionales; WPs nuevos; pasos para que José pruebe. Se etiqueta el bloque terminado (`git tag v0.<n>.0-<nombre>`) y no se empieza el siguiente en la misma sesión.

### 8.5 Ajustes de eficiencia

- **Correcciones con el mismo subagente** de desarrollo, no con uno nuevo.
- **Lectura acotada: un WP típico se toma leyendo menos de 60 KB.** `grep "WP-<id>" docs/backlog.md` da la fila (el índice entero no se lee); `docs/wp/WP-<id>.md` tiene el criterio y las notas; de `domain-rules.md`, `security-spec.md`, `data-model.md` y los ADR se lee solo la sección o regla que ese archivo cite (`grep -n` y leer el tramo). Nunca un documento entero, ni los archivos de `docs/wp/cerrados/` salvo que el WP los cite.
- **Verificación local mínima.** Typecheck y lint completos; tests solo del paquete tocado y, de integración, solo los archivos afectados; `pnpm db:test` solo si se tocó la base; la suite completa la corre el CI. Reporter `dot`; el detalle, solo de lo que falla.
- **Mutaciones** solo sobre los invariantes y guardas nuevos del WP, máximo 5 por WP, y solo en WPs CRÍTICOS. Los LIVIANOS no llevan mutaciones.
- **Un solo push** tras la verificación local. Rebase solo ante un conflicto que GitHub marque: la protección de `main` no exige la rama al día, y el CI del PR ya corre sobre el merge con `main`.
- **Notas de resolución** de 15 líneas como máximo por WP en su archivo de `docs/wp/`; el detalle va en el cuerpo del PR.
- **Niveles de proceso, agente y modelo.** El nivel lo fija el orquestador al clasificar el WP (reglas en `AGENTS.md` §Niveles de proceso):

| Nivel   | Desarrollo                                              | Revisor                             | Rondas máx. | Notas                                                        |
| ------- | ------------------------------------------------------- | ----------------------------------- | ----------- | ------------------------------------------------------------ |
| CRÍTICO | `desarrollo` (sonnet, `high`)                           | `revisor-critico` (sonnet, `xhigh`) | 3           | Un WP, un PR; mutaciones sobre invariantes y guardas nuevos. |
| NORMAL  | `desarrollo` (sonnet, `high`)                           | `revisor` (sonnet, `medium`)        | 2           | Un WP, un PR.                                                |
| LIVIANO | `mecanico` (haiku, `low`) o `desarrollo` si toca código | `revisor` solo si toca código       | 1           | Agrupado por módulo: un PR con hasta 6 WPs o ~400 líneas.    |

Auditoría de cierre de bloque: `auditor-bloque` (opus, `medium`). La definición de cada agente (modelo, esfuerzo, herramientas) está en `.claude/agents/`. `haiku`/`low` aplica al desarrollo de lo LIVIANO sin lógica; el revisor de un WP LIVIANO que toca código sigue en `sonnet`/`medium` (interpretación provisional, registrada en `docs/decisiones/WP-M28.md`).
