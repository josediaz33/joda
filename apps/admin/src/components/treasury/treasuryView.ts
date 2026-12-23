import type {
  AccountDto,
  AccountMovementDto,
  AccountTypeDto,
  MovementCategoryDto,
} from "@joda/contracts";
import { asuncionDay, asuncionInstant } from "@joda/ui/format/date";
import { formatMoneyMinor } from "@joda/ui/format/money";
import { CSRF_REJECTED_CODE, CSRF_RELOAD_MESSAGE } from "../../csrf";
import { appCodeOf } from "../decants/decantErrors";
import { isUncertainOutcome } from "../inventory/inventoryErrors";

// Tesorería en el admin (WP-T06; docs/domain-rules.md RN-TES-01…11). Solo presenta: los saldos los
// proyecta la base y las reglas las comprueban la API y la base. Las sumas de la pantalla son de
// enteros en la unidad menor (BigInt), sin conversiones ni redondeos.

export type Currency = AccountDto["currency"];

export const ACCOUNT_TYPE_LABELS: Record<AccountTypeDto, string> = {
  cash: "Efectivo",
  bank: "Banco",
  wallet: "Billetera",
  credit_card: "Tarjeta de crédito",
  debt: "Deuda",
  other: "Otra",
};

/** En tarjeta y deuda el saldo es lo que se debe (RN-TES-03). */
export function isDebtType(type: AccountTypeDto): boolean {
  return type === "credit_card" || type === "debt";
}

/** Los tipos a los que se puede corregir una cuenta: los de su misma naturaleza (RN-TES-01). */
export function sameNatureTypes(type: AccountTypeDto): AccountTypeDto[] {
  return (Object.keys(ACCOUNT_TYPE_LABELS) as AccountTypeDto[]).filter(
    (candidate) => isDebtType(candidate) === isDebtType(type),
  );
}

export interface CapitalSummary {
  /** Lo que hay en efectivo, bancos, billeteras y otras, en guaraníes. */
  availablePyg: string;
  /** Lo que se debe en tarjetas y deudas, en guaraníes. */
  debtPyg: string;
  /** Lo mismo en dólares; `null` si no hay ninguna cuenta en dólares. */
  usd: { available: string; debt: string } | null;
}

/**
 * El capital de las cuentas activas, sin restar las deudas ni convertir los dólares (decisión
 * provisional de WP-T06): cada número es la suma de saldos de la misma moneda y naturaleza.
 */
export function capitalSummary(accounts: readonly AccountDto[]): CapitalSummary {
  const sum = (currency: Currency, debt: boolean) =>
    accounts
      .filter(
        (account) =>
          account.archivedAt === null &&
          account.currency === currency &&
          isDebtType(account.type) === debt,
      )
      .reduce((total, account) => total + BigInt(account.balanceMinor), 0n)
      .toString();
  const hasUsd = accounts.some((a) => a.archivedAt === null && a.currency === "USD");
  return {
    availablePyg: sum("PYG", false),
    debtPyg: sum("PYG", true),
    usd: hasUsd ? { available: sum("USD", false), debt: sum("USD", true) } : null,
  };
}

// ---------------------------------------------------------------------
// Categorías
// ---------------------------------------------------------------------

/** Las que escribe el sistema (saldos y el cobro): nunca se eligen a mano (RN-TES-08, RN-TES-10). */
const RESERVED_CODES = new Set(["balance", "sale_refund", "deposit", "deposit_refund"]);

/** Las activas del mismo sentido que se pueden elegir a mano. */
export function selectableCategories(
  categories: readonly MovementCategoryDto[],
  direction: "in" | "out",
): MovementCategoryDto[] {
  return categories.filter(
    (category) =>
      category.isActive &&
      category.direction === direction &&
      !(category.code !== null && RESERVED_CODES.has(category.code)),
  );
}

export type EntryKind = "expense" | "withdrawal" | "return" | "income";

export const ENTRY_KINDS: Record<
  EntryKind,
  { label: string; direction: "in" | "out"; code: string | null }
> = {
  expense: { label: "Gasto", direction: "out", code: null },
  withdrawal: { label: "Retiro personal", direction: "out", code: "personal_withdrawal" },
  return: { label: "Devolución personal", direction: "in", code: "personal_return" },
  income: { label: "Otro ingreso", direction: "in", code: null },
};

/** Las categorías que se eligen en cada clase de egreso o ingreso manual. */
export function entryCategories(
  categories: readonly MovementCategoryDto[],
  kind: EntryKind,
): MovementCategoryDto[] {
  const { direction, code } = ENTRY_KINDS[kind];
  const selectable = selectableCategories(categories, direction);
  if (code !== null) return selectable.filter((category) => category.code === code);
  // El retiro y la devolución personal tienen su propia opción: no se repiten acá.
  return selectable.filter(
    (category) => category.code !== "personal_withdrawal" && category.code !== "personal_return",
  );
}

// ---------------------------------------------------------------------
// Fechas (día calendario de Asunción)
// ---------------------------------------------------------------------

export function todayInAsuncion(now: Date = new Date()): string {
  return asuncionDay(now);
}

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

// Años 1900 a 2999: fuera de eso el día siguiente puede no existir como fecha (9999-12-31).
const DAY = /^(19|2\d)\d{2}-\d{2}-\d{2}$/;

/**
 * Los instantes de un rango de días («desde» y «hasta» incluidos) para la API, que incluye `from` y
 * excluye `to`. Un campo vacío deja ese extremo abierto.
 */
export function rangeInstants(from: string, to: string): { from?: string; to?: string } {
  return {
    ...(DAY.test(from) && { from: asuncionInstant(from) }),
    ...(DAY.test(to) && { to: asuncionInstant(nextDay(to)) }),
  };
}

/**
 * La fecha de un movimiento cargado a mano. Hoy (o sin fecha) no se manda: queda el instante actual.
 * Un día anterior queda al mediodía de Asunción.
 */
export function occurredAtFor(day: string, today: string): string | undefined {
  return day === "" || day === today ? undefined : asuncionInstant(day, 12);
}

// ---------------------------------------------------------------------
// Extracto y diario
// ---------------------------------------------------------------------

export type TypeFilter = "all" | "in" | "out";

export interface MovementFilters {
  /** `""` es «todas las cuentas». */
  accountId: string;
  type: TypeFilter;
  categoryId: string;
}

/**
 * Lo que no es ingreso ni egreso del negocio en el diario de todas las cuentas: una transferencia
 * entre cuentas propias y lo de «Saldos y ajustes» (saldo inicial, ajustes, arqueo y sus inversos).
 */
function isNotOperating(movement: AccountMovementDto): boolean {
  return movement.transferId !== null || movement.category?.code === "balance";
}

/**
 * El lado del que cuenta un movimiento. Un inverso cuenta en el lado que corrige: anular un gasto
 * pertenece a los egresos (y los resta), no a los ingresos.
 */
function countedAs(movement: AccountMovementDto): "in" | "out" {
  if (movement.reversesMovementId === null) return movement.direction;
  return movement.direction === "in" ? "out" : "in";
}

/**
 * Lo que se ve con los filtros, lo más reciente primero. Con todas las cuentas, el tipo (ingreso o
 * egreso) deja afuera lo que no es operación del negocio.
 */
export function filterMovements(
  movements: readonly AccountMovementDto[],
  filters: MovementFilters,
): AccountMovementDto[] {
  return movements
    .filter(
      (movement) =>
        (filters.accountId === "" || movement.accountId === filters.accountId) &&
        (filters.categoryId === "" || movement.category?.id === filters.categoryId) &&
        (filters.type === "all" ||
          (countedAs(movement) === filters.type &&
            (filters.accountId !== "" || !isNotOperating(movement)))),
    )
    .sort((a, b) =>
      a.occurredAt === b.occurredAt
        ? b.id.localeCompare(a.id)
        : b.occurredAt.localeCompare(a.occurredAt),
    );
}

export interface Totals {
  income: string;
  expense: string;
  /** Ingresos menos egresos. */
  net: string;
}

/**
 * Los totales. Con una cuenta, en su moneda y con todo lo que entró y salió de ella. Con todas, en
 * guaraníes (el valor de cada movimiento a su cambio) y solo la operación: sin transferencias ni
 * saldos y ajustes (decisión provisional de WP-T06). Un movimiento inverso no suma del otro lado:
 * resta del lado que corrige, así anular un gasto no infla los ingresos.
 */
export function movementTotals(
  movements: readonly AccountMovementDto[],
  allAccounts: boolean,
): Totals {
  let income = 0n;
  let expense = 0n;
  for (const movement of movements) {
    if (allAccounts && isNotOperating(movement)) continue;
    const amount = BigInt(allAccounts ? movement.amountPyg : movement.amountMinor);
    const signed = movement.reversesMovementId === null ? amount : -amount;
    if (countedAs(movement) === "in") income += signed;
    else expense += signed;
  }
  return {
    income: income.toString(),
    expense: expense.toString(),
    net: (income - expense).toString(),
  };
}

export function signedAmount(movement: AccountMovementDto): string {
  const sign = movement.direction === "in" ? "+" : "−";
  return `${sign} ${formatMoneyMinor(movement.amountMinor, movement.currency)}`;
}

/** El concepto, y en una pata de transferencia también la otra cuenta. */
export function movementDescription(
  movement: AccountMovementDto,
  all: readonly AccountMovementDto[],
  accountNames: ReadonlyMap<string, string>,
): string {
  if (movement.transferId === null) return movement.concept;
  const other = all.find((m) => m.transferId === movement.transferId && m.id !== movement.id);
  const name = other && accountNames.get(other.accountId);
  // El concepto por defecto de una transferencia ya nombra la otra cuenta.
  if (!name || movement.concept.includes(name)) return movement.concept;
  const direction = movement.direction === "in" ? "desde" : "a";
  return `Transferencia ${direction} ${name} · ${movement.concept}`;
}

/** El comprobante solo es un enlace si es `http://` o `https://`: nunca otro esquema. */
export function referenceHref(reference: string): string | null {
  return /^https?:\/\//i.test(reference) ? reference : null;
}

/** Qué se puede hacer con un renglón; el resto se corrige desde donde nació. */
export type RowAction =
  | { kind: "reverse" }
  | { kind: "reverseTransfer"; transferId: string }
  | { kind: "note"; text: string }
  | null;

export function rowAction(
  movement: AccountMovementDto,
  can: { reverse: boolean; transfer: boolean },
): RowAction {
  // Un inverso, o algo ya anulado, no se vuelve a anular.
  if (movement.reversesMovementId !== null || movement.reversedByMovementId !== null) {
    return {
      kind: "note",
      text: movement.reversedByMovementId !== null ? "Anulado" : "Anulación",
    };
  }
  if (movement.transferId !== null) {
    return can.transfer ? { kind: "reverseTransfer", transferId: movement.transferId } : null;
  }
  if (movement.supplierPaymentId !== null) {
    return { kind: "note", text: "Se anula desde la orden de compra" };
  }
  if (movement.paymentId !== null)
    return { kind: "note", text: "Cobro: se corrige desde la venta" };
  if (movement.kind === "cash_opening" || movement.kind === "cash_count") return null;
  return can.reverse ? { kind: "reverse" } : null;
}

// ---------------------------------------------------------------------
// Errores
// ---------------------------------------------------------------------

const FIXED_MESSAGES: Readonly<Record<string, string>> = {
  NOT_FOUND: "Ya no existe o no tenés permiso. La pantalla se actualizó.",
  FORBIDDEN_INSUFFICIENT_PERMISSION: "Tu rol no puede hacer esta operación.",
};

/**
 * El mensaje de una operación de tesorería. Los conflictos y validaciones llegan de la API en español
 * y se muestran tal cual; todas llevan `Idempotency-Key`, así que reintentar es seguro.
 */
export function treasuryErrorMessage(cause: unknown, fallback: string): string {
  const code = appCodeOf(cause);
  if (code === CSRF_REJECTED_CODE) return CSRF_RELOAD_MESSAGE;
  if (code !== null && code in FIXED_MESSAGES) return FIXED_MESSAGES[code]!;
  const isBusinessCode =
    code !== null && (code.startsWith("CONFLICT_") || code.startsWith("VALIDATION_"));
  if (isBusinessCode && cause instanceof Error && cause.message) {
    if (code === "CONFLICT_ACCOUNT_ARCHIVED") return `${cause.message} Reactivala en «Cuentas».`;
    return code === "CONFLICT_CASH_SESSION_CLOSED"
      ? `${cause.message} La caja se abre en «Caja»; un movimiento de una sesión ya cerrada se corrige con un movimiento nuevo.`
      : cause.message;
  }
  if (isUncertainOutcome(cause)) {
    return `${fallback} No sabemos si llegó: reintentá desde acá, que es seguro y no se duplica. Si cerrás este diálogo, revisá antes el extracto.`;
  }
  return fallback;
}

export function treasuryReadErrorMessage(cause: unknown, what: string): string {
  if (appCodeOf(cause) === "NOT_FOUND") {
    return `No se pudieron consultar ${what}: ya no tenés permiso para verlos.`;
  }
  if (cause instanceof TooManyMovementsError) return cause.message;
  return `No se pudieron consultar ${what}. Intentá de nuevo.`;
}

/** El rango trae más de lo que la pantalla suma: mejor no mostrar totales parciales. */
export class TooManyMovementsError extends Error {
  constructor() {
    super("Hay demasiados movimientos en ese período: acortá las fechas.");
    this.name = "TooManyMovementsError";
  }
}

/** «3,3» (o «3.3») en puntos básicos: 330. `null` si no es un porcentaje con hasta dos decimales. */
export function parseFeePercent(text: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}
