// Pasos del pedido (WP-S21): qué campos revisa cada paso. La validación sigue siendo
// `parseOrderForm` sobre el formulario entero; acá solo se filtra lo que toca cada paso.
import {
  parseOrderForm,
  type OrderErrors,
  type OrderField,
  type OrderFormValues,
  FIELD_ORDER,
} from "./order";

export type CheckoutStep = 1 | 2 | 3;

export const STEP_TITLE: Record<CheckoutStep, string> = {
  1: "Entrega",
  2: "Pago",
  3: "Revisar y enviar",
};

export const CHECKOUT_STEPS: readonly CheckoutStep[] = [1, 2, 3];

/** El último paso no tiene campos propios: muestra lo cargado. */
const STEP_FIELDS: Record<CheckoutStep, readonly OrderField[]> = {
  1: ["name", "phone", "fulfillment", "zone"],
  2: ["payment", "notes"],
  3: [],
};

export type StepCheck = { errors: OrderErrors; firstInvalid: OrderField | null };

export function checkStep(
  values: OrderFormValues,
  zoneIds: readonly string[],
  step: CheckoutStep,
): StepCheck {
  const result = parseOrderForm(values, zoneIds);
  const errors: OrderErrors = {};
  if (!result.ok) {
    for (const field of STEP_FIELDS[step]) {
      if (result.errors[field]) errors[field] = result.errors[field];
    }
  }
  return { errors, firstInvalid: FIELD_ORDER.find((field) => errors[field]) ?? null };
}

export function stepOfField(field: OrderField): CheckoutStep {
  return STEP_FIELDS[1].includes(field) ? 1 : 2;
}

/** El paso pedido (por «atrás» o «adelante» del navegador), sin saltear datos que falten. */
export function reachableStep(
  values: OrderFormValues,
  zoneIds: readonly string[],
  wanted: CheckoutStep,
): CheckoutStep {
  if (wanted > 1 && checkStep(values, zoneIds, 1).firstInvalid) return 1;
  if (wanted > 2 && checkStep(values, zoneIds, 2).firstInvalid) return 2;
  return wanted;
}
