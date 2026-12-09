// WP-E05f. El rechazo de cambiar `requiresSerial` de un reloj (WP-C08h, RN-SER-02) trae en
// `error.data.details` qué lo impide: los `skus` de las variantes que se miden en ml, o el
// conteo `registeredUnits` de unidades con serie. El mensaje de la API ya lo dice en
// prosa; acá se agrega, como línea aparte, lo que el mensaje no trae.

export interface ProductSaveError {
  readonly message: string;
  /** Línea extra con el dato que impide el guardado; ausente si el mensaje ya lo dice. */
  readonly hint?: string;
}

function detailsOf(cause: unknown): Record<string, unknown> | null {
  if (typeof cause !== "object" || cause === null || !("data" in cause)) return null;
  const { data } = cause;
  if (typeof data !== "object" || data === null || !("details" in data)) return null;
  const { details } = data;
  return typeof details === "object" && details !== null
    ? (details as Record<string, unknown>)
    : null;
}

export function productSaveError(cause: unknown): ProductSaveError {
  const message = cause instanceof Error ? cause.message : "No se pudo guardar el producto.";
  const details = detailsOf(cause);
  if (!details) return { message };

  const { skus, registeredUnits } = details;
  if (Array.isArray(skus)) {
    const missing = skus.filter(
      (sku): sku is string => typeof sku === "string" && !message.includes(sku),
    );
    if (missing.length > 0) {
      return {
        message,
        hint: `Variantes que lo impiden: ${missing.join(", ")}.`,
      };
    }
  }
  if (typeof registeredUnits === "number" && Number.isInteger(registeredUnits)) {
    const hint =
      registeredUnits === 1
        ? "Hay 1 unidad con número de serie registrada en las variantes."
        : `Hay ${registeredUnits} unidades con número de serie registradas en las variantes.`;
    return { message, hint };
  }
  return { message };
}
