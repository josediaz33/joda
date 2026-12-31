// Coincidencia resaltada del buscador (WP-S28): qué tramos del texto responden a lo escrito, con las
// mismas reglas que el motor (sin tildes ni mayúsculas, por el comienzo de cada palabra y «9pm»
// también como «9 pm»). Un error tolerado («kamrah») no se resalta. No importa el motor.
import { normalizeText } from "@/lib/catalog/filters";

export type TextPart = { text: string; match: boolean };

/** Palabra normalizada y, por cada letra suya, su posición y largo en el texto original. */
function normalizeWord(word: string, offset: number) {
  let normalized = "";
  const spans: [start: number, end: number][] = [];
  let at = offset;
  for (const char of word) {
    for (const letter of normalizeText(char)) {
      normalized += letter;
      spans.push([at, at + char.length]);
    }
    at += char.length;
  }
  return { normalized, spans };
}

/** Parte `text` en tramos, marcando los que coinciden con alguna palabra de `query`. */
export function highlight(text: string, query: string): TextPart[] {
  const terms = normalizeText(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const marked = new Array<boolean>(text.length).fill(false);

  for (const word of terms.length ? text.matchAll(/[\p{L}\p{M}\p{N}]+/gu) : []) {
    const { normalized, spans } = normalizeWord(word[0], word.index);
    // La palabra entera y sus tramos de cifras y letras.
    const starts = [0, ...[...normalized.matchAll(/\d+|[a-z]+/g)].map((run) => run.index)];
    for (const start of starts) {
      for (const term of terms) {
        if (!normalized.startsWith(term, start)) continue;
        const from = spans[start]![0];
        const to = spans[start + term.length - 1]![1];
        marked.fill(true, from, to);
      }
    }
  }

  const parts: TextPart[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const last = parts.at(-1);
    if (last && last.match === marked[i]) last.text += text[i];
    else parts.push({ text: text[i]!, match: marked[i]! });
  }
  return parts;
}
