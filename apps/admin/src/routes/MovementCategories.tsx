import { useState } from "react";
import { Link } from "react-router-dom";
import {
  createMovementCategoryInput,
  renameMovementCategoryInput,
  type MovementCategoryDto,
} from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { QueryStatus } from "../components/feedback/QueryStatus";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { TOUCH_LINK } from "../components/layout/touch";
import { useCategories, useMoneyAction } from "../components/treasury/data";
import { FormDialog, RadioGroup, TextField } from "../components/treasury/forms";
import { treasuryReadErrorMessage } from "../components/treasury/treasuryView";

type Dialog = { kind: "new" } | { kind: "rename" | "toggle"; category: MovementCategoryDto };

const NAME_ERROR = "Escribí el nombre (hasta 60 caracteres).";

function NewCategoryDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [direction, setDirection] = useState<"in" | "out">("out");
  const [error, setError] = useState("");
  const action = useMoneyAction();

  async function submit() {
    const parsed = createMovementCategoryInput.safeParse({ name, direction });
    setError(parsed.success ? "" : NAME_ERROR);
    if (!parsed.success) return false;
    return action.run(
      parsed.data,
      (key) => api.createMovementCategory(parsed.data, key),
      "No se pudo crear la categoría.",
    );
  }

  return (
    <FormDialog
      title="Nueva categoría"
      description="El sentido se elige ahora y no cambia."
      submitLabel="Crear categoría"
      pendingLabel="Creando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        id="category-name"
        label="Nombre"
        value={name}
        onChange={setName}
        error={error || undefined}
        maxLength={60}
      />
      <RadioGroup
        legend="Sentido"
        name="category-direction"
        value={direction}
        onChange={setDirection}
        options={[
          { value: "out", label: "Egreso" },
          { value: "in", label: "Ingreso" },
        ]}
      />
    </FormDialog>
  );
}

function RenameCategoryDialog({
  category,
  onClose,
}: {
  category: MovementCategoryDto;
  onClose: () => void;
}) {
  const [name, setName] = useState(category.name);
  const [error, setError] = useState("");
  const action = useMoneyAction();

  async function submit() {
    const parsed = renameMovementCategoryInput.safeParse({ id: category.id, name });
    setError(parsed.success ? "" : NAME_ERROR);
    if (!parsed.success) return false;
    return action.run(
      parsed.data,
      (key) => api.renameMovementCategory(parsed.data, key),
      "No se pudo renombrar la categoría.",
    );
  }

  return (
    <FormDialog
      title={`Renombrar ${category.name}`}
      description="Los movimientos ya cargados muestran el nombre nuevo."
      submitLabel="Guardar"
      pendingLabel="Guardando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        id="category-name"
        label="Nombre"
        value={name}
        onChange={setName}
        error={error || undefined}
        maxLength={60}
      />
    </FormDialog>
  );
}

function ToggleCategoryDialog({
  category,
  onClose,
}: {
  category: MovementCategoryDto;
  onClose: () => void;
}) {
  const action = useMoneyAction();
  const activate = !category.isActive;
  return (
    <FormDialog
      title={`${activate ? "Reactivar" : "Desactivar"} ${category.name}`}
      description={
        activate
          ? "Vuelve a ofrecerse al registrar movimientos."
          : "Deja de ofrecerse; los movimientos que la usan la conservan."
      }
      submitLabel={activate ? "Reactivar" : "Desactivar"}
      pendingLabel="Guardando…"
      action={action}
      onSubmit={() =>
        action.run(
          { id: category.id, activate },
          (key) => api.setMovementCategoryActive(category.id, activate, key),
          "No se pudo cambiar la categoría.",
        )
      }
      onClose={onClose}
    />
  );
}

// Categorías de movimiento (WP-T06 sobre WP-T02, RN-TES-08). Solo el dueño
// (`accounting.account:write`). Las del sistema se renombran, no se desactivan.
export default function MovementCategories() {
  const categories = useCategories();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const directionLabel = { in: "Ingreso", out: "Egreso" } as const;

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <h1 tabIndex={-1} className="font-display text-heading-lg">
        Categorías de movimiento
      </h1>
      <p className="mt-2">
        <Link className={TOUCH_LINK} to="/cuentas">
          Volver a las cuentas
        </Link>
      </p>
      <Button className="mt-2" type="button" onClick={() => setDialog({ kind: "new" })}>
        Nueva categoría
      </Button>
      <QueryStatus
        className="mt-4"
        query={categories}
        loading="las categorías"
        message={(error) => treasuryReadErrorMessage(error, "las categorías")}
      />
      {categories.data && (
        <div className="mt-4 md:overflow-x-auto">
          <CardTable>
            <caption className="sr-only">Categorías de movimiento</caption>
            <CardTableHead>
              <CardTableColumn>Nombre</CardTableColumn>
              <CardTableColumn>Sentido</CardTableColumn>
              <CardTableColumn>Estado</CardTableColumn>
              <CardTableColumn>Acciones</CardTableColumn>
            </CardTableHead>
            <CardTableBody>
              {categories.data.map((category) => (
                <CardTableRow key={category.id}>
                  <CardTableCell rowHeader label="Nombre">
                    {category.name}
                  </CardTableCell>
                  <CardTableCell label="Sentido">
                    {category.direction ? directionLabel[category.direction] : "Saldos"}
                  </CardTableCell>
                  <CardTableCell label="Estado">
                    {category.isActive ? "Activa" : "Desactivada"}
                    {category.isProtected && " · del sistema"}
                  </CardTableCell>
                  <CardTableCell label="Acciones">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setDialog({ kind: "rename", category })}
                      >
                        Renombrar<span className="sr-only"> {category.name}</span>
                      </Button>
                      {!category.isProtected && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setDialog({ kind: "toggle", category })}
                        >
                          {category.isActive ? "Desactivar" : "Reactivar"}
                          <span className="sr-only"> {category.name}</span>
                        </Button>
                      )}
                    </div>
                  </CardTableCell>
                </CardTableRow>
              ))}
            </CardTableBody>
          </CardTable>
        </div>
      )}

      {dialog?.kind === "new" && <NewCategoryDialog onClose={close} />}
      {dialog?.kind === "rename" && (
        <RenameCategoryDialog category={dialog.category} onClose={close} />
      )}
      {dialog?.kind === "toggle" && (
        <ToggleCategoryDialog category={dialog.category} onClose={close} />
      )}
    </main>
  );
}
