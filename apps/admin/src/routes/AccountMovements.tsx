import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { AccountDto, AccountMovementDto } from "@joda/contracts";
import { formatInstantDate } from "@joda/ui/format/date";
import { formatMoneyMinor } from "@joda/ui/format/money";
import { Button } from "@joda/ui/primitives/button";
import { EmptyNotice, LoadingNotice, QueryStatus } from "../components/feedback/QueryStatus";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { TOUCH_LINK } from "../components/layout/touch";
import {
  useAccounts,
  useCategories,
  useMovements,
  type MovementOrigin,
} from "../components/treasury/data";
import { SelectField, TextField } from "../components/treasury/forms";
import {
  EntryDialog,
  ReverseDialog,
  TransferDialog,
  type ReverseTarget,
} from "../components/treasury/MoneyDialogs";
import {
  filterMovements,
  isDebtType,
  movementDescription,
  movementTotals,
  rangeInstants,
  referenceHref,
  rowAction,
  signedAmount,
  todayInAsuncion,
  treasuryReadErrorMessage,
  type TypeFilter,
} from "../components/treasury/treasuryView";
import { useSession } from "../session";

const PAGE = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El origen pedido por la URL (`?pedido=`, `?sena=`, `?orden=`); lo que no es un id se ignora. */
function originOf(params: URLSearchParams): {
  filter: MovementOrigin;
  label: string;
  back: { to: string; text: string; permission: string } | null;
} | null {
  const [order, deposit, purchase] = ["pedido", "sena", "orden"].map((name) => {
    const value = params.get(name);
    return value !== null && UUID.test(value) ? value : null;
  });
  if (order) {
    return {
      filter: { saleOrderId: order },
      label: "Solo el dinero de un pedido.",
      back: { to: `/ventas/${order}`, text: "Volver al pedido", permission: "sales.order:read" },
    };
  }
  if (deposit) {
    return { filter: { depositId: deposit }, label: "Solo el dinero de una seña.", back: null };
  }
  if (purchase) {
    return {
      filter: { purchaseOrderId: purchase },
      label: "Solo los pagos de una orden de compra.",
      back: {
        to: `/compras/${purchase}`,
        text: "Volver a la orden",
        permission: "market.purchase_order:read",
      },
    };
  }
  return null;
}

type Dialog =
  | { kind: "transfer" }
  | { kind: "entry" }
  | { kind: "reverse"; target: ReverseTarget; what: string };

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-control border border-border-subtle bg-surface p-3">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd className="mt-1 text-lg font-semibold break-words">{value}</dd>
    </div>
  );
}

function Reference({ reference }: { reference: string }) {
  const href = referenceHref(reference);
  return href ? (
    <a className={`${TOUCH_LINK} break-all`} href={href} target="_blank" rel="noopener noreferrer">
      {reference}
    </a>
  ) : (
    <span className="break-all">{reference}</span>
  );
}

// El extracto de una cuenta y el diario de todas (WP-T06; decisión provisional: una sola pantalla con
// «Todas las cuentas»). La ve quien tiene `accounting.account:read`; anular un movimiento es del
// dueño (`accounting.account:write`) y anular una transferencia, de quien transfiere.
export default function AccountMovements() {
  const session = useSession();
  const can = (code: string) => session.data?.permissions.some((p) => p === code) ?? false;
  const canTransfer = can("accounting.transfer:write");
  const canRecord = can("accounting.entry:write");
  const canReverse = can("accounting.account:write");
  const [params, setParams] = useSearchParams();
  const accountId = params.get("cuenta") ?? "";
  const today = todayInAsuncion();
  const monthStart = `${today.slice(0, 8)}01`;
  const origin = originOf(params);
  // Al llegar desde un pedido, una seña o una orden se ve todo su dinero, sin acotar fechas.
  const [from, setFrom] = useState(origin ? "" : monthStart);
  const [to, setTo] = useState(origin ? "" : today);
  const [type, setType] = useState<TypeFilter>("all");
  const [categoryId, setCategoryId] = useState("");
  const [visible, setVisible] = useState(PAGE);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);

  const accounts = useAccounts();
  const categories = useCategories();
  const movements = useMovements(accounts.data, rangeInstants(from, to), origin?.filter);
  const all: AccountDto[] = accounts.data ?? [];
  const names = new Map(all.map((account) => [account.id, account.name]));
  const account = all.find((candidate) => candidate.id === accountId);
  const allAccounts = accountId === "";
  const currency = account?.currency ?? "PYG";
  const rows = filterMovements(movements.data ?? [], { accountId, type, categoryId });
  const totals = movementTotals(rows, allAccounts);
  const money = (minor: string) => formatMoneyMinor(minor, currency);
  const negativeTotal = totals.income.startsWith("-") || totals.expense.startsWith("-");

  /** Cambiar un filtro vuelve a la primera página de la lista. */
  function filtering<T>(apply: (value: T) => void) {
    return (value: T) => {
      setVisible(PAGE);
      apply(value);
    };
  }

  function chooseAccount(value: string) {
    const next = new URLSearchParams(params);
    if (value === "") next.delete("cuenta");
    else next.set("cuenta", value);
    setParams(next, { replace: true });
  }

  function seeEverything() {
    setParams(accountId === "" ? {} : { cuenta: accountId }, { replace: true });
    setVisible(PAGE);
    setFrom(monthStart);
    setTo(today);
  }

  /** Del movimiento al pedido o a la orden de compra de la que nace. */
  function originLink(movement: AccountMovementDto) {
    const link =
      movement.saleOrderId !== null && can("sales.order:read")
        ? { to: `/ventas/${movement.saleOrderId}`, text: "Ver el pedido" }
        : movement.purchaseOrderId !== null && can("market.purchase_order:read")
          ? { to: `/compras/${movement.purchaseOrderId}`, text: "Ver la orden de compra" }
          : null;
    return (
      link && (
        <Link className={`${TOUCH_LINK} block`} to={link.to}>
          {link.text}
          <span className="sr-only">: {movement.concept}</span>
        </Link>
      )
    );
  }

  function actionCell(movement: AccountMovementDto, description: string) {
    const action = rowAction(movement, { reverse: canReverse, transfer: canTransfer });
    if (action === null) return "—";
    if (action.kind === "note") {
      return <span className="text-text-secondary">{action.text}</span>;
    }
    const what = `${description}: ${signedAmount(movement)}`;
    const transfer = action.kind === "reverseTransfer";
    return (
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          setDialog({
            kind: "reverse",
            what,
            target: transfer
              ? { kind: "transfer", transferId: action.transferId }
              : { kind: "movement", movementId: movement.id },
          })
        }
      >
        {transfer ? "Anular transferencia" : "Anular"}
        <span className="sr-only"> {description}</span>
      </Button>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 tabIndex={-1} className="font-display text-heading-lg">
        Movimientos
      </h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        El extracto de una cuenta o el diario de todas, por fechas, tipo y categoría.
      </p>
      <p className="mt-2">
        <Link className={TOUCH_LINK} to="/cuentas">
          Volver a las cuentas
        </Link>
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {canTransfer && accounts.data && (
          <Button type="button" variant="outline" onClick={() => setDialog({ kind: "transfer" })}>
            Transferir
          </Button>
        )}
        {canRecord && accounts.data && (
          <Button type="button" variant="outline" onClick={() => setDialog({ kind: "entry" })}>
            Registrar egreso o ingreso
          </Button>
        )}
      </div>

      {origin && (
        <div className="mt-4 rounded-control border border-border-subtle bg-surface p-3">
          <p className="font-semibold">{origin.label}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {origin.back && can(origin.back.permission) && (
              <Link className={TOUCH_LINK} to={origin.back.to}>
                {origin.back.text}
              </Link>
            )}
            <Button type="button" variant="outline" size="sm" onClick={seeEverything}>
              Ver todos los movimientos
            </Button>
          </div>
        </div>
      )}

      <form
        aria-label="Filtros"
        className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        onSubmit={(event) => event.preventDefault()}
      >
        <SelectField
          id="filter-account"
          label="Cuenta"
          value={accountId}
          onChange={filtering(chooseAccount)}
          options={[
            { value: "", label: "Todas las cuentas" },
            ...all.map((candidate) => ({
              value: candidate.id,
              label: candidate.archivedAt ? `${candidate.name} (archivada)` : candidate.name,
            })),
          ]}
        />
        <TextField
          id="filter-from"
          label="Desde"
          type="date"
          value={from}
          onChange={filtering(setFrom)}
        />
        <TextField
          id="filter-to"
          label="Hasta"
          type="date"
          value={to}
          onChange={filtering(setTo)}
        />
        <SelectField
          id="filter-type"
          label="Tipo"
          value={type}
          onChange={filtering((value: string) => setType(value as TypeFilter))}
          options={[
            { value: "all", label: "Todos" },
            { value: "in", label: "Ingresos" },
            { value: "out", label: "Egresos" },
          ]}
        />
        <SelectField
          id="filter-category"
          label="Categoría"
          value={categoryId}
          onChange={filtering(setCategoryId)}
          options={[
            { value: "", label: "Todas" },
            ...(categories.data ?? []).map((category) => ({
              value: category.id,
              label: category.name,
            })),
          ]}
        />
      </form>

      <QueryStatus
        className="mt-6"
        query={accounts}
        loading="las cuentas"
        message={(error) => treasuryReadErrorMessage(error, "las cuentas")}
      />
      {accounts.data && movements.isPending && (
        <LoadingNotice className="mt-6" what="los movimientos" />
      )}
      {movements.isError && (
        <QueryStatus
          className="mt-6"
          query={movements}
          loading="los movimientos"
          message={(error) => treasuryReadErrorMessage(error, "los movimientos")}
        />
      )}
      {movements.data && (
        <>
          <dl
            aria-label="Totales del período"
            className={`mt-6 grid gap-3 sm:grid-cols-2 ${account ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}
          >
            <Total label="Ingresos" value={money(totals.income)} />
            <Total label="Egresos" value={money(totals.expense)} />
            <Total label="Balance neto del período" value={money(totals.net)} />
            {account && (
              <Total
                label={isDebtType(account.type) ? "Se debe hoy" : "Saldo actual"}
                value={money(account.balanceMinor)}
              />
            )}
          </dl>
          {allAccounts && (
            <p className="mt-2 text-sm text-text-secondary">
              En guaraníes, al cambio de cada movimiento. No suman las transferencias entre cuentas
              propias ni los saldos iniciales y ajustes.
            </p>
          )}

          {negativeTotal && (
            <p className="mt-2 text-sm text-text-secondary">
              Un total queda en negativo porque hay anulaciones de movimientos anteriores al
              período.
            </p>
          )}

          {rows.length === 0 ? (
            <EmptyNotice className="mt-4">No hay movimientos con esos filtros.</EmptyNotice>
          ) : (
            <div className="mt-4 md:overflow-x-auto">
              <CardTable className="text-sm">
                <caption className="sr-only">Movimientos</caption>
                <CardTableHead>
                  <CardTableColumn>Fecha</CardTableColumn>
                  {allAccounts && <CardTableColumn>Cuenta</CardTableColumn>}
                  <CardTableColumn>Descripción</CardTableColumn>
                  <CardTableColumn>Categoría</CardTableColumn>
                  <CardTableColumn>Importe</CardTableColumn>
                  <CardTableColumn>Comprobante</CardTableColumn>
                  <CardTableColumn>Acciones</CardTableColumn>
                </CardTableHead>
                <CardTableBody>
                  {rows.slice(0, visible).map((movement) => {
                    const description = movementDescription(movement, movements.data, names);
                    return (
                      <CardTableRow key={movement.id} className="align-top">
                        <CardTableCell label="Fecha">
                          {formatInstantDate(movement.occurredAt)}
                        </CardTableCell>
                        {allAccounts && (
                          <CardTableCell label="Cuenta">
                            {names.get(movement.accountId) ?? "—"}
                          </CardTableCell>
                        )}
                        <CardTableCell rowHeader label="Descripción" className="font-normal!">
                          <span className="break-words">{description}</span>
                          {originLink(movement)}
                        </CardTableCell>
                        <CardTableCell label="Categoría">
                          {movement.category?.name ?? (movement.transferId ? "Transferencia" : "—")}
                        </CardTableCell>
                        <CardTableCell label="Importe">
                          <span className="whitespace-nowrap">{signedAmount(movement)}</span>
                        </CardTableCell>
                        <CardTableCell label="Comprobante">
                          {movement.reference ? <Reference reference={movement.reference} /> : "—"}
                        </CardTableCell>
                        <CardTableCell label="Acciones">
                          {actionCell(movement, description)}
                        </CardTableCell>
                      </CardTableRow>
                    );
                  })}
                </CardTableBody>
              </CardTable>
            </div>
          )}
          {rows.length > visible && (
            <Button className="mt-4" variant="outline" onClick={() => setVisible(visible + PAGE)}>
              Ver más movimientos ({rows.length - visible})
            </Button>
          )}
        </>
      )}

      {dialog?.kind === "transfer" && <TransferDialog accounts={all} onClose={close} />}
      {dialog?.kind === "entry" && (
        <EntryDialog
          accounts={all}
          {...(accountId !== "" && { defaultAccountId: accountId })}
          onClose={close}
        />
      )}
      {dialog?.kind === "reverse" && (
        <ReverseDialog target={dialog.target} what={dialog.what} onClose={close} />
      )}
    </main>
  );
}
