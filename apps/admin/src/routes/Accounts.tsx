import { useState } from "react";
import { Link } from "react-router-dom";
import type { AccountDto } from "@joda/contracts";
import { formatMoneyMinor } from "@joda/ui/format/money";
import { Button } from "@joda/ui/primitives/button";
import { EmptyNotice, QueryStatus } from "../components/feedback/QueryStatus";
import { TOUCH_LINK } from "../components/layout/touch";
import {
  AdjustAccountDialog,
  ArchiveAccountDialog,
  EditAccountDialog,
  NewAccountDialog,
} from "../components/treasury/AccountDialogs";
import { useAccounts } from "../components/treasury/data";
import { FeeRates } from "../components/treasury/FeeRates";
import { EntryDialog, TransferDialog } from "../components/treasury/MoneyDialogs";
import {
  ACCOUNT_TYPE_LABELS,
  capitalSummary,
  isDebtType,
  treasuryReadErrorMessage,
} from "../components/treasury/treasuryView";
import { useSession } from "../session";

type Dialog =
  | { kind: "new" }
  | { kind: "transfer" }
  | { kind: "entry" }
  | { kind: "edit" | "archive" | "adjust"; account: AccountDto };

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-control border border-border-subtle bg-surface p-4">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd className="mt-1 text-xl font-semibold break-words">{value}</dd>
    </div>
  );
}

function AccountCard({
  account,
  canManage,
  onAction,
}: {
  account: AccountDto;
  canManage: boolean;
  onAction: (kind: "edit" | "archive" | "adjust") => void;
}) {
  const archived = account.archivedAt !== null;
  return (
    <li className="flex flex-col rounded-control border border-border-subtle bg-surface p-4">
      <h2 className="font-semibold break-words">{account.name}</h2>
      <p className="text-sm text-text-secondary">
        {ACCOUNT_TYPE_LABELS[account.type]}
        {account.currency === "USD" && " · en dólares"}
        {account.isCashbox && " · se maneja desde la caja"}
        {archived && " · archivada"}
      </p>
      <p className="mt-3 text-2xl font-semibold break-words">
        {formatMoneyMinor(account.balanceMinor, account.currency)}
      </p>
      <p className="text-sm text-text-secondary">
        {isDebtType(account.type) ? "Se debe" : "Saldo actual"}
      </p>
      <p className="mt-3">
        <Link className={TOUCH_LINK} to={`/cuentas/movimientos?cuenta=${account.id}`}>
          Ver movimientos<span className="sr-only"> de {account.name}</span>
        </Link>
      </p>
      {canManage && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => onAction("edit")}>
            Editar<span className="sr-only"> {account.name}</span>
          </Button>
          {/* La caja no se ajusta ni se archiva: se maneja desde «Caja» (RN-TES-07). */}
          {!account.isCashbox && !archived && (
            <Button type="button" variant="outline" onClick={() => onAction("adjust")}>
              Ajustar<span className="sr-only"> {account.name}</span>
            </Button>
          )}
          {!account.isCashbox && (
            <Button type="button" variant="outline" onClick={() => onAction("archive")}>
              {archived ? "Reactivar" : "Archivar"}
              <span className="sr-only"> {account.name}</span>
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

// Cuentas de dinero con su saldo (WP-T06, docs/domain-rules.md RN-TES-01…07). La ve quien tiene
// `accounting.account:read` (dueño y encargado); el vendedor no. Cada acción pide además su permiso:
// administrar y ajustar es del dueño; transferir y registrar, de dueño y encargado.
export default function Accounts() {
  const session = useSession();
  const can = (code: string) => session.data?.permissions.some((p) => p === code) ?? false;
  const canManage = can("accounting.account:write");
  const canTransfer = can("accounting.transfer:write");
  const canRecord = can("accounting.entry:write");
  const accounts = useAccounts();
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const all = accounts.data ?? [];
  const visible = all.filter((account) => showArchived || account.archivedAt === null);
  const capital = capitalSummary(all);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 tabIndex={-1} className="font-display text-heading-lg">
        Cuentas
      </h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        Dónde está la plata y lo que se debe: caja, bancos, billeteras, tarjetas y deudas.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {canManage && (
          <Button type="button" onClick={() => setDialog({ kind: "new" })}>
            Nueva cuenta
          </Button>
        )}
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
      <p className="mt-2 flex flex-wrap gap-x-4">
        <Link className={TOUCH_LINK} to="/cuentas/movimientos">
          Ver todos los movimientos
        </Link>
        {canManage && (
          <Link className={TOUCH_LINK} to="/cuentas/categorias">
            Administrar categorías
          </Link>
        )}
      </p>

      <QueryStatus
        className="mt-6"
        query={accounts}
        loading="las cuentas"
        message={(error) => treasuryReadErrorMessage(error, "las cuentas")}
      />
      {accounts.data && (
        <>
          <section aria-labelledby="capital-title" className="mt-6">
            <h2 id="capital-title" className="sr-only">
              Capital total
            </h2>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat
                label="Capital disponible"
                value={formatMoneyMinor(capital.availablePyg, "PYG")}
              />
              <Stat
                label="Se debe (tarjetas y deudas)"
                value={formatMoneyMinor(capital.debtPyg, "PYG")}
              />
              {capital.usd && (
                <>
                  <Stat
                    label="Disponible en dólares"
                    value={formatMoneyMinor(capital.usd.available, "USD")}
                  />
                  <Stat
                    label="Se debe en dólares"
                    value={formatMoneyMinor(capital.usd.debt, "USD")}
                  />
                </>
              )}
            </dl>
            <p className="mt-2 text-sm text-text-secondary">
              Cuentas activas. Las deudas no se restan y los dólares no se convierten.
            </p>
          </section>

          <label className="mt-6 flex items-center gap-2 max-md:min-h-11">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(event) => setShowArchived(event.target.checked)}
            />
            Mostrar archivadas
          </label>
          {visible.length === 0 ? (
            <EmptyNotice className="mt-4">
              No hay cuentas. {canManage && "Creá la primera con «Nueva cuenta»."}
            </EmptyNotice>
          ) : (
            <ul aria-label="Cuentas" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  canManage={canManage}
                  onAction={(kind) => setDialog({ kind, account })}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <FeeRates canManage={canManage} />

      {dialog?.kind === "new" && <NewAccountDialog onClose={close} />}
      {dialog?.kind === "transfer" && <TransferDialog accounts={all} onClose={close} />}
      {dialog?.kind === "entry" && <EntryDialog accounts={all} onClose={close} />}
      {dialog?.kind === "edit" && <EditAccountDialog account={dialog.account} onClose={close} />}
      {dialog?.kind === "archive" && (
        <ArchiveAccountDialog account={dialog.account} onClose={close} />
      )}
      {dialog?.kind === "adjust" && (
        <AdjustAccountDialog
          // El saldo que muestra es el último leído, no el de cuando se abrió.
          account={all.find((account) => account.id === dialog.account.id) ?? dialog.account}
          onClose={close}
        />
      )}
    </main>
  );
}
