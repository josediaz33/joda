"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { formatPyg } from "@joda/ui/format/money";
import { lineTotal, type BagItem } from "@/lib/cart/cart";
import { CATALOG_INDEX_PATH, parseCatalogIndex } from "@/lib/cart/catalog-index";

/**
 * Fotos del resumen. Lo que se agregó en esta visita entra a la bolsa sin foto: se la pide al índice
 * público, una sola vez. Si falla queda el recuadro neutro.
 */
function useThumbnails(items: readonly BagItem[]) {
  const [images, setImages] = useState<ReadonlyMap<string, string>>(new Map());
  const requested = useRef(false);
  const missing = items.some((item) => !item.image);

  useEffect(() => {
    if (!missing || requested.current) return;
    requested.current = true;
    void fetch(CATALOG_INDEX_PATH)
      .then((response) => (response.ok ? response.json() : []))
      .then((raw: unknown) => {
        const entries = [...parseCatalogIndex(raw).values()];
        setImages(
          new Map(entries.flatMap((entry) => (entry.image ? [[entry.id, entry.image]] : []))),
        );
      })
      .catch(() => {});
  }, [missing]);

  return (item: BagItem) => item.image ?? images.get(item.id);
}

export function OrderSummary({
  items,
  count,
  total,
  delivery,
  onEditBag,
}: {
  items: readonly BagItem[];
  count: number;
  total: bigint;
  delivery: boolean;
  onEditBag: () => void;
}) {
  const [open, setOpen] = useState(false);
  const image = useThumbnails(items);
  const consultCount = items.filter((item) => item.availability === "consult").length;

  return (
    <aside
      className={open ? "order-summary is-open" : "order-summary"}
      aria-labelledby="summary-title"
    >
      <h2 id="summary-title">
        <button
          type="button"
          className="summary-toggle"
          aria-expanded={open}
          aria-controls="summary-body"
          onClick={() => setOpen((current) => !current)}
        >
          <span>
            Tu pedido <span className="summary-count">({count})</span>
          </span>
          <strong>{formatPyg(total.toString())}</strong>
          <ChevronDown size={24} aria-hidden="true" />
        </button>
        <span className="summary-static">Tu pedido</span>
      </h2>
      <div id="summary-body" className="summary-body">
        <ul>
          {items.map((item) => {
            const src = image(item);
            return (
              <li key={item.id}>
                {src ? (
                  <img
                    className="summary-photo"
                    src={src}
                    alt=""
                    width={64}
                    height={64}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <span className="summary-photo" aria-hidden="true">
                    JODA
                  </span>
                )}
                <div>
                  <strong>{item.name}</strong>
                  {item.detail && <span className="small muted">{item.detail.join(", ")}</span>}
                  <span className="small muted">
                    {item.label}
                    {item.availability === "consult" && " · a confirmar"} · {item.quantity} ×{" "}
                    {formatPyg(item.pricePyg)}
                  </span>
                  <span className="summary-line-total">
                    {formatPyg(lineTotal(item).toString())}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="order-total">
          <span>Total</span>
          <strong>{formatPyg(total.toString())}</strong>
        </p>
        {delivery && <p className="small muted">El total no incluye el costo de envío.</p>}
        {consultCount > 0 && (
          <p className="small muted">
            {consultCount === 1
              ? "1 producto está a confirmar: te avisamos por WhatsApp si lo tenemos."
              : `${consultCount} productos están a confirmar: te avisamos por WhatsApp si los tenemos.`}
          </p>
        )}
        <button type="button" className="text-link" onClick={onEditBag}>
          Editar mi bolsa
        </button>
      </div>
    </aside>
  );
}
