// Chequeo de las decisiones provisionales: un archivo por WP en docs/decisiones/WP-<id>.md, cuya
// tabla tiene sus cinco columnas llenas (WP · Pregunta · Opción elegida · Alternativa · Cómo
// revertir), y el índice docs/decisiones-provisionales.md, que lista cada archivo (WP-M33).
// Sin dependencias. Una decisión que no se puede deshacer lo dice en la columna
// («No revertible: …»), no la deja vacía.

export const COLUMNAS = ["WP", "Pregunta", "Opción elegida", "Alternativa", "Cómo revertir"];

// Parte una fila de tabla Markdown en celdas. Respeta `\|` y las barras dentro de `código`.
export function dividirCeldas(linea) {
  const s = linea.trim().replace(/^\|/, "").replace(/\|$/, "");
  const celdas = [];
  let actual = "";
  let enCodigo = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "`") enCodigo = !enCodigo;
    if (ch === "\\" && s[i + 1] === "|") {
      actual += String.raw`\|`;
      i++;
    } else if (ch === "|" && !enCodigo) {
      celdas.push(actual.trim());
      actual = "";
    } else actual += ch;
  }
  celdas.push(actual.trim());
  return celdas;
}

// Una fila de tabla: empieza con `|` (con espacios antes, si los hay).
const FILA = /^\s*\|/;
// Marcadores de relleno que no cuentan como respuesta. Sin reversión se escribe «No revertible: <motivo>».
const RELLENO = /^(?:-+|—+|–+|\?+|…+|tbd|n\/a)$/i;

// Devuelve la lista de errores (vacía si el archivo está bien).
export function revisarDecisiones(texto) {
  const lineas = texto.split("\n");
  const errores = [];
  const inicio = lineas.findIndex((l) => l.startsWith("|") && dividirCeldas(l)[0] === "WP");
  if (inicio < 0) return ["no se encontró la tabla (encabezado que empieza con la columna «WP»)"];

  const encabezado = dividirCeldas(lineas[inicio]);
  if (encabezado.length !== COLUMNAS.length || COLUMNAS.some((c, i) => encabezado[i] !== c))
    errores.push(
      `línea ${inicio + 1}: el encabezado es «${encabezado.join(" | ")}» y debe ser «${COLUMNAS.join(" | ")}»`,
    );

  let filas = 0;
  let cortada = false; // ya hubo una línea que no es de la tabla (p. ej. una en blanco)
  for (let i = inicio + 2; i < lineas.length; i++) {
    if (!FILA.test(lineas[i])) {
      cortada = true;
      continue;
    }
    filas++;
    const celdas = dividirCeldas(lineas[i]);
    const etiqueta = `línea ${i + 1} (${celdas[0] || "sin WP"})`;
    if (cortada)
      errores.push(
        `${etiqueta}: es una fila de tabla separada de la tabla por una línea que no lo es`,
      );
    if (celdas.length !== COLUMNAS.length) {
      errores.push(`${etiqueta}: tiene ${celdas.length} columnas y debe tener ${COLUMNAS.length}`);
      continue;
    }
    celdas.forEach((c, j) => {
      if (c === "") errores.push(`${etiqueta}: la columna «${COLUMNAS[j]}» está vacía`);
      else if (RELLENO.test(c))
        errores.push(
          `${etiqueta}: la columna «${COLUMNAS[j]}» tiene solo un marcador de relleno («${c}»)`,
        );
    });
  }
  if (filas === 0) errores.push("la tabla no tiene filas");
  return errores;
}

// Presupuesto de lectura de un archivo de documentación (AGENTS.md, «Cómo se toma un WP»).
export const LIMITE_BYTES = 60_000;
// Nombre de un archivo de decisiones: el de la ficha del WP en docs/wp/.
const NOMBRE = /^WP-([A-Z]+\d+[a-z]*)\.md$/;

// Filas (celdas ya partidas) de la tabla cuyo encabezado cumple `esEncabezado`, hasta la primera
// línea que no es de tabla.
function filasDeTabla(texto, esEncabezado) {
  const lineas = texto.split("\n");
  const inicio = lineas.findIndex((l) => FILA.test(l) && esEncabezado(dividirCeldas(l)));
  if (inicio < 0) return null;
  const filas = [];
  for (let i = inicio + 2; i < lineas.length && FILA.test(lineas[i]); i++)
    filas.push(dividirCeldas(lineas[i]));
  return filas;
}

const esTablaDeDecisiones = (c) => c[0] === "WP" && c[1] === "Pregunta";

// Revisa un archivo docs/decisiones/WP-<id>.md: sus columnas, que cada fila sea de ese WP y su peso.
export function revisarArchivoDecisiones(nombre, texto, bytes) {
  const m = NOMBRE.exec(nombre);
  if (!m) return [`el nombre debe ser WP-<id>.md, como la ficha del WP en docs/wp/`];
  const errores = revisarDecisiones(texto);
  const id = m[1];
  const propia = new RegExp(`^${id}(?![0-9a-z])`);
  for (const celdas of filasDeTabla(texto, esTablaDeDecisiones) ?? [])
    if (!propia.test(celdas[0]))
      errores.push(`la fila de «${celdas[0]}» no es de WP-${id}: va en el archivo de su WP`);
  if (bytes >= LIMITE_BYTES)
    errores.push(`pesa ${bytes} bytes y el límite es ${LIMITE_BYTES}: partir o retirar filas`);
  return errores;
}

// Cantidad de filas de decisión de un archivo de docs/decisiones/.
export function contarFilas(texto) {
  return (filasDeTabla(texto, esTablaDeDecisiones) ?? []).length;
}

// Revisa el índice contra los archivos (Map nombre → cantidad de filas): uno y otro coinciden.
export function revisarIndice(texto, archivos) {
  const errores = [];
  if (filasDeTabla(texto, esTablaDeDecisiones))
    errores.push(
      "el índice tiene una tabla de decisiones: las filas van en docs/decisiones/WP-<id>.md",
    );
  const filas = filasDeTabla(texto, (c) => c[0] === "WP" && c[1] === "Archivo" && c[2] === "Filas");
  if (!filas) return [...errores, "no se encontró la tabla del índice (WP | Archivo | Filas)"];
  const vistos = new Set();
  for (const [wp, archivo, cantidad] of filas) {
    const enlace = /\]\(decisiones\/(WP-[^)]+\.md)\)/.exec(archivo ?? "");
    const nombre = enlace?.[1];
    if (!nombre || nombre !== `WP-${wp}.md`) {
      errores.push(
        `fila «${wp}»: el archivo debe ser [decisiones/WP-${wp}.md](decisiones/WP-${wp}.md)`,
      );
      continue;
    }
    if (vistos.has(nombre)) errores.push(`fila «${wp}»: está repetida`);
    vistos.add(nombre);
    if (!archivos.has(nombre)) errores.push(`fila «${wp}»: no existe docs/decisiones/${nombre}`);
    else if (String(archivos.get(nombre)) !== cantidad)
      errores.push(
        `fila «${wp}»: dice ${cantidad} fila(s) y docs/decisiones/${nombre} tiene ${archivos.get(nombre)}`,
      );
  }
  for (const nombre of archivos.keys())
    if (!vistos.has(nombre)) errores.push(`docs/decisiones/${nombre} no tiene fila en el índice`);
  return errores;
}
