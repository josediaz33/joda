import { describe, expect, it } from "vitest";
import { highlight } from "./highlight";

const marked = (text: string, query: string) =>
  highlight(text, query)
    .filter((part) => part.match)
    .map((part) => part.text);
const whole = (text: string, query: string) =>
  highlight(text, query)
    .map((part) => part.text)
    .join("");

describe("WP-S28 · se resalta lo que el buscador entendió como coincidencia", () => {
  it("el comienzo de cada palabra, sin distinguir mayúsculas", () => {
    expect(marked("Club de Nuit Intense", "nui int")).toEqual(["Nui", "Int"]);
  });

  it("no resalta en medio de una palabra", () => {
    expect(marked("Amber Oud", "ber")).toEqual([]);
  });

  it("sin tildes en ninguno de los dos lados", () => {
    expect(marked("Gentleman Réservé", "reserve")).toEqual(["Réservé"]);
    expect(marked("Aromática", "aromá")).toEqual(["Aromá"]);
  });

  it("«9 pm» resalta «9PM» entero", () => {
    expect(marked("9PM Black D", "9 pm")).toEqual(["9PM"]);
  });

  it("un error de tipeo o una consulta vacía no resaltan nada", () => {
    expect([marked("Khamrah", "kamrah"), marked("Khamrah", "  ")]).toEqual([[], []]);
  });

  it("el texto queda intacto al juntar los tramos", () => {
    expect(whole("L'Eau d'Issey 125 ML", "eau 125")).toBe("L'Eau d'Issey 125 ML");
  });
});
