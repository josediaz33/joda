---
name: tomar-wp
description: Usar cuando el usuario pide tomar un paquete de trabajo del backlog, implementar un WP, o arrancar WP-XXX (por ejemplo "tomá WP-A07", "arrancá el WP-B04", "implementá el paquete de decants"). Ejecuta el WP de punta a punta —rama, contexto, implementación, autoverificación y PR— en esta misma sesión. No arma un prompt para correr después: hace el trabajo.
---

# Tomar un paquete de trabajo

**Esta skill NO devuelve un prompt. Ejecuta el trabajo.** Si en algún momento el resultado de seguir estos pasos es un bloque de texto listo para pegar en otra sesión en vez de una rama con commits, algo se torció — volvé a leer este archivo, no sigas por ese camino. Ya pasó una vez, al tomar WP-A08 (reportado por José al pedir esta reescritura; no hay registro escrito del incidente en el repo, así que si vuelve a pasar vale la pena dejar constancia en el PR): la skill terminó redactando un prompt en vez de implementar.

Seguí estos siete pasos, en orden, para el WP que el usuario nombró:

1. **Crear la rama antes de tocar nada, en un worktree propio.** `git worktree add ../joda-wt/<bloque>-<wp> -b <rama> origin/main` (la rama como `feat/<área>-<tema>`, o `fix/`/`db/` según corresponda, CONTRIBUTING.md §2). La carpeta principal queda siempre en `main`; nunca trabajar sobre `main`.

2. **Leer el WP con lectura acotada (menos de 60 KB).** `grep "WP-<id>" docs/backlog.md` da su fila en el índice (estado y dependencias: verificá que estén en ☑; el índice entero no se lee). Después leé `docs/wp/WP-<id>.md` — criterio de aceptación, decisiones y notas — y, si el WP está hecho, `docs/wp/cerrados/WP-<id>.md`. Los archivos de `docs/wp/cerrados/` de otros WPs solo si el archivo de este los cita.

3. **Leer del resto solo lo que ese archivo cite.** De `docs/domain-rules.md`, `docs/data-model.md`, `docs/security-spec.md`, los ADR y demás, ubicá la sección o regla citada con `grep -n` y leé solo ese tramo; nunca el documento entero. Sumá el archivo de `.claude/rules/` del área (la tabla de `AGENTS.md` §Documentación) — nombralo explícitamente, no asumas que se cargó solo. `docs/runbooks/archivo/` es historia: no se lee.

   **Si algo del archivo del WP contradice un documento de área, no elijas uno de los dos.** Parate y reportá la diferencia. El archivo del WP (y el ADR, si lo hay) es la fuente de verdad.

4. **Identificar las ambigüedades antes de escribir código, y preguntarlas todas juntas.** No implementes media tarea, te topes con una regla de negocio contraintuitiva a mitad de camino, y ahí recién preguntes — juntá las dudas primero (¿una regla que `docs/domain-rules.md` no cubre? ¿un criterio ambiguo? ¿una decisión de negocio que no es tuya, como las del playbook §7?) y consultalas de una vez.

5. **Implementar.** Solo el alcance del WP. Si en el camino aparece otro problema, anotalo y seguí — no lo arregles de paso.

6. **Autoverificar sin arreglar todavía.** Recorré la lista de `AGENTS.md`/`CLAUDE.md` "Cómo verificar tu trabajo" y la de `docs/engineering-principles.md` Parte V "Lista de verificación antes de abrir un PR", y reportá cada punto con la salida real de los comandos. Si algo no cumple, listalo — no lo corrijas todavía ni lo des por bueno en silencio.

7. **Abrir el PR con la plantilla de `CONTRIBUTING.md` §4.2.** Al cerrar el WP: su fila pasa a ☑, su archivo se mueve a `docs/wp/cerrados/` con la resolución en 15 líneas como máximo y el enlace a su PR, y lo descubierto fuera de alcance entra como WP nuevo (fila del índice + `docs/wp/WP-<id>.md`, ID libre verificado en `origin/main` y en las ramas remotas).

## Si el WP no existe, ya está hecho, o tiene dependencias sin cumplir

Decilo y parate ahí — no inventes un WP parecido ni sigas adelante con un `☑` de dependencia sin verificar en la fila del índice (`docs/backlog.md`).
