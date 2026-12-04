import { PrismaClient } from "@joda/db";
import type { CreateReceiptDraftInput, PostReceiptInput } from "@joda/contracts";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uuidGenerator } from "../../adapters/uuidGenerator.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { hashIdempotencyRequestBody } from "../../middleware/idempotency.js";
import { router } from "../../trpc/trpc.js";
import { createMarketRouter } from "./router.js";
import * as receipts from "./receiptService.js";
import * as market from "./service.js";

const TENANT = "c1500000-0000-4000-a000-000000000001";
const OTHER_TENANT = "c1500000-0000-4000-a000-000000000002";
const OWNER = "c1500000-0000-4000-a001-000000000001";
const OWNER_SESSION = "c1500000-0000-4000-a002-000000000001";
const WAREHOUSE = "c1500000-0000-4000-a001-000000000002";
const WAREHOUSE_SESSION = "c1500000-0000-4000-a002-000000000002";
const SELLER = "c1500000-0000-4000-a001-000000000003";
const SELLER_SESSION = "c1500000-0000-4000-a002-000000000003";
const READER = "c1500000-0000-4000-a001-000000000004";
const READER_SESSION = "c1500000-0000-4000-a002-000000000004";
const V_PLAIN = "c1500000-0000-4000-a003-000000000001";
const V_PLAIN2 = "c1500000-0000-4000-a003-000000000002";
const V_WATCH = "c1500000-0000-4000-a003-000000000003";
const V_BULK = "c1500000-0000-4000-a003-000000000004";

const FIXED_NOW = new Date("2026-12-03T12:00:00.000Z");
const deps: receipts.ReceiptServiceDeps = {
  clock: { now: () => FIXED_NOW },
  idGenerator: uuidGenerator,
};
const auditMeta = { ip: "127.0.0.1", userAgent: "receipts-test", requestId: "req-receipts" };
const ctxOf = (userId: string, sessionId: string): market.MarketContext => ({
  tenantId: TENANT,
  userId,
  audience: "staff",
  sessionId,
  auditMeta,
});
const owner = ctxOf(OWNER, OWNER_SESSION);
const warehouse = ctxOf(WAREHOUSE, WAREHOUSE_SESSION);
const seller = ctxOf(SELLER, SELLER_SESSION);
const reader = ctxOf(READER, READER_SESSION);

function apiError(code: string) {
  return { cause: { code } };
}

describe("RF-MKT-04…07 · recepciones de compra: borrador del depósito y contabilización", () => {
  let testDb: TestDb;
  let db: PrismaClient;
  let supplierId: string;
  let seq = 0;

  const q = <T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => testDb.superuserClient.query<T>(sql, params);

  /** Una orden enviada, lista para recibir. */
  async function sentOrder(
    currency: "USD" | "PYG",
    lines: { variantId: string; qty: string; price: string; uom?: "unit" | "ml" }[],
  ) {
    seq += 1;
    const order = await market.createOrder(db, owner, {
      supplierId,
      code: `OC-C15-${seq}`,
      currency,
      ...(currency === "USD" && { fxRateToPyg: "7200" }),
      lines: lines.map((line) => ({
        variantId: line.variantId,
        qtyOrdered: line.qty,
        uom: line.uom ?? "unit",
        unitPriceMinor: line.price,
      })),
    });
    for (const toStatus of ["pending_approval", "approved", "sent"] as const) {
      await market.transitionOrder(db, owner, { id: order.id, toStatus });
    }
    return order;
  }

  async function draft(
    orderCode: string,
    lines: CreateReceiptDraftInput["lines"],
    code?: string,
    as = warehouse,
  ) {
    seq += 1;
    return receipts.createReceiptDraft(db, as, deps, {
      orderCode,
      code: code ?? `REC-C15-${seq}`,
      lines,
    });
  }

  const post = (id: string, extra: Partial<PostReceiptInput> = {}, as = owner, canRead = true) =>
    receipts.postReceipt(db, as, deps, { id, fxRateToPyg: "7300", ...extra }, canRead, null);

  beforeAll(async () => {
    testDb = await startTestDb();
    for (const [id, slug] of [
      [TENANT, "c15-a"],
      [OTHER_TENANT, "c15-b"],
    ]) {
      await q(
        "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
        [id, slug],
      );
    }
    await q("SELECT app.seed_roles($1)", [TENANT]);
    const roles = await q<{ id: string; code: string }>(
      "SELECT id, code FROM app.roles WHERE tenant_id = $1",
      [TENANT],
    );
    const roleId = (code: string) => roles.rows.find((role) => role.code === code)!.id;
    const readerRole = await q<{ id: string }>(
      "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, 'solo-lee-c15', 'Solo lee') RETURNING id",
      [TENANT],
    );
    await q(
      "INSERT INTO app.role_permissions (tenant_id, role_id, permission_code) VALUES ($1, $2, 'market.purchase_order:read')",
      [TENANT, readerRole.rows[0]!.id],
    );
    for (const [user, session, role, name] of [
      [OWNER, OWNER_SESSION, roleId("owner"), "owner"],
      [WAREHOUSE, WAREHOUSE_SESSION, roleId("deposito"), "deposito"],
      [SELLER, SELLER_SESSION, roleId("vendedor"), "vendedor"],
      [READER, READER_SESSION, readerRole.rows[0]!.id, "lector"],
    ] as const) {
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
        [user, TENANT, `c15-${name}`, `c15-${name}@test.local`],
      );
      await q(
        "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)",
        [TENANT, user, role],
      );
      await q(
        "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
        [session, TENANT, user],
      );
    }
    const product = await q<{ id: string }>(
      "INSERT INTO app.products (tenant_id, kind, slug, name) VALUES ($1, 'accessory', 'c15-p', 'C15') RETURNING id",
      [TENANT],
    );
    for (const [id, sku, type, uom, serialized] of [
      [V_PLAIN, "c15-a", "unit", "unit", false],
      [V_PLAIN2, "c15-b", "unit", "unit", false],
      [V_WATCH, "c15-w", "unit", "unit", true],
      [V_BULK, "c15-m", "bulk", "ml", false],
    ] as const) {
      await q(
        "INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg, is_serialized) VALUES ($1, $2, $3, $4, $5, $6, 1000, $7)",
        [id, TENANT, product.rows[0]!.id, sku, type, uom, serialized],
      );
    }
    // Varias conexiones: las pruebas de concurrencia ponen DOS transacciones de joda_api a la vez;
    // con la sola conexión por defecto se ejecutarían en serie y no probarían nada.
    db = new PrismaClient({
      datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "8" }),
    });
    supplierId = (
      await market.createSupplier(db, owner, {
        code: "C15-S1",
        name: "Proveedor C15",
        defaultCurrency: "USD",
        paymentTermsDays: 0,
      })
    ).id;
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    await testDb?.stop();
  });

  it("RN-REC-01 · el depósito ve la orden sin precios, carga el borrador y no la lee ni la contabiliza", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "3", price: "19000" }]);

    const view = await receipts.getReceivableOrder(db, warehouse, order.code);
    expect(view).toMatchObject({ orderId: order.id, status: "sent" });
    expect(view.lines[0]).toMatchObject({ qtyOrdered: "3", qtyReceived: "0", qtyPending: "3" });
    expect(JSON.stringify(view)).not.toMatch(/price|19000|currency|fx/i);

    const created = await draft(order.code, [
      { purchaseOrderLineId: view.lines[0]!.id, qtyReceived: "2" },
    ]);
    expect(created).toMatchObject({ status: "draft", purchaseOrderId: order.id });
    expect(JSON.stringify(created)).not.toMatch(/price|cost|fx|freight|currency/i);

    // La orden y el costo siguen cerrados para quien no tiene `:read`.
    await expect(market.getOrder(db, warehouse, order.id)).rejects.toMatchObject(
      apiError("NOT_FOUND"),
    );
    await expect(receipts.getGoodsReceipt(db, warehouse, created.id)).rejects.toMatchObject(
      apiError("NOT_FOUND"),
    );
    await expect(post(created.id, {}, warehouse, false)).rejects.toMatchObject(
      apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"),
    );
    expect((await receipts.listReceiptDrafts(db, warehouse, {})).items.map((r) => r.id)).toContain(
      created.id,
    );
  });

  it("RN-REC-01 · el vendedor no ve ni la orden a recibir ni las recepciones", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "1", price: "100" }]);
    const view = await receipts.getReceivableOrder(db, warehouse, order.code);
    const created = await draft(order.code, [
      { purchaseOrderLineId: view.lines[0]!.id, qtyReceived: "1" },
    ]);

    await expect(receipts.getReceivableOrder(db, seller, order.code)).rejects.toThrow();
    await expect(receipts.getGoodsReceipt(db, seller, created.id)).rejects.toMatchObject(
      apiError("NOT_FOUND"),
    );
    expect((await receipts.listReceiptDrafts(db, seller, {})).items).toEqual([]);
    expect((await receipts.listGoodsReceipts(db, reader, {})).items.length).toBeGreaterThan(0);
  });

  it("RN-REC-02 · contabilizar parcial y luego completar: lotes con costo puesto, ledger, orden y evento contable", async () => {
    const order = await sentOrder("USD", [
      { variantId: V_PLAIN, qty: "3", price: "19000" },
      { variantId: V_PLAIN2, qty: "1", price: "10000" },
    ]);
    const [lineA, lineB] = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines;

    // Primera tanda: 2 de la línea A, con USD 15,00 de flete a 7.300.
    const first = await draft(order.code, [
      { purchaseOrderLineId: lineA!.id, qtyReceived: "2", batchCode: "B1" },
    ]);
    const posted = await post(first.id, { freightMinor: "1500" });

    expect(posted).toMatchObject({ status: "posted", currency: "USD", fxRateToPyg: "7300" });
    expect(posted.lines[0]).toMatchObject({
      unitPriceMinor: "19000",
      allocatedFreightPyg: "109500",
    });
    const lot = await q<Record<string, string>>(
      `SELECT l.*, b.on_hand FROM app.inventory_lots l JOIN app.inventory_balances b ON b.lot_id = l.id
        WHERE l.goods_receipt_line_id = $1`,
      [posted.lines[0]!.id],
    );
    expect(lot.rows[0]).toMatchObject({
      variant_id: V_PLAIN,
      uom: "unit",
      qty_initial: "2.000",
      unit_cost_minor: "19000",
      currency: "USD",
      fx_rate_to_pyg: "7300.00000000",
      landed_cost_pyg: "2883500",
      unit_landed_cost_pyg: "1441750",
      batch_code: "B1",
      status: "available",
      on_hand: "2.000",
    });
    expect(lot.rows[0]!.id).toBe(posted.lines[0]!.lotId);
    const movement = await q(
      "SELECT qty, movement_type, total_cost_pyg, reference_type, reference_id, created_by FROM app.inventory_movements WHERE lot_id = $1",
      [posted.lines[0]!.lotId],
    );
    expect(movement.rows).toEqual([
      {
        qty: "2.000",
        movement_type: "purchase_receipt",
        total_cost_pyg: "2883500",
        reference_type: "goods_receipt",
        reference_id: posted.id,
        created_by: OWNER,
      },
    ]);
    const afterFirst = await market.getOrder(db, owner, order.id);
    expect(afterFirst.status).toBe("partially_received");
    expect(afterFirst.lines.map((line) => line.qtyReceived)).toEqual(["2", "0"]);

    // Segunda tanda: lo que falta, con otro tipo de cambio y tres gastos prorrateados por valor.
    const second = await draft(order.code, [
      { purchaseOrderLineId: lineA!.id, qtyReceived: "1" },
      { purchaseOrderLineId: lineB!.id, qtyReceived: "1" },
    ]);
    const secondPosted = await post(second.id, {
      fxRateToPyg: "7400",
      freightMinor: "500",
      customsMinor: "200",
      otherCostsMinor: "100",
    });
    const landed = await q<{ variant_id: string; landed_cost_pyg: string }>(
      "SELECT variant_id, landed_cost_pyg FROM app.inventory_lots WHERE id = ANY($1::uuid[]) ORDER BY variant_id",
      [secondPosted.lines.map((line) => line.lotId)],
    );
    expect(landed.rows.map((row) => row.landed_cost_pyg)).toEqual(["1444776", "760424"]);
    expect(secondPosted.lines.map((line) => line.allocatedFreightPyg).sort()).toEqual([
      "20424",
      "38776",
    ]);
    expect((await market.getOrder(db, owner, order.id)).status).toBe("received");
    const transitions = await q<{ to_status: string }>(
      "SELECT to_status FROM app.purchase_order_transitions WHERE purchase_order_id = $1 ORDER BY id",
      [order.id],
    );
    expect(transitions.rows.map((row) => row.to_status).slice(-2)).toEqual([
      "partially_received",
      "received",
    ]);

    // El evento contable cuadra: costo puesto = proveedor + gastos.
    const event = await q<{ payload: Record<string, string>; reason: string }>(
      "SELECT payload, reason FROM app.unposted_events WHERE source_id = $1",
      [secondPosted.id],
    );
    expect(["rule_missing", "rule_disabled"]).toContain(event.rows[0]!.reason);
    expect(event.rows[0]!.payload).toMatchObject({
      landed_cost_pyg: "2205200",
      supplier_payable_pyg: "2146000",
      freight_paid_pyg: "59200",
    });
    // El ledger no se desvía de los saldos.
    expect((await q("SELECT 1 FROM app.v_balance_drift")).rowCount).toBe(0);
    const audits = await q<{ action: string }>(
      "SELECT action FROM app.audit_log WHERE entity_id = $1 ORDER BY id",
      [secondPosted.id],
    );
    expect(audits.rows.map((row) => row.action)).toEqual([
      "market.receipt.create",
      "market.receipt.post",
    ]);
  });

  it("RF-MKT-04 · recibir más de lo pedido se rechaza, al cargar el borrador y al contabilizar", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "3", price: "100" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;

    await expect(
      draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "4" }]),
    ).rejects.toMatchObject(apiError("CONFLICT_RECEIPT_OVER_ORDERED"));
    // Dos borradores que juntos se pasan: el segundo falla al contabilizar, con la orden tomada.
    const first = await draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "2" }]);
    const second = await draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "2" }]);
    await post(first.id);
    await expect(post(second.id)).rejects.toMatchObject(apiError("CONFLICT_RECEIPT_OVER_ORDERED"));
    expect(
      (
        await q(
          "SELECT 1 FROM app.inventory_lots WHERE goods_receipt_line_id IN (SELECT id FROM app.goods_receipt_lines WHERE goods_receipt_id = $1)",
          [second.id],
        )
      ).rowCount,
    ).toBe(0);
    await expect(
      draft(order.code, [{ purchaseOrderLineId: randomUUID(), qtyReceived: "1" }]),
    ).rejects.toMatchObject(apiError("VALIDATION_RECEIPT_LINE_NOT_IN_ORDER"));
  });

  it("RF-MKT-04 · una orden que no está enviada no se le muestra al depósito, y si se cancela antes de contabilizar no se recibe", async () => {
    seq += 1;
    const approved = await market.createOrder(db, owner, {
      supplierId,
      code: `OC-C15-NS-${seq}`,
      currency: "USD",
      lines: [{ variantId: V_PLAIN, qtyOrdered: "1", uom: "unit", unitPriceMinor: "1" }],
    });
    const lineId = approved.lines[0]!.id;

    await expect(
      draft(approved.code, [{ purchaseOrderLineId: lineId, qtyReceived: "1" }]),
    ).rejects.toMatchObject(apiError("NOT_FOUND"));
    await expect(receipts.getReceivableOrder(db, warehouse, approved.code)).rejects.toMatchObject(
      apiError("NOT_FOUND"),
    );
    await expect(receipts.getReceivableOrder(db, warehouse, "NO-EXISTE")).rejects.toMatchObject(
      apiError("NOT_FOUND"),
    );

    // Con un borrador ya cargado, la orden se cancela: contabilizar es 409.
    const sent = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "1", price: "100" }]);
    const sentLine = (await receipts.getReceivableOrder(db, warehouse, sent.code)).lines[0]!.id;
    const created = await draft(sent.code, [{ purchaseOrderLineId: sentLine, qtyReceived: "1" }]);
    await market.transitionOrder(db, owner, { id: sent.id, toStatus: "cancelled" });
    await expect(post(created.id)).rejects.toMatchObject(apiError("CONFLICT_ORDER_NOT_RECEIVABLE"));
  });

  it("RN-SER-02/03 · una variante serializada se contabiliza con un serial por unidad y crea sus unidades", async () => {
    const order = await sentOrder("USD", [{ variantId: V_WATCH, qty: "3", price: "80000" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;

    const partial = await draft(order.code, [
      { purchaseOrderLineId: lineId, qtyReceived: "3", serialNumbers: ["SN-C15-1", "SN-C15-2"] },
    ]);
    await expect(post(partial.id)).rejects.toMatchObject(apiError("CONFLICT_RECEIPT_SERIALS"));
    await receipts.cancelReceiptDraft(db, warehouse, { id: partial.id });

    const full = await draft(order.code, [
      {
        purchaseOrderLineId: lineId,
        qtyReceived: "3",
        serialNumbers: ["SN-C15-1", "SN-C15-2", "SN-C15-3"],
      },
    ]);
    const posted = await post(full.id);
    const units = await q<{
      serial_number: string;
      lot_id: string;
      variant_id: string;
      status: string;
    }>(
      "SELECT serial_number, lot_id, variant_id, status FROM app.serialized_units WHERE lot_id = $1 ORDER BY serial_number",
      [posted.lines[0]!.lotId],
    );
    expect(units.rows).toEqual(
      ["SN-C15-1", "SN-C15-2", "SN-C15-3"].map((serial_number) => ({
        serial_number,
        lot_id: posted.lines[0]!.lotId,
        variant_id: V_WATCH,
        status: "available",
      })),
    );

    // El mismo número en otra recepción choca (RN-SER-01).
    const order2 = await sentOrder("USD", [{ variantId: V_WATCH, qty: "1", price: "80000" }]);
    const lineId2 = (await receipts.getReceivableOrder(db, warehouse, order2.code)).lines[0]!.id;
    const dup = await draft(order2.code, [
      { purchaseOrderLineId: lineId2, qtyReceived: "1", serialNumbers: ["SN-C15-2"] },
    ]);
    await expect(post(dup.id)).rejects.toMatchObject(apiError("CONFLICT_SERIAL_DUPLICATE"));
  });

  it("RN-SER-02 · una variante que no es serializada y llega con seriales se rechaza con un error en español", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "1", price: "100" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;

    await expect(
      draft(order.code, [
        { purchaseOrderLineId: lineId, qtyReceived: "1", serialNumbers: ["X-1"] },
      ]),
    ).rejects.toMatchObject({
      message: expect.stringContaining("no es serializada"),
      ...apiError("CONFLICT_VARIANT_NOT_SERIALIZED"),
    });
  });

  it("RN-REC-02 · orden en guaraníes: el tipo de cambio es 1 y el costo puesto suma los gastos", async () => {
    const order = await sentOrder("PYG", [{ variantId: V_PLAIN, qty: "2", price: "50000" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;
    const created = await draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "2" }]);

    await expect(post(created.id, { freightMinor: "10000" })).rejects.toMatchObject(
      apiError("VALIDATION_FX_FOR_PYG"),
    );
    const posted = await post(created.id, { fxRateToPyg: "1", freightMinor: "10000" });

    expect(posted.lines[0]).toMatchObject({ allocatedFreightPyg: "10000" });
    const lot = await q(
      "SELECT landed_cost_pyg, unit_landed_cost_pyg, currency FROM app.inventory_lots WHERE id = $1",
      [posted.lines[0]!.lotId],
    );
    expect(lot.rows[0]).toEqual({
      landed_cost_pyg: "110000",
      unit_landed_cost_pyg: "55000",
      currency: "PYG",
    });
  });

  it("RN-LOT-01 · un lote en ml nace en ml; prorratear por cantidad una recepción mixta se rechaza", async () => {
    const order = await sentOrder("USD", [
      { variantId: V_PLAIN, qty: "1", price: "1000" },
      { variantId: V_BULK, qty: "125.5", price: "100", uom: "ml" },
    ]);
    const lines = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines;
    const created = await draft(
      order.code,
      lines.map((line) => ({
        purchaseOrderLineId: line.id,
        qtyReceived: line.qtyOrdered,
      })),
    );

    await expect(
      post(created.id, { freightMethod: "by_unit", freightMinor: "100" }),
    ).rejects.toMatchObject(apiError("CONFLICT_RECEIPT_ALLOCATION"));
    const posted = await post(created.id);
    const bulk = posted.lines.find((line) => line.variantId === V_BULK)!;
    const lot = await q(
      "SELECT uom, qty_initial, landed_cost_pyg, unit_landed_cost_pyg FROM app.inventory_lots WHERE id = $1",
      [bulk.lotId],
    );
    expect(lot.rows[0]).toEqual({
      uom: "ml",
      qty_initial: "125.500",
      landed_cost_pyg: "916150",
      unit_landed_cost_pyg: "7300",
    });
  });

  it("RN-COS-02 · el método manual reparte lo que fijó el operador y exige que sume", async () => {
    const order = await sentOrder("USD", [
      { variantId: V_PLAIN, qty: "1", price: "10000" },
      { variantId: V_PLAIN2, qty: "1", price: "10000" },
    ]);
    const lines = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines;
    const created = await draft(
      order.code,
      lines.map((line) => ({ purchaseOrderLineId: line.id, qtyReceived: "1" })),
    );
    const [a, b] = created.lines;
    const manualExpenses = (x: string, y: string) => [
      { lineId: a!.id, amountMinor: x },
      { lineId: b!.id, amountMinor: y },
    ];

    await expect(
      post(created.id, {
        freightMethod: "manual",
        freightMinor: "300",
        manualExpenses: manualExpenses("100", "100"),
      }),
    ).rejects.toMatchObject(apiError("CONFLICT_RECEIPT_ALLOCATION"));
    await expect(
      post(created.id, { freightMinor: "300", manualExpenses: manualExpenses("100", "200") }),
    ).rejects.toMatchObject(apiError("VALIDATION_RECEIPT_MANUAL_EXPENSES"));
    const posted = await post(created.id, {
      freightMethod: "manual",
      freightMinor: "300",
      manualExpenses: manualExpenses("100", "200"),
    });

    const byLine = new Map(posted.lines.map((line) => [line.id, line.allocatedFreightPyg]));
    expect(byLine.get(a!.id)).toBe("7300");
    expect(byLine.get(b!.id)).toBe("14600");
  });

  it("Idempotency-Key · reintentar la contabilización devuelve la respuesta guardada sin duplicar lotes", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "2", price: "500" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;
    const created = await draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "2" }]);
    const input: PostReceiptInput = { id: created.id, fxRateToPyg: "7300" };
    const key = { scope: "api", key: randomUUID(), requestHash: hashIdempotencyRequestBody(input) };

    const first = await receipts.postReceipt(db, owner, deps, input, true, key);
    const retry = await receipts.postReceipt(db, owner, deps, input, true, key);
    const reuse = receipts.postReceipt(db, owner, deps, { ...input, fxRateToPyg: "7400" }, true, {
      ...key,
      requestHash: hashIdempotencyRequestBody({ ...input, fxRateToPyg: "7400" }),
    });

    expect(retry).toEqual(first);
    await expect(reuse).rejects.toMatchObject(apiError("CONFLICT_IDEMPOTENCY_KEY_REUSE"));
    expect(
      (await q("SELECT 1 FROM app.inventory_movements WHERE reference_id = $1", [created.id]))
        .rowCount,
    ).toBe(1);
  });

  it("RN-RES-07 · dos contabilizaciones simultáneas de la misma recepción: gana una y la otra ve el estado final", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "2", price: "500" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;
    const created = await draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "2" }]);

    const results = await Promise.allSettled([post(created.id), post(created.id)]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject(apiError("CONFLICT_RECEIPT_NOT_DRAFT"));
    expect(
      (await q("SELECT 1 FROM app.inventory_movements WHERE reference_id = $1", [created.id]))
        .rowCount,
    ).toBe(1);
  });

  /** Cuántas conexiones de joda_api esperan un bloqueo ahora mismo. */
  async function waitForBlockedBackends(count: number): Promise<void> {
    for (let attempt = 0; attempt < 150; attempt++) {
      await q("SELECT pg_stat_clear_snapshot()");
      const blocked = await q<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = 'joda_api' AND wait_event_type = 'Lock'",
      );
      if (blocked.rows[0]!.n >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new Error(`nunca hubo ${count} conexión(es) esperando un bloqueo`);
  }

  it("RN-RES-07 · dos recepciones de líneas distintas contabilizadas a la vez dejan la orden en received", async () => {
    // Sin el bloqueo de la orden, cada una calcula el estado sin ver lo que la otra recibe y la
    // última en confirmar deja la orden en partially_received con todo recibido.
    for (let round = 0; round < 3; round++) {
      const order = await sentOrder("USD", [
        { variantId: V_PLAIN, qty: "1", price: "100" },
        { variantId: V_PLAIN2, qty: "1", price: "100" },
      ]);
      const lines = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines;
      const first = await draft(order.code, [
        { purchaseOrderLineId: lines[0]!.id, qtyReceived: "1" },
      ]);
      const second = await draft(order.code, [
        { purchaseOrderLineId: lines[1]!.id, qtyReceived: "1" },
      ]);

      const results = await Promise.allSettled([post(first.id), post(second.id)]);

      expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
      expect((await market.getOrder(db, owner, order.id)).status).toBe("received");
    }
  });

  it("RN-RES-07 · cargar un borrador y contabilizar otra recepción de la misma orden, con una variante en común, no se interbloquean", async () => {
    // El borrador toma las variantes (KEY SHARE) y después la orden (la FK de la recepción); la
    // contabilización toma la orden y después las variantes (FOR UPDATE). Con la orden en
    // FOR UPDATE se cruzan y una cae por 40P01; con FOR NO KEY UPDATE no chocan.
    for (let round = 0; round < 4; round++) {
      const pairs = await Promise.all(
        [0, 1, 2].map(async () => {
          const order = await sentOrder("USD", [
            { variantId: V_PLAIN, qty: "5", price: "100" },
            { variantId: V_PLAIN2, qty: "5", price: "100" },
          ]);
          const lines = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines;
          const toPost = await draft(order.code, [
            { purchaseOrderLineId: lines[0]!.id, qtyReceived: "1" },
          ]);
          return { order, lines, toPost };
        }),
      );

      const results = await Promise.allSettled(
        pairs.flatMap(({ order, lines, toPost }) => [
          post(toPost.id),
          draft(order.code, [
            { purchaseOrderLineId: lines[1]!.id, qtyReceived: "1" },
            { purchaseOrderLineId: lines[0]!.id, qtyReceived: "1" },
          ]),
        ]),
      );

      expect(results.map((r) => r.status)).toEqual(results.map(() => "fulfilled"));
    }
  });

  it("RN-REC-03 · contabilizar rechaza una línea cuya variante no es la de la línea de la orden", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "1", price: "100" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;
    const created = await draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "1" }]);
    // Una línea cargada por fuera de la API, con otra variante (el superusuario elude todo).
    await q("UPDATE app.goods_receipt_lines SET variant_id = $1 WHERE goods_receipt_id = $2", [
      V_PLAIN2,
      created.id,
    ]);

    await expect(post(created.id)).rejects.toMatchObject(apiError("CONFLICT_RECEIPT_LINE_VARIANT"));
  });

  it("RN-RES-07 · el borrador con varias variantes toma las variantes en orden ascendente: no se interbloquea con quien las bloquea", async () => {
    // V_PLAIN < V_PLAIN2. Una transacción externa retiene la MENOR con FOR UPDATE; el borrador se
    // carga con las líneas en orden descendente. Sin tomar las variantes antes y en orden, el
    // borrador inserta la línea de la mayor (KEY SHARE), se queda esperando la menor, y el
    // FOR UPDATE de la mayor de la externa cierra el ciclo (40P01).
    const order = await sentOrder("USD", [
      { variantId: V_PLAIN, qty: "1", price: "100" },
      { variantId: V_PLAIN2, qty: "1", price: "100" },
    ]);
    const lines = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines;
    const byVariant = new Map(lines.map((line) => [line.variantId, line.id]));

    await q("BEGIN");
    let open = true;
    try {
      await q("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [V_PLAIN]);
      const pending = Promise.allSettled([
        draft(order.code, [
          { purchaseOrderLineId: byVariant.get(V_PLAIN2)!, qtyReceived: "1" },
          { purchaseOrderLineId: byVariant.get(V_PLAIN)!, qtyReceived: "1" },
        ]),
      ]);
      await waitForBlockedBackends(1);
      await expect(
        q("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [V_PLAIN2]),
      ).resolves.toBeDefined();
      await q("COMMIT");
      open = false;
      const [result] = await pending;
      expect(result).toMatchObject({ status: "fulfilled" });
    } finally {
      if (open) await q("ROLLBACK");
    }
  });

  it("api-conventions §9.3 · el router pasa canRead al servicio: con :receive y sin :read contabilizar es 403, con ambos pasa", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "1", price: "100" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;
    const created = await draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "1" }]);
    const appFor = (granted: string[]) => {
      const app = Fastify();
      app.register(fastifyTRPCPlugin, {
        prefix: "/trpc",
        trpcOptions: {
          router: router({ market: createMarketRouter(db, deps) }),
          createContext: ({ req, res }: CreateFastifyContextOptions) => ({
            requestId: req.id,
            userId: OWNER,
            tenantId: TENANT,
            audience: "staff" as const,
            sessionId: OWNER_SESSION,
            mfaStatus: "satisfied" as const,
            grantedPermissions: new Set(granted),
            req,
            res,
          }),
        },
      });
      return app;
    };
    const payload = { id: created.id, fxRateToPyg: "7300" };

    const receiveOnly = appFor(["market.purchase_order:receive"]);
    const both = appFor(["market.purchase_order:receive", "market.purchase_order:read"]);
    try {
      const denied = await receiveOnly.inject({
        method: "POST",
        url: "/trpc/market.receipt.post",
        payload,
      });
      expect(denied.statusCode).toBe(403);
      expect(denied.json().error.data.code).toBeDefined();
      expect(denied.body).toContain("FORBIDDEN_INSUFFICIENT_PERMISSION");
      expect(
        (await q("SELECT status FROM app.goods_receipts WHERE id = $1", [created.id])).rows[0],
      ).toEqual({ status: "draft" });

      const allowed = await both.inject({
        method: "POST",
        url: "/trpc/market.receipt.post",
        payload,
      });
      expect(allowed.statusCode).toBe(200);
      expect(
        (await q("SELECT status FROM app.goods_receipts WHERE id = $1", [created.id])).rows[0],
      ).toEqual({ status: "posted" });
    } finally {
      await receiveOnly.close();
      await both.close();
    }
  });

  it("RN-REC-01 · una recepción cancelada no se contabiliza ni se cancela de nuevo", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "1", price: "100" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;
    const created = await draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "1" }]);

    const cancelled = await receipts.cancelReceiptDraft(db, warehouse, {
      id: created.id,
      reason: "error de carga",
    });

    expect(cancelled.status).toBe("cancelled");
    await expect(post(created.id)).rejects.toMatchObject(apiError("CONFLICT_RECEIPT_NOT_DRAFT"));
    await expect(
      receipts.cancelReceiptDraft(db, warehouse, { id: created.id }),
    ).rejects.toMatchObject(apiError("CONFLICT_RECEIPT_NOT_DRAFT"));
    await expect(
      draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "1" }], created.code),
    ).rejects.toMatchObject(apiError("CONFLICT_RECEIPT_CODE_EXISTS"));
  });

  it("aislamiento · otro tenant no ve la orden a recibir ni la recepción", async () => {
    const order = await sentOrder("USD", [{ variantId: V_PLAIN, qty: "1", price: "100" }]);
    const lineId = (await receipts.getReceivableOrder(db, warehouse, order.code)).lines[0]!.id;
    const created = await draft(order.code, [{ purchaseOrderLineId: lineId, qtyReceived: "1" }]);
    await q("SELECT app.seed_roles($1)", [OTHER_TENANT]);
    const otherUser = "c1500000-0000-4000-a001-000000000009";
    const otherSession = "c1500000-0000-4000-a002-000000000009";
    await q(
      "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, 'c15-x', 'c15-x@test.local', 'X')",
      [otherUser, OTHER_TENANT],
    );
    await q(
      "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = 'owner'",
      [OTHER_TENANT, otherUser],
    );
    await q(
      "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
      [otherSession, OTHER_TENANT, otherUser],
    );
    const outsider: market.MarketContext = {
      tenantId: OTHER_TENANT,
      userId: otherUser,
      audience: "staff",
      sessionId: otherSession,
      auditMeta,
    };

    await expect(receipts.getReceivableOrder(db, outsider, order.code)).rejects.toMatchObject(
      apiError("NOT_FOUND"),
    );
    await expect(receipts.getGoodsReceipt(db, outsider, created.id)).rejects.toMatchObject(
      apiError("NOT_FOUND"),
    );
    await expect(post(created.id, {}, outsider)).rejects.toMatchObject(apiError("NOT_FOUND"));
  });
});
