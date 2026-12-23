"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, MessageCircle } from "lucide-react";
import { formatPyg } from "@joda/ui/format/money";
import { business, whatsappDigits } from "@/config/business";
import { lineTotal } from "@/lib/cart/cart";
import {
  EMPTY_ORDER_FORM,
  FULFILLMENTS,
  FULFILLMENT_LABEL,
  NAME_MAX,
  NOTES_MAX,
  PAYMENTS,
  PAYMENT_LABEL,
  buildOrderMessage,
  buildWhatsappUrl,
  parseOrderForm,
  shippingCostHint,
  type OrderErrors,
  type OrderField,
  type OrderFormValues,
} from "@/lib/cart/order";
import { CartNotices } from "./cart-notices";
import { useOffers } from "./offers-provider";
import { useStore } from "./store-provider";

const CHECKOUT_INTRO =
  "Completá tus datos y te armamos el mensaje. Lo enviás vos por WhatsApp y ahí confirmamos todo: no se cobra nada en el sitio ni se reserva stock hasta entonces.";

const ZONE_IDS = business.deliveryZones.map((zone) => zone.id);

function Field({
  name,
  label,
  error,
  hint,
  children,
}: {
  name: OrderField;
  label: string;
  error?: string;
  hint?: string;
  children: (props: {
    id: string;
    "aria-invalid": boolean;
    "aria-describedby"?: string;
  }) => ReactNode;
}) {
  const describedBy = [hint && `hint-${name}`, error && `error-${name}`].filter(Boolean).join(" ");
  return (
    <div className="field">
      <label htmlFor={`field-${name}`}>{label}</label>
      {children({
        id: `field-${name}`,
        "aria-invalid": Boolean(error),
        "aria-describedby": describedBy || undefined,
      })}
      {hint && (
        <p id={`hint-${name}`} className="field-hint">
          {hint}
        </p>
      )}
      <FieldError name={name} error={error} />
    </div>
  );
}

function FieldError({ name, error }: { name: OrderField; error?: string }) {
  if (!error) return null;
  return (
    <p id={`error-${name}`} className="field-error">
      <AlertCircle size={16} aria-hidden="true" /> {error}
    </p>
  );
}

function Choice({
  name,
  value,
  checked,
  onChange,
  invalid,
  describedBy,
  id,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  invalid: boolean;
  describedBy?: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <label className="choice">
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        aria-invalid={invalid}
        aria-describedby={describedBy}
      />
      <span>{children}</span>
    </label>
  );
}

export function Checkout() {
  const router = useRouter();
  const { hydrated, items, total, count, unverified, openBag, setLastOrderUrl, priceNow } =
    useStore();
  const { offers, endsAt } = useOffers();
  const [repriced, setRepriced] = useState(false);
  const [values, setValues] = useState<OrderFormValues>(EMPTY_ORDER_FORM);
  const [errors, setErrors] = useState<OrderErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const whatsapp = whatsappDigits();

  useEffect(() => {
    heading.current?.focus();
  }, []);

  function update<Field extends OrderField>(field: Field, value: OrderFormValues[Field]) {
    const next = { ...values, [field]: value };
    setValues(next);
    // Una vez que se mostraron los errores, se corrigen en vivo.
    if (submitted) {
      const result = parseOrderForm(next, ZONE_IDS);
      setErrors(result.ok ? {} : result.errors);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseOrderForm(values, ZONE_IDS);
    setSubmitted(true);
    if (!result.ok) {
      setErrors(result.errors);
      document.getElementById(`field-${result.firstInvalid}`)?.focus();
      return;
    }
    setErrors({});
    if (!whatsapp || items.length === 0 || unverified > 0) return;
    // La bolsa se recalcula con la hora de este instante: si algún precio ya no es el que se ve, no
    // se manda nada hasta que la clienta revise el total nuevo.
    const current = priceNow();
    if (current.some((item, index) => item.pricePyg !== items[index]?.pricePyg)) {
      setRepriced(true);
      return;
    }
    setRepriced(false);
    const zoneLabel = business.deliveryZones.find((zone) => zone.id === result.data.zone)?.label;
    const message = buildOrderMessage({
      businessName: business.name,
      items: current,
      order: result.data,
      zoneLabel,
    });
    const url = buildWhatsappUrl(whatsapp, message);
    const offered = current.some((item) => offers.get(item.id)?.offerPyg === item.pricePyg);
    setLastOrderUrl(url, offered ? endsAt : null);
    window.open(url, "_blank", "noopener,noreferrer");
    router.push("/pedido/confirmacion");
  }

  const errorCount = Object.keys(errors).length;
  const zone = business.deliveryZones.find((entry) => entry.id === values.zone);
  const consultCount = items.filter((item) => item.availability === "consult").length;

  if (!hydrated || (count > 0 && items.length === 0 && unverified > 0)) {
    return (
      // Mismo contenedor que la bolsa vacía y la misma introducción que el formulario: el texto más
      // grande ya está en el HTML estático y no cambia al leer el carrito (LCP, WP-S05).
      <section className="section checkout empty-results" aria-labelledby="checkout-title">
        <div className="checkout-heading">
          <h1 id="checkout-title" ref={heading} tabIndex={-1}>
            Finalizar pedido
          </h1>
          <p className="muted">{CHECKOUT_INTRO}</p>
        </div>
        <p className="muted" role="status">
          Cargando tu bolsa…
        </p>
        <CartNotices />
      </section>
    );
  }

  if (count === 0) {
    return (
      <section className="section checkout empty-results" aria-labelledby="checkout-title">
        <h1 id="checkout-title" ref={heading} tabIndex={-1}>
          Tu bolsa está vacía.
        </h1>
        <CartNotices />
        <p>Elegí un perfume, un decant o un reloj para armar tu pedido.</p>
        <Link prefetch={false} className="button" href="/catalogo">
          Ver todos los productos
        </Link>
      </section>
    );
  }

  return (
    <section className="section checkout" aria-labelledby="checkout-title">
      <div className="checkout-heading">
        <h1 id="checkout-title" ref={heading} tabIndex={-1}>
          Finalizar pedido
        </h1>
        <p className="muted">{CHECKOUT_INTRO}</p>
      </div>
      <CartNotices />
      <div className="checkout-layout">
        <aside className="order-summary" aria-labelledby="summary-title">
          <h2 id="summary-title">Tu pedido</h2>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.name}</strong>
                  {item.detail && <span className="small muted">{item.detail.join(", ")}</span>}
                  <span className="small muted">
                    {item.label}
                    {item.availability === "consult" && " · a confirmar"} · {item.quantity} ×{" "}
                    {formatPyg(item.pricePyg)}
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
          {repriced && (
            <p className="form-alert" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              Los precios de tu pedido cambiaron. Revisá el total y volvé a enviarlo.
            </p>
          )}
          {values.fulfillment === "delivery" && (
            <p className="small muted">El total no incluye el costo de envío.</p>
          )}
          {consultCount > 0 && (
            <p className="small muted">
              {consultCount === 1
                ? "1 producto está a confirmar: te avisamos por WhatsApp si lo tenemos."
                : `${consultCount} productos están a confirmar: te avisamos por WhatsApp si los tenemos.`}
            </p>
          )}
          <button type="button" className="text-link" onClick={openBag}>
            Editar mi bolsa
          </button>
        </aside>
        <form className="order-form" noValidate onSubmit={onSubmit} aria-label="Datos del pedido">
          {errorCount > 0 && (
            <p className="form-alert" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              {errorCount === 1
                ? "Hay 1 dato para revisar."
                : `Hay ${errorCount} datos para revisar.`}
            </p>
          )}
          <Field name="name" label="Nombre y apellido" error={errors.name}>
            {(props) => (
              <input
                {...props}
                name="name"
                type="text"
                autoComplete="name"
                maxLength={NAME_MAX + 20}
                value={values.name}
                onChange={(event) => update("name", event.target.value)}
              />
            )}
          </Field>
          <Field
            name="phone"
            label="Teléfono (WhatsApp)"
            error={errors.phone}
            hint="Por ejemplo 0981 123 456 o +595 981 123 456."
          >
            {(props) => (
              <input
                {...props}
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={values.phone}
                onChange={(event) => update("phone", event.target.value)}
              />
            )}
          </Field>

          <fieldset aria-describedby={errors.fulfillment ? "error-fulfillment" : undefined}>
            <legend>¿Cómo lo recibís?</legend>
            <div className="choices">
              {FULFILLMENTS.map((option, index) => (
                <Choice
                  key={option}
                  id={index === 0 ? "field-fulfillment" : undefined}
                  name="fulfillment"
                  value={option}
                  checked={values.fulfillment === option}
                  invalid={Boolean(errors.fulfillment)}
                  describedBy={errors.fulfillment ? "error-fulfillment" : undefined}
                  onChange={() => update("fulfillment", option)}
                >
                  {FULFILLMENT_LABEL[option]}
                </Choice>
              ))}
            </div>
            <FieldError name="fulfillment" error={errors.fulfillment} />
            {values.fulfillment === "pickup" && (
              <p className="field-hint">El punto de retiro te lo indicamos por WhatsApp.</p>
            )}
          </fieldset>

          {values.fulfillment === "delivery" && (
            <Field
              name="zone"
              label="Zona de delivery"
              error={errors.zone}
              hint={
                zone
                  ? shippingCostHint(zone.shippingNote)
                  : "El costo de envío se suma al total y lo confirmamos por WhatsApp."
              }
            >
              {(props) => (
                <select
                  {...props}
                  name="zone"
                  autoComplete="off"
                  value={values.zone}
                  onChange={(event) => update("zone", event.target.value)}
                >
                  <option value="">Elegí tu zona</option>
                  {business.deliveryZones.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}

          <fieldset aria-describedby={errors.payment ? "error-payment" : undefined}>
            <legend>Forma de pago</legend>
            <div className="choices">
              {PAYMENTS.map((option, index) => (
                <Choice
                  key={option}
                  id={index === 0 ? "field-payment" : undefined}
                  name="payment"
                  value={option}
                  checked={values.payment === option}
                  invalid={Boolean(errors.payment)}
                  describedBy={errors.payment ? "error-payment" : undefined}
                  onChange={() => update("payment", option)}
                >
                  {PAYMENT_LABEL[option]}
                </Choice>
              ))}
            </div>
            <FieldError name="payment" error={errors.payment} />
            <p className="field-hint">
              No pagás ahora: coordinamos el pago por WhatsApp cuando confirmemos tu pedido.
            </p>
          </fieldset>

          <Field
            name="notes"
            label="Notas (opcional)"
            error={errors.notes}
            hint={`Aclaraciones, horario o lo que quieras contarnos. Hasta ${NOTES_MAX} caracteres.`}
          >
            {(props) => (
              <textarea
                {...props}
                name="notes"
                rows={4}
                value={values.notes}
                onChange={(event) => update("notes", event.target.value)}
              />
            )}
          </Field>

          {!whatsapp && (
            <p className="form-alert" role="alert" id="whatsapp-missing">
              <AlertCircle size={18} aria-hidden="true" />
              El número de WhatsApp de la tienda todavía no está cargado, así que no se puede enviar
              el pedido.
            </p>
          )}
          <button
            type="submit"
            className="button button-whatsapp"
            disabled={!whatsapp}
            aria-describedby={!whatsapp ? "whatsapp-missing" : undefined}
          >
            <MessageCircle size={20} aria-hidden="true" />
            {whatsapp ? "Enviar pedido por WhatsApp" : "WhatsApp no disponible"}
          </button>
          <p className="small muted">
            Se abre WhatsApp con tu pedido ya escrito. Nada se envía desde este sitio ni se guarda
            tu información.
          </p>
        </form>
      </div>
    </section>
  );
}
