import { useId, type ReactNode } from "react";
import { Button } from "@joda/ui/primitives/button";
import { saleReadErrorMessage } from "../sales/salesErrors";

/** Un bloque del inicio, con su título. */
export function Section({
  title,
  className = "",
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={`min-w-0 ${className}`}>
      <h2 id={titleId} className="border-b border-border-strong pb-2 font-display text-heading-sm">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Cargando o error de una consulta del inicio: cada bloque falla por separado. */
export function QueryNotice({
  query,
  what,
}: {
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  what: string;
}) {
  if (query.isError) {
    return (
      <div className="py-3">
        <p role="alert" className="text-error">
          {saleReadErrorMessage(query.error, what)}
        </p>
        <Button className="mt-2 min-h-11" variant="outline" onClick={() => void query.refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }
  return query.isPending ? <p className="py-3 text-text-secondary">Cargando {what}…</p> : null;
}
