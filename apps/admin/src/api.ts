import { createTRPCUntypedClient, httpBatchLink, httpLink, splitLink } from "@trpc/client";
import {
  listProductsOutput,
  adminProductSchema,
  adminVariantSchema,
  listCategoriesOutput,
  adminCategorySchema,
  adminMediaSchema,
  staffSessionCurrentOutput,
  staffSessionProfile,
  mfaEnrollOutput,
  mfaActionOutput,
  staffLogoutOutput,
  staffSessionRefreshOutput,
  listDecantOrdersOutput,
  adminDecantWorkOrderSchema,
  executeDecantOutput,
  stockAvailabilitySchema,
  lotHistoryOutput,
  adminMovementSchema,
  openLotOutput,
  adminSerializedUnitSchema,
  listReturnedSerializedUnitsOutput,
  listSerializedUnitsOutput,
  accountOptionsOutput,
  listSalesChannelsOutput,
  listSaleOrdersOutput,
  listAvailableSerialUnitsOutput,
  searchSaleCustomersOutput,
  saleOrderSchema,
  removeSaleOrderOutput,
  listCustomerDepositsOutput,
  customerDepositSchema,
  listUndeliveredDecantSalesOutput,
  planDecantOutput,
  type CreateSaleOrderInput,
  type ListSaleOrdersInput,
  type ListAvailableSerialUnitsInput,
  type SearchSaleCustomersInput,
  type TransitionSaleOrderInput,
  type ConfirmSaleOrderInput,
  type RefundSaleOrderInput,
  type CreateCustomerDepositInput,
  type ApplyCustomerDepositInput,
  type RefundCustomerDepositInput,
  type PlanDecantInput,
  type ListProductsInput,
  type CreateProductInput,
  type UpdateProductInput,
  type CreateVariantInput,
  type CreateCategoryInput,
  type UpdateCategoryInput,
  type ActivateProductInput,
  type SetProductPublicationInput,
  type SetVariantVisibilityInput,
  type UpdateVariantInput,
  type StaffLoginInput,
  type StartDecantInput,
  type ExecuteDecantInput,
  type CreateAdjustmentInput,
  type OpenLotInput,
  type ListReturnedSerializedUnitsInput,
  type ListSerializedUnitsInput,
  type ReleaseSerializedUnitInput,
  listSuppliersOutput,
  listPurchaseOrdersOutput,
  purchaseOrderSchema,
  listGoodsReceiptsOutput,
  goodsReceiptSchema,
  receivableOrderSchema,
  receiptDraftSchema,
  listReceiptDraftsOutput,
  listSourcingScenariosOutput,
  sourcingScenarioSchema,
  convertSourcingScenarioOutput,
  type ConvertSourcingScenarioInput,
  type CreateReceiptDraftInput,
  type CreateSourcingScenarioInput,
  type PostReceiptInput,
  type TransitionPurchaseOrderInput,
  type PurchaseOrderDto,
  currentCashSessionOutput,
  cashSessionSchema,
  listCashSessionsOutput,
  dashboardSalesSchema,
  dashboardMarginSchema,
  dashboardInventorySchema,
  type CloseCashSessionInput,
  type OpenCashSessionInput,
  type RecordCashMovementInput,
  listStaffUsersOutput,
  staffUserSchema,
  listRolesOutput,
  roleSchema,
  permissionCatalogOutput,
  settingsOkOutput,
  type CreateStaffUserInput,
  type CreateRoleInput,
  type UpdateRoleInput,
  accountSchema,
  listAccountsOutput,
  listAccountMovementsOutput,
  accountMovementSchema,
  transferSchema,
  movementCategorySchema,
  listMovementCategoriesOutput,
  type CreateAccountInput,
  type UpdateAccountInput,
  type AdjustAccountInput,
  type ReverseAccountMovementInput,
  type ListAccountMovementsInput,
  type CreateTransferInput,
  type ReverseTransferInput,
  type CreateEntryInput,
  type CreateMovementCategoryInput,
  type RenameMovementCategoryInput,
  listCollectionFeeRatesOutput,
  orderPaymentsSchema,
  type SetCollectionFeeRateInput,
  type CreateSupplierPaymentInput,
  type ReverseSupplierPaymentInput,
} from "@joda/contracts";
import { createCsrfFetch } from "./csrf";

type PurchaseOrderStatus = PurchaseOrderDto["status"];

// La cookie __Host-joda_a es httpOnly: fetch la envía, JavaScript nunca la lee. Toda petición que
// escribe lleva además la cabecera CSRF de doble envío (WP-C26, csrf.ts).
const withCredentials = createCsrfFetch();

// Una mutación irreversible manda `Idempotency-Key` (docs/api-conventions.md §5): la clave viaja en el
// contexto de la operación y esa operación sale SOLA en su petición (`httpLink`, sin batch). La cabecera
// es de la petición entera: con `httpBatchLink` dos operaciones del mismo instante compartirían clave.
// Las demás operaciones siguen agrupadas como siempre.
const trpc = createTRPCUntypedClient({
  links: [
    splitLink({
      condition: (op) => typeof op.context.idempotencyKey === "string",
      true: httpLink({
        url: "/trpc",
        fetch: withCredentials,
        headers: ({ op }) => ({ "Idempotency-Key": String(op.context.idempotencyKey) }),
      }),
      // El inicio (WP-E15) y tesorería (WP-T06) piden varias cosas a la vez y cada una va en su
      // petición: se cargan y fallan por separado, y el lote no pasa los 100 caracteres de ruta que la
      // API rechaza (WP-E15c).
      false: splitLink({
        condition: (op) => op.path.startsWith("dashboard.") || op.path.startsWith("accounting."),
        true: httpLink({ url: "/trpc", fetch: withCredentials }),
        false: httpBatchLink({ url: "/trpc", fetch: withCredentials }),
      }),
    }),
  ],
});

export const api = {
  current: async () => staffSessionCurrentOutput.parse(await trpc.query("auth.session.current")),
  // WP-E15. El inicio: un procedimiento por permiso. Ventas e inventario no traen costos.
  dashboardSales: async () => dashboardSalesSchema.parse(await trpc.query("dashboard.sales", {})),
  dashboardMargin: async () =>
    dashboardMarginSchema.parse(await trpc.query("dashboard.margin", {})),
  dashboardInventory: async () =>
    dashboardInventorySchema.parse(await trpc.query("dashboard.inventory", {})),
  // WP-T04. Las cuentas donde entra un cobro, sin saldos (`sales.order:write`).
  listAccountOptions: async () =>
    accountOptionsOutput.parse(await trpc.query("accounting.accounts.options")),
  // WP-T06b. Comisiones por medio (leer: `accounting.account:read`; fijar: el dueño) y pagos a
  // proveedor de una orden de compra.
  collectionFeeRates: async () =>
    listCollectionFeeRatesOutput.parse(await trpc.query("accounting.accounts.feeRates")),
  setCollectionFeeRate: async (input: SetCollectionFeeRateInput, idempotencyKey: string) =>
    listCollectionFeeRatesOutput.parse(
      await trpc.mutation("accounting.accounts.setFeeRate", input, {
        context: { idempotencyKey },
      }),
    ),
  orderPayments: async (purchaseOrderId: string) =>
    orderPaymentsSchema.parse(
      await trpc.query("accounting.supplierPayments.byOrder", { purchaseOrderId }),
    ),
  createSupplierPayment: async (input: CreateSupplierPaymentInput, idempotencyKey: string) =>
    orderPaymentsSchema.parse(
      await trpc.mutation("accounting.supplierPayments.create", input, {
        context: { idempotencyKey },
      }),
    ),
  reverseSupplierPayment: async (input: ReverseSupplierPaymentInput, idempotencyKey: string) =>
    orderPaymentsSchema.parse(
      await trpc.mutation("accounting.supplierPayments.reverse", input, {
        context: { idempotencyKey },
      }),
    ),
  // WP-C22/E10. Caja y arqueo (`accounting.cashbox:*`). Abrir, registrar y cerrar mueven plata: llevan
  // `Idempotency-Key` y reintentar con la MISMA clave no repite el efecto.
  currentCashSession: async () =>
    currentCashSessionOutput.parse(await trpc.query("accounting.cashbox.current")),
  listCashSessions: async (cursor?: string) =>
    listCashSessionsOutput.parse(
      await trpc.query("accounting.cashbox.list", { cursor, limit: 20 }),
    ),
  openCashSession: async (input: OpenCashSessionInput, idempotencyKey: string) =>
    cashSessionSchema.parse(
      await trpc.mutation("accounting.cashbox.open", input, { context: { idempotencyKey } }),
    ),
  recordCashMovement: async (input: RecordCashMovementInput, idempotencyKey: string) =>
    cashSessionSchema.parse(
      await trpc.mutation("accounting.cashbox.recordMovement", input, {
        context: { idempotencyKey },
      }),
    ),
  closeCashSession: async (input: CloseCashSessionInput, idempotencyKey: string) =>
    cashSessionSchema.parse(
      await trpc.mutation("accounting.cashbox.close", input, { context: { idempotencyKey } }),
    ),
  // WP-T06. Tesorería. Cuentas, extracto y categorías se leen con `accounting.account:read` (dueño y
  // encargado). Todo lo que mueve plata o cambia una cuenta lleva `Idempotency-Key`.
  listAccounts: async (includeArchived: boolean) =>
    listAccountsOutput.parse(await trpc.query("accounting.accounts.list", { includeArchived })),
  listAccountMovements: async (input: ListAccountMovementsInput) =>
    listAccountMovementsOutput.parse(await trpc.query("accounting.accounts.movements", input)),
  createAccount: async (input: CreateAccountInput, idempotencyKey: string) =>
    accountSchema.parse(
      await trpc.mutation("accounting.accounts.create", input, { context: { idempotencyKey } }),
    ),
  updateAccount: async (input: UpdateAccountInput, idempotencyKey: string) =>
    accountSchema.parse(
      await trpc.mutation("accounting.accounts.update", input, { context: { idempotencyKey } }),
    ),
  setAccountArchived: async (id: string, archived: boolean, idempotencyKey: string) =>
    accountSchema.parse(
      await trpc.mutation(
        archived ? "accounting.accounts.archive" : "accounting.accounts.restore",
        { id },
        { context: { idempotencyKey } },
      ),
    ),
  adjustAccount: async (input: AdjustAccountInput, idempotencyKey: string) =>
    accountSchema.parse(
      await trpc.mutation("accounting.accounts.adjust", input, { context: { idempotencyKey } }),
    ),
  reverseAccountMovement: async (input: ReverseAccountMovementInput, idempotencyKey: string) =>
    accountSchema.parse(
      await trpc.mutation("accounting.accounts.reverseMovement", input, {
        context: { idempotencyKey },
      }),
    ),
  createTransfer: async (input: CreateTransferInput, idempotencyKey: string) =>
    transferSchema.parse(
      await trpc.mutation("accounting.transfers.create", input, { context: { idempotencyKey } }),
    ),
  reverseTransfer: async (input: ReverseTransferInput, idempotencyKey: string) =>
    transferSchema.parse(
      await trpc.mutation("accounting.transfers.reverse", input, { context: { idempotencyKey } }),
    ),
  createEntry: async (input: CreateEntryInput, idempotencyKey: string) =>
    accountMovementSchema.parse(
      await trpc.mutation("accounting.entries.create", input, { context: { idempotencyKey } }),
    ),
  listMovementCategories: async (includeInactive: boolean) =>
    listMovementCategoriesOutput.parse(
      await trpc.query("accounting.categories.list", { includeInactive }),
    ),
  createMovementCategory: async (input: CreateMovementCategoryInput, idempotencyKey: string) =>
    movementCategorySchema.parse(
      await trpc.mutation("accounting.categories.create", input, { context: { idempotencyKey } }),
    ),
  renameMovementCategory: async (input: RenameMovementCategoryInput, idempotencyKey: string) =>
    movementCategorySchema.parse(
      await trpc.mutation("accounting.categories.rename", input, { context: { idempotencyKey } }),
    ),
  setMovementCategoryActive: async (id: string, active: boolean, idempotencyKey: string) =>
    movementCategorySchema.parse(
      await trpc.mutation(
        active ? "accounting.categories.reactivate" : "accounting.categories.deactivate",
        { id },
        { context: { idempotencyKey } },
      ),
    ),
  login: async (input: StaffLoginInput) =>
    staffSessionProfile.parse(await trpc.mutation("auth.session.login", input)),
  refresh: async () => staffSessionRefreshOutput.parse(await trpc.mutation("auth.session.refresh")),
  logout: async () => staffLogoutOutput.parse(await trpc.mutation("auth.session.logout")),
  enroll: async () => mfaEnrollOutput.parse(await trpc.mutation("auth.mfa.enroll")),
  confirmEnroll: async (code: string) =>
    mfaActionOutput.parse(await trpc.mutation("auth.mfa.confirmEnroll", { code })),
  verify: async (code: string) =>
    mfaActionOutput.parse(await trpc.mutation("auth.mfa.verify", { code })),
  listProducts: async (input: ListProductsInput) =>
    listProductsOutput.parse(await trpc.query("catalog.product.list", input)),
  listCategories: async (cursor?: string) =>
    listCategoriesOutput.parse(await trpc.query("catalog.category.list", { cursor, limit: 200 })),
  createCategory: async (input: CreateCategoryInput) =>
    adminCategorySchema.parse(await trpc.mutation("catalog.category.create", input)),
  updateCategory: async (input: UpdateCategoryInput) =>
    adminCategorySchema.parse(await trpc.mutation("catalog.category.update", input)),
  activateProduct: async (input: ActivateProductInput) =>
    adminProductSchema.parse(await trpc.mutation("catalog.product.activate", input)),
  publishProduct: async (input: SetProductPublicationInput) =>
    adminProductSchema.parse(await trpc.mutation("catalog.product.publish", input)),
  unpublishProduct: async (input: SetProductPublicationInput) =>
    adminProductSchema.parse(await trpc.mutation("catalog.product.unpublish", input)),
  setVariantVisibility: async (input: SetVariantVisibilityInput) =>
    adminVariantSchema.parse(await trpc.mutation("catalog.variant.setVisibility", input)),
  createProduct: async (input: CreateProductInput) =>
    adminProductSchema.parse(await trpc.mutation("catalog.product.create", input)),
  updateProduct: async (input: UpdateProductInput) =>
    adminProductSchema.parse(await trpc.mutation("catalog.product.update", input)),
  createVariant: async (input: CreateVariantInput) =>
    adminVariantSchema.parse(await trpc.mutation("catalog.variant.create", input)),
  updateVariant: async (input: UpdateVariantInput) =>
    adminVariantSchema.parse(await trpc.mutation("catalog.variant.update", input)),
  // WP-E07. La cola de fraccionamiento ya llega agrupada por frasco de origen (RF-FRA-06).
  listDecantQueue: async () =>
    listDecantOrdersOutput.parse(await trpc.query("inventory.decant.list", {})),
  startDecantOrder: async (input: StartDecantInput) =>
    adminDecantWorkOrderSchema.parse(await trpc.mutation("inventory.decant.start", input)),
  executeDecantOrder: async (input: ExecuteDecantInput) =>
    executeDecantOutput.parse(await trpc.mutation("inventory.decant.execute", input)),
  // WP-E06. Saldo por variante, historial de un lote, ajuste, apertura de frasco y unidades
  // serializadas. La API todavía no lista lotes (WP-C27): se llega a uno por su identificador
  // o desde las unidades serializadas de una variante.
  stockAvailable: async (variantId: string) =>
    stockAvailabilitySchema.parse(await trpc.query("inventory.stock.available", { variantId })),
  lotHistory: async (lotId: string) =>
    lotHistoryOutput.parse(await trpc.query("inventory.lot.history", { lotId })),
  variantById: async (id: string) =>
    adminVariantSchema.parse(await trpc.query("catalog.variant.byId", { id })),
  // Ajuste y apertura son irreversibles: llevan `Idempotency-Key`, y reintentar con la MISMA clave no
  // repite el efecto si el primer envío sí llegó a registrarse.
  createAdjustment: async (input: CreateAdjustmentInput, idempotencyKey: string) =>
    adminMovementSchema.parse(
      await trpc.mutation("inventory.adjustment.create", input, { context: { idempotencyKey } }),
    ),
  openLot: async (input: OpenLotInput, idempotencyKey: string) =>
    openLotOutput.parse(
      await trpc.mutation("inventory.lot.open", input, { context: { idempotencyKey } }),
    ),
  listSerials: async (input: ListSerializedUnitsInput) =>
    listSerializedUnitsOutput.parse(await trpc.query("inventory.serial.list", input)),
  // WP-E08b. La cola de inspección de relojes devueltos y la liberación (irreversible: lleva
  // `Idempotency-Key`). Ninguna de las dos respuestas trae costos.
  listReturnedSerials: async (input: ListReturnedSerializedUnitsInput) =>
    listReturnedSerializedUnitsOutput.parse(await trpc.query("inventory.serial.returned", input)),
  releaseSerial: async (input: ReleaseSerializedUnitInput, idempotencyKey: string) =>
    adminSerializedUnitSchema.parse(
      await trpc.mutation("inventory.serial.release", input, { context: { idempotencyKey } }),
    ),
  // WP-E08. Ventas: pedido, reserva (pasar a `awaiting_payment`), confirmación, anulación y señas.
  // Lo irreversible (confirmar, anular, registrar/aplicar/devolver una seña) lleva `Idempotency-Key`:
  // reintentar con la MISMA clave no repite el efecto si el primer envío sí llegó. Ninguna respuesta
  // trae el costo de lo vendido (B11g): no hay nada que mostrar ni que ocultar.
  listSalesChannels: async () =>
    listSalesChannelsOutput.parse(await trpc.query("sales.channel.list")),
  listSaleOrders: async (input: ListSaleOrdersInput) =>
    listSaleOrdersOutput.parse(await trpc.query("sales.order.list", input)),
  saleOrderById: async (id: string) =>
    saleOrderSchema.parse(await trpc.query("sales.order.byId", { id })),
  // WP-E08c: lo que elige quien arma el pedido, con `sales.order:write`. Sin lote ni costo.
  searchSaleCustomers: async (input: SearchSaleCustomersInput) =>
    searchSaleCustomersOutput.parse(await trpc.query("sales.customer.search", input)),
  listAvailableSerialUnits: async (input: ListAvailableSerialUnitsInput) =>
    listAvailableSerialUnitsOutput.parse(await trpc.query("sales.serial.available", input)),
  createSaleOrder: async (input: CreateSaleOrderInput) =>
    saleOrderSchema.parse(await trpc.mutation("sales.order.create", input)),
  removeSaleOrder: async (id: string) =>
    removeSaleOrderOutput.parse(await trpc.mutation("sales.order.remove", { id })),
  transitionSaleOrder: async (input: TransitionSaleOrderInput) =>
    saleOrderSchema.parse(await trpc.mutation("sales.order.transition", input)),
  confirmSaleOrder: async (input: ConfirmSaleOrderInput, idempotencyKey: string) =>
    saleOrderSchema.parse(
      await trpc.mutation("sales.order.confirm", input, { context: { idempotencyKey } }),
    ),
  refundSaleOrder: async (input: RefundSaleOrderInput, idempotencyKey: string) =>
    saleOrderSchema.parse(
      await trpc.mutation("sales.order.refund", input, { context: { idempotencyKey } }),
    ),
  listDeposits: async (customerId: string) =>
    listCustomerDepositsOutput.parse(
      await trpc.query("sales.deposit.list", { customerId, limit: 100 }),
    ),
  createDeposit: async (input: CreateCustomerDepositInput, idempotencyKey: string) =>
    customerDepositSchema.parse(
      await trpc.mutation("sales.deposit.create", input, { context: { idempotencyKey } }),
    ),
  applyDeposit: async (input: ApplyCustomerDepositInput, idempotencyKey: string) =>
    customerDepositSchema.parse(
      await trpc.mutation("sales.deposit.applyToOrder", input, { context: { idempotencyKey } }),
    ),
  unlinkDeposit: async (id: string) =>
    customerDepositSchema.parse(await trpc.mutation("sales.deposit.unlink", { id })),
  refundDeposit: async (input: RefundCustomerDepositInput, idempotencyKey: string) =>
    customerDepositSchema.parse(
      await trpc.mutation("sales.deposit.refund", input, { context: { idempotencyKey } }),
    ),
  // Cobradas sin entrega (WP-C13i): sin cliente ni importes. Replanificar es `inventory.decant.plan`.
  listUndeliveredSales: async () =>
    listUndeliveredDecantSalesOutput.parse(
      await trpc.query("inventory.decant.undeliveredSales", {}),
    ),
  planDecantOrder: async (input: PlanDecantInput) =>
    planDecantOutput.parse(await trpc.mutation("inventory.decant.plan", input)),
  // WP-E09. Compras: órdenes (C14), recepciones (C15) y escenarios de sourcing (C16b). Las órdenes y
  // las recepciones contabilizadas traen costos: solo las lee quien tiene `market.purchase_order:read`.
  // El depósito (`:receive` sin `:read`) solo ve la orden y el borrador SIN precios.
  listSuppliers: async () =>
    listSuppliersOutput.parse(await trpc.query("market.supplier.list", { limit: 200 })),
  listPurchaseOrders: async (input: {
    status?: PurchaseOrderStatus;
    cursor?: string;
    limit?: number;
  }) => listPurchaseOrdersOutput.parse(await trpc.query("market.purchaseOrder.list", input)),
  purchaseOrderById: async (id: string) =>
    purchaseOrderSchema.parse(await trpc.query("market.purchaseOrder.byId", { id })),
  transitionPurchaseOrder: async (input: TransitionPurchaseOrderInput) =>
    purchaseOrderSchema.parse(await trpc.mutation("market.purchaseOrder.transition", input)),
  approvePurchaseOrder: async (input: { id: string; reason?: string | null }) =>
    purchaseOrderSchema.parse(await trpc.mutation("market.purchaseOrder.approve", input)),
  listGoodsReceipts: async (purchaseOrderId: string) =>
    listGoodsReceiptsOutput.parse(
      await trpc.query("market.receipt.list", { purchaseOrderId, limit: 200 }),
    ),
  goodsReceiptById: async (id: string) =>
    goodsReceiptSchema.parse(await trpc.query("market.receipt.byId", { id })),
  receivableOrder: async (code: string) =>
    receivableOrderSchema.parse(await trpc.query("market.receipt.receivableOrder", { code })),
  createReceiptDraft: async (input: CreateReceiptDraftInput) =>
    receiptDraftSchema.parse(await trpc.mutation("market.receipt.createDraft", input)),
  listReceiptDrafts: async () =>
    listReceiptDraftsOutput.parse(await trpc.query("market.receipt.drafts", { limit: 200 })),
  cancelReceiptDraft: async (input: { id: string; reason?: string | null }) =>
    receiptDraftSchema.parse(await trpc.mutation("market.receipt.cancel", input)),
  // Contabilizar crea lotes y el asiento: irreversible, lleva `Idempotency-Key`.
  postReceipt: async (input: PostReceiptInput, idempotencyKey: string) =>
    goodsReceiptSchema.parse(
      await trpc.mutation("market.receipt.post", input, { context: { idempotencyKey } }),
    ),
  listSourcingScenarios: async () =>
    listSourcingScenariosOutput.parse(await trpc.query("market.sourcing.list", { limit: 200 })),
  createSourcingScenario: async (input: CreateSourcingScenarioInput) =>
    sourcingScenarioSchema.parse(await trpc.mutation("market.sourcing.create", input)),
  // Convertir crea la orden de compra: irreversible, lleva `Idempotency-Key`.
  convertSourcingScenario: async (input: ConvertSourcingScenarioInput, idempotencyKey: string) =>
    convertSourcingScenarioOutput.parse(
      await trpc.mutation("market.sourcing.convert", input, { context: { idempotencyKey } }),
    ),
  // WP-C24. Usuarios y roles del personal: leer exige `settings.user:read`; cambiar, `settings.user:write`.
  // Quitar un rol o desactivar a alguien corta su acceso en la petición siguiente.
  listStaffUsers: async (cursor?: string) =>
    listStaffUsersOutput.parse(await trpc.query("settings.user.list", { cursor, limit: 200 })),
  createStaffUser: async (input: CreateStaffUserInput) =>
    staffUserSchema.parse(await trpc.mutation("settings.user.create", input)),
  assignStaffRole: async (input: { userId: string; roleId: string }) =>
    staffUserSchema.parse(await trpc.mutation("settings.user.assignRole", input)),
  removeStaffRole: async (input: { userId: string; roleId: string }) =>
    staffUserSchema.parse(await trpc.mutation("settings.user.removeRole", input)),
  setStaffUserActive: async (input: { userId: string; isActive: boolean }) =>
    staffUserSchema.parse(await trpc.mutation("settings.user.setActive", input)),
  listRoles: async () => listRolesOutput.parse(await trpc.query("settings.role.list")),
  listPermissionCatalog: async () =>
    permissionCatalogOutput.parse(await trpc.query("settings.permission.list")),
  createRole: async (input: CreateRoleInput) =>
    roleSchema.parse(await trpc.mutation("settings.role.create", input)),
  updateRole: async (input: UpdateRoleInput) =>
    roleSchema.parse(await trpc.mutation("settings.role.update", input)),
  removeRole: async (id: string) =>
    settingsOkOutput.parse(await trpc.mutation("settings.role.remove", { id })),
  uploadProductMedia: async (input: { productId: string; file: File; altText: string }) => {
    const body = new FormData();
    // C09 lee los campos al recibir el archivo: deben preceder a `file`.
    body.append("productId", input.productId);
    body.append("altText", input.altText);
    body.append("file", input.file);
    const response = await withCredentials("/media/products", { method: "POST", body });
    const result: unknown = await response.json();
    if (!response.ok) {
      const message =
        typeof result === "object" && result !== null && "message" in result
          ? String(result.message)
          : "No se pudo subir la imagen.";
      throw new Error(message);
    }
    return adminMediaSchema.parse(result);
  },
};
