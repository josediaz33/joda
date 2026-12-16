import type { ReactNode } from "react";
import { Button } from "@joda/ui/primitives/button";

// WP-E18. UN solo patrón para los tres estados de una lectura, en todas las pantallas:
//   - cargando: «Cargando <qué>…», en gris;
//   - error: el mensaje en rojo (`role="alert"`), el código de la petición si el servidor lo mandó
//     (para dárselo a quien da soporte) y «Reintentar»;
//   - vacío: un texto en gris que dice qué falta y, si se puede, qué hacer.
// Una pantalla NO escribe su propio «Cargando…» ni su propio botón de reintento: usa estos.

/** El id de la petición que el servidor puso en `error.data.requestId` (docs/api-conventions.md §4.1). */
export function requestIdOf(cause: unknown): string | null {
  if (typeof cause !== "object" || cause === null || !("data" in cause)) return null;
  const { data } = cause;
  if (typeof data !== "object" || data === null || !("requestId" in data)) return null;
  const id = (data as { requestId: unknown }).requestId;
  return typeof id === "string" && id.trim() !== "" ? id : null;
}

export function LoadingNotice({ what, className = "" }: { what: string; className?: string }) {
  return <p className={`text-text-secondary ${className}`}>Cargando {what}…</p>;
}

export function EmptyNotice({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <p className={`text-text-secondary ${className}`}>{children}</p>;
}

/** El error de una lectura: mensaje, código de la petición (si lo hay) y «Reintentar» (si se puede). */
export function ErrorNotice({
  message,
  error,
  onRetry,
  className = "",
}: {
  message: string;
  /** El error original: de él sale el código de la petición. */
  error?: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const requestId = requestIdOf(error);
  return (
    <div className={className}>
      <p role="alert" className="text-error">
        {message}
      </p>
      {requestId && (
        <p className="mt-1 text-sm text-text-secondary">
          Código de la petición: <code className="font-mono">{requestId}</code>
        </p>
      )}
      {onRetry && (
        <Button type="button" className="mt-3" variant="outline" onClick={onRetry}>
          Reintentar
        </Button>
      )}
    </div>
  );
}

interface QueryLike {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

/**
 * Cargando o error de una consulta (devuelve `null` si ya hay datos: la pantalla dibuja lo suyo).
 * `what` es lo que se está leyendo, en minúscula y con su artículo («los pedidos»); sale en los dos
 * mensajes. `message` arma el texto del error con el que la pantalla ya tenía (404 distinto, etc.).
 */
export function QueryStatus({
  query,
  loading,
  message,
  className = "",
}: {
  query: QueryLike;
  /** Lo que dice «Cargando <loading>…». */
  loading: string;
  /** El texto del error a partir del error de la consulta. */
  message: (error: unknown) => string;
  className?: string;
}) {
  if (query.isError) {
    return (
      <ErrorNotice
        className={className}
        message={message(query.error)}
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return query.isPending ? <LoadingNotice what={loading} className={className} /> : null;
}

/** Pantalla entera que todavía no tiene con qué dibujarse (la sesión, un detalle, una ruta que carga). */
export function PageLoading({ what = "la pantalla" }: { what?: string }) {
  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <LoadingNotice what={what} />
    </main>
  );
}
