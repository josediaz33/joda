# Decisiones provisionales

Decisiones de negocio que un agente tomó **sin una regla escrita y sin poder preguntar**, con la opción más restrictiva y fácil de revertir. No son reglas: son huecos con dueño. Cada fila dice qué se eligió, qué otra salida había y cómo se deshace.

Este archivo es el **índice**: dice qué WP tiene decisiones abiertas y en qué archivo están. Las filas viven en `docs/decisiones/WP-<id>.md`, un archivo por WP (WP-M33), para que ninguno pase el presupuesto de lectura de 60 KB.

**Cómo se registra una decisión.** Se agrega la fila a `docs/decisiones/WP-<id>.md` con sus cinco columnas (WP · Pregunta · Opción elegida · Alternativa · Cómo revertir; si no se puede deshacer, «No revertible: <motivo>»). Si el WP no tiene archivo, se crea con el encabezado y la tabla de cualquier otro. En el mismo PR se agrega o se actualiza su fila en este índice (la columna «Filas» es la cantidad de filas del archivo). Acá no se escriben filas de decisión: una rama abierta antes de WP-M33 que agregó filas a la tabla vieja de este archivo (p. ej. WP-B11g) las mueve a su archivo al rebasar.

**Cuándo entra una fila.** Cuando la regla no está en `docs/domain-rules.md`, en un ADR ni en la especificación, o cuando una decisión de José choca con ellos y hubo que interpretarla. **Cuándo sale.** Cuando José la confirma (la regla pasa a `domain-rules.md` y la fila se borra de su archivo, dejando el WP y la fecha en el PR) o la cambia (se ejecuta la columna «Cómo revertir»). Si era la última fila del WP, se borran el archivo y su fila de este índice. Una decisión cuya reversión exigiría migrar datos no se toma acá: se deja como WP pendiente en `docs/backlog.md`.

**El chequeo.** `pnpm check:decisiones` (job «Typecheck + lint + format» del CI) falla si una fila de `docs/decisiones/` no tiene sus cinco columnas, si una fila está en el archivo de otro WP, si un archivo pasa de 60 KB, si un archivo y este índice no coinciden (archivo sin fila, fila sin archivo, cantidad de filas distinta) o si este índice tiene una tabla de decisiones.

| WP   | Archivo                                        | Filas |
| ---- | ---------------------------------------------- | ----- |
| B11g | [decisiones/WP-B11g.md](decisiones/WP-B11g.md) | 7     |
| B18c | [decisiones/WP-B18c.md](decisiones/WP-B18c.md) | 3     |
| B19  | [decisiones/WP-B19.md](decisiones/WP-B19.md)   | 1     |
| B20  | [decisiones/WP-B20.md](decisiones/WP-B20.md)   | 2     |
| C11b | [decisiones/WP-C11b.md](decisiones/WP-C11b.md) | 4     |
| C13c | [decisiones/WP-C13c.md](decisiones/WP-C13c.md) | 5     |
| C13d | [decisiones/WP-C13d.md](decisiones/WP-C13d.md) | 3     |
| C13e | [decisiones/WP-C13e.md](decisiones/WP-C13e.md) | 5     |
| C13i | [decisiones/WP-C13i.md](decisiones/WP-C13i.md) | 1     |
| C15  | [decisiones/WP-C15.md](decisiones/WP-C15.md)   | 10    |
| C16b | [decisiones/WP-C16b.md](decisiones/WP-C16b.md) | 6     |
| C17b | [decisiones/WP-C17b.md](decisiones/WP-C17b.md) | 1     |
| C18a | [decisiones/WP-C18a.md](decisiones/WP-C18a.md) | 3     |
| C18b | [decisiones/WP-C18b.md](decisiones/WP-C18b.md) | 7     |
| C19  | [decisiones/WP-C19.md](decisiones/WP-C19.md)   | 1     |
| C19b | [decisiones/WP-C19b.md](decisiones/WP-C19b.md) | 1     |
| C19g | [decisiones/WP-C19g.md](decisiones/WP-C19g.md) | 2     |
| C20  | [decisiones/WP-C20.md](decisiones/WP-C20.md)   | 8     |
| C21  | [decisiones/WP-C21.md](decisiones/WP-C21.md)   | 5     |
| C21d | [decisiones/WP-C21d.md](decisiones/WP-C21d.md) | 7     |
| C22  | [decisiones/WP-C22.md](decisiones/WP-C22.md)   | 9     |
| C24  | [decisiones/WP-C24.md](decisiones/WP-C24.md)   | 10    |
| C25  | [decisiones/WP-C25.md](decisiones/WP-C25.md)   | 6     |
| C26  | [decisiones/WP-C26.md](decisiones/WP-C26.md)   | 5     |
| E05d | [decisiones/WP-E05d.md](decisiones/WP-E05d.md) | 4     |
| E06  | [decisiones/WP-E06.md](decisiones/WP-E06.md)   | 13    |
| E07  | [decisiones/WP-E07.md](decisiones/WP-E07.md)   | 9     |
| E08  | [decisiones/WP-E08.md](decisiones/WP-E08.md)   | 3     |
| E08b | [decisiones/WP-E08b.md](decisiones/WP-E08b.md) | 2     |
| E08c | [decisiones/WP-E08c.md](decisiones/WP-E08c.md) | 4     |
| E09  | [decisiones/WP-E09.md](decisiones/WP-E09.md)   | 3     |
| E15  | [decisiones/WP-E15.md](decisiones/WP-E15.md)   | 5     |
| E16  | [decisiones/WP-E16.md](decisiones/WP-E16.md)   | 7     |
| M18  | [decisiones/WP-M18.md](decisiones/WP-M18.md)   | 14    |
| M24  | [decisiones/WP-M24.md](decisiones/WP-M24.md)   | 4     |
| M28  | [decisiones/WP-M28.md](decisiones/WP-M28.md)   | 3     |
| S00  | [decisiones/WP-S00.md](decisiones/WP-S00.md)   | 3     |
| S01  | [decisiones/WP-S01.md](decisiones/WP-S01.md)   | 6     |
| S02  | [decisiones/WP-S02.md](decisiones/WP-S02.md)   | 6     |
| S03  | [decisiones/WP-S03.md](decisiones/WP-S03.md)   | 6     |
| S04  | [decisiones/WP-S04.md](decisiones/WP-S04.md)   | 5     |
| S05  | [decisiones/WP-S05.md](decisiones/WP-S05.md)   | 7     |
| S06  | [decisiones/WP-S06.md](decisiones/WP-S06.md)   | 5     |
| S08  | [decisiones/WP-S08.md](decisiones/WP-S08.md)   | 1     |
| S09  | [decisiones/WP-S09.md](decisiones/WP-S09.md)   | 5     |
| S10  | [decisiones/WP-S10.md](decisiones/WP-S10.md)   | 3     |
| S11  | [decisiones/WP-S11.md](decisiones/WP-S11.md)   | 4     |
| S12  | [decisiones/WP-S12.md](decisiones/WP-S12.md)   | 12    |
| S13  | [decisiones/WP-S13.md](decisiones/WP-S13.md)   | 5     |
| S22  | [decisiones/WP-S22.md](decisiones/WP-S22.md)   | 12    |
| S23  | [decisiones/WP-S23.md](decisiones/WP-S23.md)   | 3     |
| S24  | [decisiones/WP-S24.md](decisiones/WP-S24.md)   | 3     |
| S25  | [decisiones/WP-S25.md](decisiones/WP-S25.md)   | 3     |
| S26  | [decisiones/WP-S26.md](decisiones/WP-S26.md)   | 5     |
| S27  | [decisiones/WP-S27.md](decisiones/WP-S27.md)   | 5     |
| S28  | [decisiones/WP-S28.md](decisiones/WP-S28.md)   | 2     |
| S29  | [decisiones/WP-S29.md](decisiones/WP-S29.md)   | 5     |
| S30  | [decisiones/WP-S30.md](decisiones/WP-S30.md)   | 5     |
| T01  | [decisiones/WP-T01.md](decisiones/WP-T01.md)   | 12    |
| T02  | [decisiones/WP-T02.md](decisiones/WP-T02.md)   | 14    |
| T03  | [decisiones/WP-T03.md](decisiones/WP-T03.md)   | 10    |
| T04  | [decisiones/WP-T04.md](decisiones/WP-T04.md)   | 23    |
| T05  | [decisiones/WP-T05.md](decisiones/WP-T05.md)   | 15    |
| T06  | [decisiones/WP-T06.md](decisiones/WP-T06.md)   | 5     |
| T06b | [decisiones/WP-T06b.md](decisiones/WP-T06b.md) | 4     |
