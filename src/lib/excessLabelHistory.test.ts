import { describe, expect, it } from "vitest";
import {
  computeBalancesAfter,
  countLinkedOrders,
  describeTransaction,
} from "./excessLabelHistory";

describe("computeBalancesAfter", () => {
  it("calculates every balance chronologically and returns newest first", () => {
    const transactions = [
      { id: 5, created_at: "2026-01-05T00:00:00Z", change_qty: -20, source: "reconcile_reverse" },
      { id: 4, created_at: "2026-01-04T00:00:00Z", change_qty: 20, source: "manual" },
      { id: 3, created_at: "2026-01-03T00:00:00Z", change_qty: 3, source: "reconcile_in" },
      { id: 2, created_at: "2026-01-02T00:00:00Z", change_qty: -5, source: "reconcile_out" },
      { id: 1, created_at: "2026-01-01T00:00:00Z", change_qty: 5, source: "reconcile_in" },
    ];

    expect(computeBalancesAfter(transactions)).toEqual([
      { ...transactions[0], remainingAfter: 3 },
      { ...transactions[1], remainingAfter: 23 },
      { ...transactions[2], remainingAfter: 3 },
      { ...transactions[3], remainingAfter: 0 },
      { ...transactions[4], remainingAfter: 5 },
    ]);
  });

  it("uses id to order transactions with the same timestamp", () => {
    const transactions = [
      { id: 3, created_at: "2026-01-01T00:00:00Z", change_qty: 4 },
      { id: 2, created_at: "2026-01-01T00:00:00Z", change_qty: -2 },
      { id: 1, created_at: "2026-01-01T00:00:00Z", change_qty: 5 },
    ];

    expect(computeBalancesAfter(transactions)).toEqual([
      { ...transactions[0], remainingAfter: 7 },
      { ...transactions[1], remainingAfter: 3 },
      { ...transactions[2], remainingAfter: 5 },
    ]);
  });

  it("returns an empty list for empty history", () => {
    expect(computeBalancesAfter([])).toEqual([]);
  });

  it("does not mutate newest-first input", () => {
    const transactions = [
      { id: 2, created_at: "2026-01-02T00:00:00Z", change_qty: -3 },
      { id: 1, created_at: "2026-01-01T00:00:00Z", change_qty: 5 },
    ];
    const original = [...transactions];

    computeBalancesAfter(transactions);

    expect(transactions).toEqual(original);
  });
});

describe("describeTransaction", () => {
  const order = {
    id: 7,
    product_name: "Product",
    lot_number: "LOT-7",
    quantity: 12,
    order_datetime: "2026-01-01T10:00:00Z",
    created_by: "Maker",
    created_by_department: "QA",
    production_date: "2026-01-01",
    expiry_date: "2027-01-01",
  };
  const orders = new Map([[7, order]]);

  it.each([
    ["manual", null, "ปรับยอด: reason"],
    ["delete", null, "ลบล็อต เหตุผล: reason"],
    ["reconcile_in", 7, "ได้จากการตัดสต็อคงาน"],
    ["reconcile_out", 7, "ใช้กับงาน"],
    ["reconcile_reverse", 7, "ยกเลิก/แก้ไขรายการของงาน"],
  ])("describes %s", (source, orderId, title) => {
    expect(describeTransaction({ source, order_id: orderId, reason: "reason" }, orders).title).toBe(title);
  });

  it.each(["reconcile_in", "reconcile_out", "reconcile_reverse"])(
    "returns order details for %s",
    (source) => {
      expect(
        describeTransaction({ source, order_id: 7 }, orders).orderDetail,
      ).toEqual({ kind: "found", order });
    },
  );

  it("explains a missing linked order", () => {
    expect(
      describeTransaction({ source: "reconcile_out", order_id: 99 }, orders)
        .orderDetail,
    ).toEqual({
      kind: "missing",
      message: "ไม่พบข้อมูลออเดอร์ (#99)",
    });
  });
});

describe("countLinkedOrders", () => {
  it("returns zero for an empty ledger", () => {
    expect(countLinkedOrders([])).toBe(0);
  });

  it("does not count fully reversed ledger rows", () => {
    expect(
      countLinkedOrders([
        {
          source: "reconcile_in",
          reversed_at: "2026-01-02T00:00:00Z",
          order_id: 7,
        },
        {
          source: "reconcile_out",
          reversed_at: "2026-01-03T00:00:00Z",
          order_id: 8,
        },
      ]),
    ).toBe(0);
  });

  it("counts each active linked order once", () => {
    expect(
      countLinkedOrders([
        { source: "reconcile_in", reversed_at: null, order_id: 7 },
        { source: "reconcile_out", reversed_at: null, order_id: 7 },
        { source: "reconcile_in", reversed_at: null, order_id: 8 },
      ]),
    ).toBe(2);
  });

  it("ignores manual, delete, null-order and reversed rows", () => {
    expect(
      countLinkedOrders([
        { source: "manual", reversed_at: null, order_id: 7 },
        { source: "delete", reversed_at: null, order_id: 8 },
        { source: "reconcile_in", reversed_at: null, order_id: null },
        {
          source: "reconcile_out",
          reversed_at: "2026-01-02T00:00:00Z",
          order_id: 9,
        },
      ]),
    ).toBe(0);
  });
});
