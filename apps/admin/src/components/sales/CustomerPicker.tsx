import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  MIN_CUSTOMER_SEARCH_LENGTH,
  searchSaleCustomersInput,
  type SaleCustomerOptionDto,
} from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../../api";
import { TOUCH_FIELD } from "../layout/touch";
import { saleReadErrorMessage } from "./salesErrors";
import { ErrorNotice } from "../feedback/QueryStatus";

const inputClass = `min-h-11 w-full min-w-0 rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

/** Espera entre la última tecla y la búsqueda: no se consulta la API por cada letra. */
const SEARCH_DELAY_MS = 250;

export function customerLabel(customer: SaleCustomerOptionDto): string {
  const doc = customer.docNumber
    ? ` · ${customer.docType ? `${customer.docType} ` : ""}${customer.docNumber}`
    : "";
  return `${customer.fullName}${doc}`;
}

// WP-E08c. El cliente del pedido se elige por nombre o documento, nunca pegando un identificador.
// La búsqueda es `sales.customer.search` (`sales.order:write`): devuelve nombre y documento, sin
// correo ni teléfono. La entrada se valida con `searchSaleCustomersInput` de `packages/contracts`.
export function CustomerPicker({
  selected,
  onSelect,
}: {
  selected: SaleCustomerOptionDto | null;
  onSelect: (customer: SaleCustomerOptionDto | null) => void;
}) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const parsed = searchSaleCustomersInput.safeParse({ query });
  const results = useQuery({
    queryKey: ["sale-customer-search", query],
    queryFn: () => api.searchSaleCustomers(parsed.success ? parsed.data : { query }),
    enabled: parsed.success && selected === null,
    retry: false,
  });

  if (selected) {
    return (
      <div>
        <p className="mb-1 block font-semibold">Cliente</p>
        <p id="sale-customer-selected" className="py-2 wrap-anywhere">
          {customerLabel(selected)}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-describedby="sale-customer-selected"
          onClick={() => {
            onSelect(null);
            setText("");
            setQuery("");
          }}
        >
          Cambiar el cliente
        </Button>
      </div>
    );
  }

  const tooShort = text.trim().length > 0 && text.trim().length < MIN_CUSTOMER_SEARCH_LENGTH;
  return (
    <div>
      <label htmlFor="sale-customer-search" className="mb-1 block font-semibold">
        Buscar cliente (opcional)
      </label>
      <input
        id="sale-customer-search"
        type="search"
        autoComplete="off"
        className={inputClass}
        value={text}
        aria-describedby="sale-customer-hint"
        onChange={(event) => setText(event.target.value)}
        // Enter busca al cliente: no envía el formulario de la venta.
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
      />
      <p id="sale-customer-hint" className="mt-1 text-sm text-text-secondary">
        Por nombre o número de documento. Una venta de mostrador puede ir sin cliente; las señas lo
        exigen.
      </p>
      {tooShort && (
        <p className="mt-1 text-sm text-text-secondary">
          Escribí al menos {MIN_CUSTOMER_SEARCH_LENGTH} caracteres.
        </p>
      )}
      {parsed.success && results.isPending && (
        <p className="mt-2 text-sm text-text-secondary">Buscando…</p>
      )}
      {results.isError && (
        <ErrorNotice
          className="mt-2"
          message={saleReadErrorMessage(results.error, "los clientes")}
          error={results.error}
          onRetry={() => void results.refetch()}
        />
      )}
      {parsed.success && results.data && (
        <div aria-live="polite">
          {results.data.items.length === 0 ? (
            <p className="mt-2 text-sm text-text-secondary">Ningún cliente coincide.</p>
          ) : (
            <ul aria-label="Clientes encontrados" className="mt-2 space-y-1">
              {results.data.items.map((customer) => (
                <li key={customer.id}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto max-w-full min-h-11 py-1 text-left wrap-anywhere whitespace-normal sm:min-h-7"
                    aria-label={`Elegir a ${customerLabel(customer)}`}
                    onClick={() => onSelect(customer)}
                  >
                    {customerLabel(customer)}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
