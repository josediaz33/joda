import type { ReactNode } from "react";
import { formatPyg } from "@joda/ui/format/money";
import { TRANSFER_DATA_NOTICE, business } from "@/config/business";
import { lineTotal, type BagItem } from "@/lib/cart/cart";
import { FULFILLMENT_LABEL, shippingCostHint, type OrderData } from "@/lib/cart/order";
import { paymentTitle } from "./options";

function Block({
  id,
  title,
  editLabel,
  onEdit,
  className,
  children,
}: {
  id: string;
  title: string;
  editLabel: string;
  onEdit: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={className ? `review-block ${className}` : "review-block"}
      aria-labelledby={id}
    >
      <div className="review-heading">
        <h3 id={id}>{title}</h3>
        <button type="button" className="text-link" aria-label={editLabel} onClick={onEdit}>
          Editar
        </button>
      </div>
      {children}
    </section>
  );
}

/** Todo lo que va en el mensaje, tal como va: nombre y teléfono ya normalizados. */
export function Review({
  order,
  items,
  total,
  onEditDelivery,
  onEditPayment,
  onEditBag,
}: {
  order: OrderData;
  items: readonly BagItem[];
  total: bigint;
  onEditDelivery: () => void;
  onEditPayment: () => void;
  onEditBag: () => void;
}) {
  const zone = business.deliveryZones.find((entry) => entry.id === order.zone);
  return (
    <>
      <Block
        id="review-delivery"
        title="Entrega"
        editLabel="Editar entrega"
        onEdit={onEditDelivery}
      >
        <dl>
          <div>
            <dt>Nombre</dt>
            <dd>{order.name}</dd>
          </div>
          <div>
            <dt>Teléfono</dt>
            <dd>{order.phone}</dd>
          </div>
          <div>
            <dt>Entrega</dt>
            <dd>
              {FULFILLMENT_LABEL[order.fulfillment]}
              {zone && ` · ${zone.label}`}
            </dd>
          </div>
        </dl>
        {zone && <p className="field-hint">{shippingCostHint(zone.shippingNote)}</p>}
      </Block>
      <Block id="review-payment" title="Pago" editLabel="Editar pago" onEdit={onEditPayment}>
        <dl>
          <div>
            <dt>Forma de pago</dt>
            <dd>{paymentTitle(order.payment, order.fulfillment)}</dd>
          </div>
          {order.notes && (
            <div>
              <dt>Notas</dt>
              <dd className="review-notes">{order.notes}</dd>
            </div>
          )}
        </dl>
        {order.payment === "transfer" && <p className="field-hint">{TRANSFER_DATA_NOTICE}</p>}
      </Block>
      {/* En escritorio los productos ya están a la vista en el resumen lateral. */}
      <Block
        id="review-products"
        title="Productos"
        editLabel="Editar productos"
        onEdit={onEditBag}
        className="review-products"
      >
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <div>
                <span>
                  {item.name} · {item.label}
                </span>
                <span className="muted">
                  {item.quantity} × {formatPyg(item.pricePyg)}
                  {item.availability === "consult" && " · a confirmar"}
                </span>
              </div>
              <span>{formatPyg(lineTotal(item).toString())}</span>
            </li>
          ))}
        </ul>
        <p className="order-total">
          <span>Total</span>
          <strong>{formatPyg(total.toString())}</strong>
        </p>
      </Block>
    </>
  );
}
