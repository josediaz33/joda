// Prueba del chequeo de docs/decisiones-provisionales.md (node --test).
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dividirCeldas, revisarDecisiones } from "./decisiones.mjs";

const ENCABEZADO = [
  "| WP | Pregunta | Opción elegida | Alternativa | Cómo revertir |",
  "| -- | -- | -- | -- | -- |",
];
const tabla = (...filas) => [...ENCABEZADO, ...filas].join("\n");
const completa = "| C99 | ¿Qué? | Esto | Aquello | Quitar la línea. |";

describe("decisiones-provisionales: filas completas", () => {
  it("acepta una fila con sus cinco columnas", () => {
    assert.deepEqual(revisarDecisiones(tabla(completa)), []);
  });

  it("acepta «No revertible» como respuesta explícita", () => {
    assert.deepEqual(
      revisarDecisiones(tabla("| C99 | ¿Qué? | Esto | Aquello | No revertible: ya hay datos. |")),
      [],
    );
  });

  it("rechaza una fila a la que le falta «Cómo revertir» (cuatro columnas)", () => {
    const errores = revisarDecisiones(tabla("| C99 | ¿Qué? | Esto | Aquello |"));
    assert.equal(errores.length, 1);
    assert.match(errores[0], /línea 3 \(C99\): tiene 4 columnas/);
  });

  it("rechaza una columna vacía", () => {
    const errores = revisarDecisiones(tabla("| C99 | ¿Qué? | Esto | Aquello |  |"));
    assert.match(errores.join("\n"), /«Cómo revertir» está vacía/);
  });

  it("rechaza una fila con una columna de más", () => {
    const errores = revisarDecisiones(tabla("| C99 | ¿Qué? | Esto | Aquello | Quitar | Otra |"));
    assert.match(errores.join("\n"), /tiene 6 columnas/);
  });

  it("rechaza un encabezado que no es el esperado", () => {
    const texto = [
      "| WP | Pregunta | Opción elegida | Alternativa |",
      "| -- | -- | -- | -- |",
    ].join("\n");
    assert.match(revisarDecisiones(`${texto}\n| C99 | a | b | c |`).join("\n"), /encabezado/);
  });

  it("falla si no hay tabla", () => {
    assert.match(revisarDecisiones("# Nada").join("\n"), /no se encontró la tabla/);
  });

  it("no cuenta las barras dentro de código ni las escapadas", () => {
    const barraEscapada = String.raw`b \| c`;
    assert.deepEqual(dividirCeldas(`| a | \`x | y\` | ${barraEscapada} |`), [
      "a",
      "`x | y`",
      barraEscapada,
    ]);
  });
});

describe("decisiones-provisionales: el archivo real", () => {
  it("todas sus filas están completas", () => {
    const ruta = new URL("../../../docs/decisiones-provisionales.md", import.meta.url);
    assert.deepEqual(revisarDecisiones(readFileSync(ruta, "utf8")), []);
  });
});
