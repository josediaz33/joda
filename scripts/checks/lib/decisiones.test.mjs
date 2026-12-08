// Prueba del chequeo de las decisiones provisionales: docs/decisiones/WP-<id>.md y su índice
// docs/decisiones-provisionales.md (node --test).
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  contarFilas,
  dividirCeldas,
  LIMITE_BYTES,
  revisarArchivoDecisiones,
  revisarDecisiones,
  revisarIndice,
} from "./decisiones.mjs";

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

describe("decisiones-provisionales: un archivo por WP (WP-M33)", () => {
  it("acepta las filas del propio WP, también con una aclaración después del ID", () => {
    const texto = tabla(completa, "| C99 (rige en C100) | ¿Qué? | Esto | Aquello | Quitar. |");
    assert.deepEqual(revisarArchivoDecisiones("WP-C99.md", texto, 100), []);
    assert.equal(contarFilas(texto), 2);
  });

  it("rechaza una fila de otro WP, aunque su ID empiece igual", () => {
    const fila = "| C99b | ¿Qué? | Esto | Aquello | Quitar. |";
    const errores = revisarArchivoDecisiones("WP-C99.md", tabla(fila), 100);
    assert.match(errores.join("\n"), /«C99b» no es de WP-C99/);
  });

  it("rechaza un nombre que no es el de la ficha del WP", () => {
    assert.match(
      revisarArchivoDecisiones("c99.md", tabla(completa), 100).join("\n"),
      /WP-<id>\.md/,
    );
  });

  it("rechaza un archivo de 60 KB o más", () => {
    const errores = revisarArchivoDecisiones("WP-C99.md", tabla(completa), LIMITE_BYTES);
    assert.match(errores.join("\n"), /el límite es 60000/);
  });

  it("sigue exigiendo las cinco columnas", () => {
    const errores = revisarArchivoDecisiones("WP-C99.md", tabla("| C99 | ¿Qué? | Esto |"), 100);
    assert.match(errores.join("\n"), /tiene 3 columnas/);
  });
});

describe("decisiones-provisionales: el índice (WP-M33)", () => {
  const indice = (...filas) =>
    ["# Índice", "", "| WP | Archivo | Filas |", "| -- | -- | -- |", ...filas].join("\n");
  const fila = (wp, n) => `| ${wp} | [decisiones/WP-${wp}.md](decisiones/WP-${wp}.md) | ${n} |`;
  const dos = new Map([
    ["WP-C99.md", 2],
    ["WP-E01.md", 1],
  ]);

  it("acepta un índice que coincide con los archivos", () => {
    assert.deepEqual(revisarIndice(indice(fila("C99", 2), fila("E01", 1)), dos), []);
  });

  it("rechaza un archivo sin fila en el índice", () => {
    const errores = revisarIndice(indice(fila("C99", 2)), dos);
    assert.match(errores.join("\n"), /WP-E01\.md no tiene fila/);
  });

  it("rechaza una fila del índice sin archivo", () => {
    const errores = revisarIndice(
      indice(fila("C99", 2), fila("E01", 1)),
      new Map([["WP-C99.md", 2]]),
    );
    assert.match(errores.join("\n"), /no existe docs\/decisiones\/WP-E01\.md/);
  });

  it("rechaza una cantidad de filas que no coincide", () => {
    const errores = revisarIndice(indice(fila("C99", 1)), new Map([["WP-C99.md", 2]]));
    assert.match(errores.join("\n"), /dice 1 fila\(s\) y .* tiene 2/);
  });

  it("rechaza un enlace que no es el archivo del WP de la fila", () => {
    const errores = revisarIndice(
      indice("| C99 | [decisiones/WP-E01.md](decisiones/WP-E01.md) | 1 |"),
      new Map([["WP-E01.md", 1]]),
    );
    assert.match(errores.join("\n"), /fila «C99»: el archivo debe ser/);
  });

  it("rechaza una fila de decisión escrita en el índice (como en la tabla vieja)", () => {
    const texto = `${indice(fila("C99", 2))}\n\n${tabla(completa)}`;
    const errores = revisarIndice(texto, new Map([["WP-C99.md", 2]]));
    assert.match(errores.join("\n"), /el índice tiene una tabla de decisiones/);
  });
});

describe("decisiones-provisionales: los archivos reales", () => {
  const carpeta = new URL("../../../docs/decisiones/", import.meta.url);
  const nombres = readdirSync(carpeta).filter((n) => n.endsWith(".md"));
  const leer = (n) => readFileSync(new URL(n, carpeta));

  it("cada archivo de docs/decisiones/ está completo, es de su WP y pesa menos de 60 KB", () => {
    for (const n of nombres) {
      const buffer = leer(n);
      assert.deepEqual(revisarArchivoDecisiones(n, buffer.toString("utf8"), buffer.length), [], n);
    }
  });

  it("el índice coincide con los archivos", () => {
    const filas = new Map(nombres.map((n) => [n, contarFilas(leer(n).toString("utf8"))]));
    const ruta = new URL("../../../docs/decisiones-provisionales.md", import.meta.url);
    assert.deepEqual(revisarIndice(readFileSync(ruta, "utf8"), filas), []);
  });
});
