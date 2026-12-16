import { useId, type ReactNode } from "react";
import { saleReadErrorMessage } from "../sales/salesErrors";
import { QueryStatus } from "../feedback/QueryStatus";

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
  return (
    <QueryStatus
      className="py-3"
      query={query}
      loading={what}
      message={(error) => saleReadErrorMessage(error, what)}
    />
  );
}
