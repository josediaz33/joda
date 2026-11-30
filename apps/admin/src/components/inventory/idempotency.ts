// Clave de idempotencia de una operación irreversible (docs/api-conventions.md §5). Vive acá y no en
// `api.ts` para que las pruebas de pantalla, que reemplazan `api`, usen el generador real.

/** Una clave nueva (UUID v4). Se genera al entrar a la confirmación y se REUTILIZA al reintentar. */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
