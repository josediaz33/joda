import {
  approvePurchaseOrderInput,
  cancelReceiptInput,
  createReceiptDraftInput,
  goodsReceiptSchema,
  listGoodsReceiptsInput,
  listGoodsReceiptsOutput,
  listReceiptDraftsInput,
  listReceiptDraftsOutput,
  postReceiptInput,
  receiptByIdInput,
  receiptDraftSchema,
  receivableOrderInput,
  receivableOrderSchema,
  createPurchaseOrderInput,
  createSupplierInput,
  listPurchaseOrdersInput,
  listPurchaseOrdersOutput,
  listSuppliersInput,
  listSuppliersOutput,
  purchaseOrderByIdInput,
  purchaseOrderSchema,
  removePurchaseOrderOutput,
  supplierByIdInput,
  supplierSchema,
  transitionPurchaseOrderInput,
  updateSupplierInput,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import { buildIdempotencyRequest } from "../../middleware/idempotency.js";
import { router, staffProcedure } from "../../trpc/trpc.js";
import type { RequestContext } from "../../trpc/context.js";
import { createSourcingRouter } from "../sourcing/router.js";
import * as receiptService from "./receiptService.js";
import * as service from "./service.js";

function requireDb(db: PrismaClient | null): PrismaClient {
  if (!db)
    throw toTRPCError(
      appError("INTERNAL", 500, "El servidor no tiene la base de datos configurada."),
    );
  return db;
}
function staff(ctx: RequestContext): service.MarketContext {
  if (ctx.audience === "staff" && ctx.userId && ctx.tenantId && ctx.sessionId)
    return {
      userId: ctx.userId,
      tenantId: ctx.tenantId,
      audience: "staff",
      sessionId: ctx.sessionId,
      auditMeta: {
        ip: ctx.req.ip,
        userAgent: ctx.req.headers["user-agent"] ?? null,
        requestId: ctx.requestId,
      },
    };
  throw toTRPCError(
    appError("UNAUTHENTICATED_SESSION_EXPIRED", 401, "Necesitás una sesión de personal."),
  );
}

function requireDeps(deps: receiptService.ReceiptServiceDeps | null) {
  if (!deps)
    throw toTRPCError(appError("INTERNAL", 500, "El servidor no tiene el reloj configurado."));
  return deps;
}

// Recepciones (WP-C15). El depósito carga el borrador con `:receive`, sin precios; la contabiliza
// quien además tiene `:read` (el servicio lo comprueba: `meta.permission` es uno solo, §9.3).
const RECEIVE = { permission: "market.purchase_order:receive" } as const;
const READ_ORDERS = { permission: "market.purchase_order:read" } as const;

export function createMarketRouter(
  db: PrismaClient | null,
  deps: receiptService.ReceiptServiceDeps | null = null,
) {
  return router({
    // Escenarios de compra y su conversión en orden (WP-C16b).
    sourcing: createSourcingRouter(db),
    supplier: router({
      list: staffProcedure
        .meta({ permission: "market.supplier:read" })
        .input(listSuppliersInput)
        .output(listSuppliersOutput)
        .query(({ ctx, input }) => service.listSuppliers(requireDb(db), staff(ctx), input)),
      byId: staffProcedure
        .meta({ permission: "market.supplier:read" })
        .input(supplierByIdInput)
        .output(supplierSchema)
        .query(({ ctx, input }) => service.getSupplier(requireDb(db), staff(ctx), input.id)),
      create: staffProcedure
        .meta({ permission: "market.supplier:write" })
        .input(createSupplierInput)
        .output(supplierSchema)
        .mutation(({ ctx, input }) => service.createSupplier(requireDb(db), staff(ctx), input)),
      update: staffProcedure
        .meta({ permission: "market.supplier:write" })
        .input(updateSupplierInput)
        .output(supplierSchema)
        .mutation(({ ctx, input }) => service.updateSupplier(requireDb(db), staff(ctx), input)),
    }),
    receipt: router({
      receivableOrder: staffProcedure
        .meta(RECEIVE)
        .input(receivableOrderInput)
        .output(receivableOrderSchema)
        .query(({ ctx, input }) =>
          receiptService.getReceivableOrder(requireDb(db), staff(ctx), input.code),
        ),
      createDraft: staffProcedure
        .meta(RECEIVE)
        .input(createReceiptDraftInput)
        .output(receiptDraftSchema)
        .mutation(({ ctx, input }) =>
          receiptService.createReceiptDraft(requireDb(db), staff(ctx), requireDeps(deps), input),
        ),
      drafts: staffProcedure
        .meta(RECEIVE)
        .input(listReceiptDraftsInput)
        .output(listReceiptDraftsOutput)
        .query(({ ctx, input }) =>
          receiptService.listReceiptDrafts(requireDb(db), staff(ctx), input),
        ),
      cancel: staffProcedure
        .meta(RECEIVE)
        .input(cancelReceiptInput)
        .output(receiptDraftSchema)
        .mutation(({ ctx, input }) =>
          receiptService.cancelReceiptDraft(requireDb(db), staff(ctx), input),
        ),
      list: staffProcedure
        .meta(READ_ORDERS)
        .input(listGoodsReceiptsInput)
        .output(listGoodsReceiptsOutput)
        .query(({ ctx, input }) =>
          receiptService.listGoodsReceipts(requireDb(db), staff(ctx), input),
        ),
      byId: staffProcedure
        .meta(READ_ORDERS)
        .input(receiptByIdInput)
        .output(goodsReceiptSchema)
        .query(({ ctx, input }) =>
          receiptService.getGoodsReceipt(requireDb(db), staff(ctx), input.id),
        ),
      // Irreversible: acepta `Idempotency-Key` (docs/api-conventions.md §5).
      post: staffProcedure
        .meta(RECEIVE)
        .input(postReceiptInput)
        .output(goodsReceiptSchema)
        .mutation(({ ctx, input }) =>
          receiptService.postReceipt(
            requireDb(db),
            staff(ctx),
            requireDeps(deps),
            input,
            ctx.grantedPermissions?.has("market.purchase_order:read") === true,
            buildIdempotencyRequest(ctx.req, input),
          ),
        ),
    }),
    purchaseOrder: router({
      list: staffProcedure
        .meta({ permission: "market.purchase_order:read" })
        .input(listPurchaseOrdersInput)
        .output(listPurchaseOrdersOutput)
        .query(({ ctx, input }) => service.listOrders(requireDb(db), staff(ctx), input)),
      byId: staffProcedure
        .meta({ permission: "market.purchase_order:read" })
        .input(purchaseOrderByIdInput)
        .output(purchaseOrderSchema)
        .query(({ ctx, input }) => service.getOrder(requireDb(db), staff(ctx), input.id)),
      create: staffProcedure
        .meta({ permission: "market.purchase_order:write" })
        .input(createPurchaseOrderInput)
        .output(purchaseOrderSchema)
        .mutation(({ ctx, input }) => service.createOrder(requireDb(db), staff(ctx), input)),
      remove: staffProcedure
        .meta({ permission: "market.purchase_order:write" })
        .input(purchaseOrderByIdInput)
        .output(removePurchaseOrderOutput)
        .mutation(async ({ ctx, input }) => {
          await service.removeOrder(requireDb(db), staff(ctx), input.id);
          return { ok: true as const };
        }),
      transition: staffProcedure
        .meta({ permission: "market.purchase_order:write" })
        .input(transitionPurchaseOrderInput)
        .output(purchaseOrderSchema)
        .mutation(({ ctx, input }) => service.transitionOrder(requireDb(db), staff(ctx), input)),
      approve: staffProcedure
        .meta({ permission: "market.purchase_order:approve" })
        .input(approvePurchaseOrderInput)
        .output(purchaseOrderSchema)
        .mutation(({ ctx, input }) =>
          service.transitionOrder(
            requireDb(db),
            staff(ctx),
            { ...input, toStatus: "approved" },
            "market.purchaseOrder.approve",
          ),
        ),
    }),
  });
}
