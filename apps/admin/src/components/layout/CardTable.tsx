import type { ComponentProps, ReactNode } from "react";
import "./cardTable.css";

// WP-E17. Tabla que en el celular (menos de 768 px) pasa a tarjetas, con una sola copia del DOM.
// Uso: CardTable > CardTableHead (CardTableColumn) + CardTableBody > CardTableRow > CardTableCell
// con `label` (el nombre de la columna en la tarjeta; sin él la celda ocupa todo el ancho).
// Los `role` explícitos conservan la semántica de tabla cuando el CSS cambia el `display`.
// OJO: el `label` de cada celda REPITE el texto de su encabezado de columna (el JSX no tiene una lista
// única de columnas, porque una columna puede depender de un permiso). `expectResponsive`
// (e2e/helpers/responsive.ts) falla si un `data-label` no coincide con su encabezado.

export function CardTable({ className = "", ...props }: ComponentProps<"table">) {
  return (
    <table
      role="table"
      className={`card-table w-full border-collapse text-left ${className}`}
      {...props}
    />
  );
}

export function CardTableHead({ children }: { children: ReactNode }) {
  return (
    <thead role="rowgroup">
      <tr role="row" className="border-b border-border-strong">
        {children}
      </tr>
    </thead>
  );
}

export function CardTableColumn({ className = "", ...props }: ComponentProps<"th">) {
  return (
    <th
      scope="col"
      role="columnheader"
      className={`py-2 pr-4 font-semibold last:pr-0 ${className}`}
      {...props}
    />
  );
}

export function CardTableBody(props: ComponentProps<"tbody">) {
  return <tbody role="rowgroup" {...props} />;
}

export function CardTableRow({ className = "", ...props }: ComponentProps<"tr">) {
  return <tr role="row" className={`border-b border-border-subtle ${className}`} {...props} />;
}

export function CardTableCell({
  label,
  stacked = false,
  rowHeader = false,
  className = "",
  children,
}: {
  label?: string;
  /** WP-E17c. En la tarjeta el rótulo va ARRIBA del contenido (no a su izquierda): para campos que se editan. */
  stacked?: boolean;
  /** La celda que nombra la fila (`th scope="row"`): en la tarjeta es su título. */
  rowHeader?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const Cell = rowHeader ? "th" : "td";
  return (
    <Cell
      role={rowHeader ? "rowheader" : "cell"}
      scope={rowHeader ? "row" : undefined}
      data-label={label}
      data-stacked={stacked && label !== undefined ? "" : undefined}
      className={`py-2 pr-4 last:pr-0 ${rowHeader ? "font-semibold" : ""} ${className}`}
    >
      <div className="min-w-0">{children}</div>
    </Cell>
  );
}
