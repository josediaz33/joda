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

  it("rechaza una fila incompleta que quedó tras una línea en blanco", () => {
    const texto = `${tabla(completa)}\n\n| C98 | ¿Qué? | Esto | Aquello |`;
    const errores = revisarDecisiones(texto);
    assert.match(errores.join("\n"), /línea 5 \(C98\)/);
  });

  it("rechaza incluso una fila completa separada de la tabla por una línea en blanco", () => {
    const errores = revisarDecisiones(`${tabla(completa)}\n\n${completa}`);
    assert.match(errores.join("\n"), /separada de la tabla/);
  });

  it("acepta una línea en blanco tras la última fila y texto después", () => {
    assert.deepEqual(revisarDecisiones(`${tabla(completa)}\n\nOtro párrafo.`), []);
  });

  it("acepta una fila completa con una barra escapada en una celda", () => {
    const fila = String.raw`| C99 | ¿Qué? | Opción a \| b | Aquello | Quitar. |`;
    assert.deepEqual(revisarDecisiones(tabla(fila)), []);
  });

  for (const marcador of ["-", "—", "–", "TBD", "tbd", "n/a", "N/A", "?"]) {
    it(`rechaza el marcador de relleno «${marcador}» en cualquier columna`, () => {
      for (let col = 0; col < 5; col++) {
        const celdas = ["C99", "¿Qué?", "Esto", "Aquello", "Quitar."];
        celdas[col] = marcador;
        const errores = revisarDecisiones(tabla(`| ${celdas.join(" | ")} |`));
        assert.equal(errores.length, 1, `columna ${col}`);
        assert.match(errores[0], /marcador de relleno/);
      }
    });
  }

  it("un texto que solo empieza como un marcador no es un marcador", () => {
    assert.deepEqual(
      revisarDecisiones(tabla("| C99 | ¿Qué? | Esto | Aquello | No revertible: ya hay datos. |")),
      [],
    );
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
