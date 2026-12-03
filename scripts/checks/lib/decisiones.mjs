// Chequeo de docs/decisiones-provisionales.md: toda fila de la tabla tiene sus cinco columnas
// llenas (WP · Pregunta · Opción elegida · Alternativa · Cómo revertir). Sin dependencias.
// Una decisión que no se puede deshacer lo dice en la columna («No revertible: …»), no la deja vacía.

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
  for (let i = inicio + 2; i < lineas.length && lineas[i].startsWith("|"); i++) {
    filas++;
    const celdas = dividirCeldas(lineas[i]);
    const etiqueta = `línea ${i + 1} (${celdas[0] || "sin WP"})`;
    if (celdas.length !== COLUMNAS.length) {
      errores.push(`${etiqueta}: tiene ${celdas.length} columnas y debe tener ${COLUMNAS.length}`);
      continue;
    }
    celdas.forEach((c, j) => {
      if (c === "") errores.push(`${etiqueta}: la columna «${COLUMNAS[j]}» está vacía`);
    });
  }
  if (filas === 0) errores.push("la tabla no tiene filas");
  return errores;
}
