"use client";
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Check, MessageCircle } from "lucide-react";
import { formatPyg } from "@joda/ui/format/money";
import { business, whatsappDigits } from "@/config/business";
import {
  CHECKOUT_STEPS,
  STEP_TITLE,
  checkStep,
  reachableStep,
  stepOfField,
  type CheckoutStep,
} from "@/lib/cart/checkout-steps";
import {
  EMPTY_ORDER_FORM,
  NAME_MAX,
  NOTES_MAX,
  buildOrderMessage,
  buildWhatsappUrl,
  parseOrderForm,
  shippingCostHint,
  type Fulfillment,
  type OrderField,
  type OrderFormValues,
  type Payment,
} from "@/lib/cart/order";
import { CartNotices } from "./cart-notices";
import { useOffers } from "./offers-provider";
import { Field, OptionCards } from "./pedido/fields";
import { FULFILLMENT_OPTIONS, paymentOptions } from "./pedido/options";
import { OrderSummary } from "./pedido/order-summary";
import { Review } from "./pedido/review";
import { useCheckoutHistory } from "./pedido/use-checkout-history";
import { useStore } from "./store-provider";

const CHECKOUT_INTRO =
  "Completá tus datos y te armamos el mensaje. Lo enviás vos por WhatsApp y ahí confirmamos todo: no se cobra nada en el sitio ni se reserva stock hasta entonces.";

const ZONE_IDS = business.deliveryZones.map((zone) => zone.id);
/** Hasta cuántas zonas se ofrecen como opciones a un clic; con más, una lista. */
const ZONE_CARDS_MAX = 4;

/** El segundo clic de un doble clic cae sobre el botón del paso siguiente: se ignora. */
function ignoreDoubleClick(event: MouseEvent<HTMLButtonElement>) {
  if (event.detail > 1) event.preventDefault();
}

function Progress({ step }: { step: CheckoutStep }) {
  return (
    <ol className="checkout-progress" aria-label="Pasos del pedido">
      {CHECKOUT_STEPS.map((number) => (
        <li
          key={number}
          className={number < step ? "is-done" : number === step ? "is-current" : undefined}
          aria-current={number === step ? "step" : undefined}
        >
          <span className="progress-mark" aria-hidden="true">
            {number < step ? <Check size={16} /> : number}
          </span>
          <span>
            {STEP_TITLE[number]}
            {number < step && <span className="sr-only"> (completado)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function Checkout() {
  const router = useRouter();
  const { hydrated, items, total, count, unverified, openBag, setLastOrderUrl, priceNow } =
    useStore();
  const { offers, endsAt } = useOffers();
  const [repriced, setRepriced] = useState(false);
  const [values, setValues] = useState<OrderFormValues>(EMPTY_ORDER_FORM);
  // Pasos en los que ya se intentó avanzar: desde ahí los errores se corrigen en vivo.
  const [attempted, setAttempted] = useState<readonly CheckoutStep[]>([]);
  const { step, advance, goBackTo } = useCheckoutHistory((wanted) =>
    reachableStep(values, ZONE_IDS, wanted),
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(step);
  const whatsapp = whatsappDigits();

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    // jsdom no trae `scrollIntoView`.
    stepHeading.current?.closest("form")?.scrollIntoView?.({ block: "start" });
    stepHeading.current?.focus({ preventScroll: true });
  }, [step]);

  function update<Field extends OrderField>(field: Field, value: OrderFormValues[Field]) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function send() {
    const result = parseOrderForm(values, ZONE_IDS);
    if (!result.ok) {
      setAttempted([1, 2]);
      goBackTo(stepOfField(result.firstInvalid));
      return;
    }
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

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 3) return send();
    setAttempted((current) => [...current, step]);
    const { firstInvalid } = checkStep(values, ZONE_IDS, step);
    if (firstInvalid) {
      const field = document.getElementById(`field-${firstInvalid}`);
      field?.focus({ preventScroll: true });
      // Al centro: `focus()` solo no ve la barra fija del celular y el campo quedaba tapado.
      field?.scrollIntoView?.({ block: "center" });
      return;
    }
    setRepriced(false);
    advance();
  }

  const errors = attempted.includes(step) ? checkStep(values, ZONE_IDS, step).errors : {};
  const errorCount = Object.keys(errors).length;
  const zone = business.deliveryZones.find((entry) => entry.id === values.zone);
  const review = step === 3 ? parseOrderForm(values, ZONE_IDS) : null;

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
        {step === 1 && <p className="muted">{CHECKOUT_INTRO}</p>}
      </div>
      <CartNotices />
      <div className="checkout-layout">
        <OrderSummary
          items={items}
          count={count}
          total={total}
          delivery={values.fulfillment === "delivery"}
          onEditBag={openBag}
        />
        <form className="order-form" noValidate onSubmit={onSubmit} aria-label="Datos del pedido">
          <Progress step={step} />
          <h2 className="step-title" ref={stepHeading} tabIndex={-1}>
            <span className="sr-only">Paso {step} de 3: </span>
            {STEP_TITLE[step]}
          </h2>
          {errorCount > 0 && (
            <p className="form-alert" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              {errorCount === 1
                ? "Hay 1 dato para revisar."
                : `Hay ${errorCount} datos para revisar.`}
            </p>
          )}

          {step === 1 && (
            <>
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
              <OptionCards
                name="fulfillment"
                legend="¿Cómo lo recibís?"
                options={FULFILLMENT_OPTIONS}
                value={values.fulfillment}
                error={errors.fulfillment}
                onChange={(value) => update("fulfillment", value as Fulfillment)}
              />
              {values.fulfillment === "delivery" &&
                (business.deliveryZones.length <= ZONE_CARDS_MAX ? (
                  <OptionCards
                    name="zone"
                    legend="Zona de delivery"
                    options={business.deliveryZones.map((entry) => ({
                      value: entry.id,
                      title: entry.label,
                    }))}
                    value={values.zone}
                    error={errors.zone}
                    compact
                    onChange={(value) => update("zone", value)}
                  >
                    <p className="field-hint">
                      {zone
                        ? shippingCostHint(zone.shippingNote)
                        : "El costo de envío se suma al total y lo confirmamos por WhatsApp."}
                    </p>
                  </OptionCards>
                ) : (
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
                ))}
            </>
          )}

          {step === 2 && (
            <>
              <OptionCards
                name="payment"
                legend="Forma de pago"
                options={paymentOptions(values.fulfillment)}
                value={values.payment}
                error={errors.payment}
                onChange={(value) => update("payment", value as Payment)}
              >
                <p className="field-hint">
                  No pagás ahora: coordinamos el pago por WhatsApp cuando confirmemos tu pedido.
                </p>
              </OptionCards>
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
            </>
          )}

          {review?.ok && (
            <Review
              order={review.data}
              items={items}
              total={total}
              onEditDelivery={() => goBackTo(1)}
              onEditPayment={() => goBackTo(2)}
              onEditBag={openBag}
            />
          )}

          <div className="checkout-actions">
            {/* En el celular el resumen queda arriba: el total acompaña a la barra. */}
            <p className="checkout-bar-total">
              <span>Total</span>
              <strong>{formatPyg(total.toString())}</strong>
            </p>
            {step === 3 && repriced && (
              <p className="form-alert" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                Los precios de tu pedido cambiaron. Revisá el total y volvé a enviarlo.
              </p>
            )}
            {step === 3 && !whatsapp && (
              <p className="form-alert" role="alert" id="whatsapp-missing">
                <AlertCircle size={16} aria-hidden="true" />
                El número de WhatsApp de la tienda todavía no está cargado, así que no se puede
                enviar el pedido.
              </p>
            )}
            <div className="checkout-buttons">
              {step > 1 && (
                <button
                  type="button"
                  className="button button-outline checkout-back"
                  aria-label="Volver"
                  onClick={(event) => {
                    // El segundo clic de un doble clic no retrocede otra vez.
                    if (event.detail <= 1) goBackTo((step - 1) as CheckoutStep);
                  }}
                >
                  <ArrowLeft size={24} aria-hidden="true" />
                  <span>Volver</span>
                </button>
              )}
              {step === 3 ? (
                <button
                  key="send"
                  type="submit"
                  className="button button-whatsapp"
                  disabled={!whatsapp}
                  aria-describedby={!whatsapp ? "whatsapp-missing" : undefined}
                  onClick={ignoreDoubleClick}
                >
                  <MessageCircle size={24} aria-hidden="true" />
                  {whatsapp ? "Enviar pedido por WhatsApp" : "WhatsApp no disponible"}
                </button>
              ) : (
                <button
                  key={`next-${step}`}
                  type="submit"
                  className="button checkout-next"
                  onClick={ignoreDoubleClick}
                >
                  {step === 1 ? "Continuar al pago" : "Revisar pedido"}
                </button>
              )}
            </div>
          </div>
          {step === 3 && (
            <p className="small muted">
              Se abre WhatsApp con tu pedido ya escrito. Nada se envía desde este sitio ni se guarda
              tu información.
            </p>
          )}
        </form>
      </div>
    </section>
  );
}
