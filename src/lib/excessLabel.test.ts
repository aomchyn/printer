import { describe, expect, it } from "vitest";
import {
  calculateExcessLabelUsage,
  calculateGoodA3ExtraPrefill,
  decidePostAdjustAction,
  getExcessBoxPlan,
  planExcessAvailability,
  planGoodPaperTransaction,
  mapExcessLabelError,
} from "./excessLabel";

describe("decidePostAdjustAction", () => {
  it.each([
    [
      { latestRow: { quantity: 5, deleted_at: null }, hadRow: true },
      "reopen_detail",
    ],
    [
      { latestRow: { quantity: 5, deleted_at: null }, hadRow: false },
      "reopen_detail",
    ],
    [
      { latestRow: { quantity: 0, deleted_at: null }, hadRow: true },
      "hide_zero_notice",
    ],
    [{ latestRow: null, hadRow: false }, "hide_zero_notice"],
    [
      { latestRow: { quantity: 5, deleted_at: "2026-12-03T00:00:00Z" }, hadRow: true },
      "hide_zero_notice",
    ],
  ] as const)(
    "returns %s for the latest row state",
    (input, expected) => {
      expect(decidePostAdjustAction(input)).toBe(expected);
    },
  );
});

describe("planGoodPaperTransaction", () => {
  it.each([
    [2, false, "insert"],
    [2, true, "update"],
    [0, true, "delete"],
    [0, false, "none"],
    [-1, false, "none"],
    [Number.NaN, false, "none"],
    [-1, true, "delete"],
    [Number.NaN, true, "delete"],
  ] as const)(
    "plans %s good sheets with existing=%s as %s",
    (goodA3, hasExisting, expected) => {
      expect(planGoodPaperTransaction(goodA3, hasExisting)).toBe(expected);
    },
  );
});

function legacyCalculate(input: {
  target: number;
  wasteQty: number;
  wasteA3: number;
  qtyPerA3: number;
  goodA3Extra: number;
}) {
  const target = input.target || 0;
  const wasteQty = input.wasteQty || 0;
  const baseSheetsForTarget =
    target > 0 ? Math.ceil(target / input.qtyPerA3) : 0;
  const naturalTotal = baseSheetsForTarget * input.qtyPerA3;
  const naturalExcess = target > 0 ? naturalTotal - target : 0;
  const extraSheetsForWaste =
    wasteQty > naturalExcess
      ? Math.ceil((wasteQty - naturalExcess) / input.qtyPerA3)
      : 0;
  const autoGoodA3 = baseSheetsForTarget + extraSheetsForWaste;
  const goodA3 = autoGoodA3 + input.goodA3Extra;
  const sheetsNeeded = goodA3 + input.wasteA3;
  const totalPrinted = goodA3 * input.qtyPerA3;
  const excessQty = Math.max(
    0,
    totalPrinted - target - wasteQty,
  );
  return { goodA3, autoGoodA3, sheetsNeeded, totalPrinted, excessQty };
}

describe("calculateExcessLabelUsage", () => {
  it("matches the legacy formula when excessUsed is zero", () => {
    const cases = [
      { target: 10, wasteQty: 0, wasteA3: 0, qtyPerA3: 10, goodA3Extra: 0 },
      { target: 10, wasteQty: 3, wasteA3: 1, qtyPerA3: 4, goodA3Extra: 0 },
      { target: 37, wasteQty: 5, wasteA3: 2, qtyPerA3: 12, goodA3Extra: 2 },
      { target: 101, wasteQty: 0, wasteA3: 3, qtyPerA3: 24, goodA3Extra: 1 },
    ];
    for (const input of cases) {
      const result = calculateExcessLabelUsage({
        ...input,
        excessAvailable: 0,
      });
      expect({
        goodA3: result.goodA3,
        autoGoodA3: result.autoGoodA3,
        sheetsNeeded: result.sheetsNeeded,
        totalPrinted: result.totalPrinted,
        excessQty: result.excessQty,
      }).toEqual(legacyCalculate(input));
    }
  });

  it("uses 8 labels for a target of 10 and produces new excess from the remaining 2", () => {
    const result = calculateExcessLabelUsage({
      target: 10,
      wasteQty: 0,
      wasteA3: 0,
      qtyPerA3: 10,
      goodA3Extra: 0,
      excessAvailable: 8,
    });
    expect(result.excessUsed).toBe(8);
    expect(result.remainingTarget).toBe(2);
    expect(result.goodA3).toBe(1);
    expect(result.sheetsNeeded).toBe(1);
    expect(result.totalPrinted).toBe(10);
    expect(result.excessQty).toBe(8);
  });

  it("uses only the target amount when inventory is larger than target", () => {
    const result = calculateExcessLabelUsage({
      target: 10,
      wasteQty: 0,
      wasteA3: 0,
      qtyPerA3: 10,
      goodA3Extra: 0,
      excessAvailable: 50,
    });
    expect(result.excessUsed).toBe(10);
    expect(result.remainingTarget).toBe(0);
  });

  it("uses zero when inventory is zero", () => {
    const result = calculateExcessLabelUsage({
      target: 10,
      wasteQty: 0,
      wasteA3: 0,
      qtyPerA3: 10,
      goodA3Extra: 0,
      excessAvailable: 0,
    });
    expect(result.excessUsed).toBe(0);
  });

  it("does not require paper for remaining target when target is fully covered", () => {
    const result = calculateExcessLabelUsage({
      target: 10,
      wasteQty: 0,
      wasteA3: 2,
      qtyPerA3: 10,
      goodA3Extra: 0,
      excessAvailable: 10,
    });
    expect(result.remainingTarget).toBe(0);
    expect(result.goodA3).toBe(0);
    expect(result.sheetsNeeded).toBe(2);
  });

  it("does not reduce wasteQty with excess labels", () => {
    const result = calculateExcessLabelUsage({
      target: 10,
      wasteQty: 4,
      wasteA3: 1,
      qtyPerA3: 10,
      goodA3Extra: 0,
      excessAvailable: 8,
    });
    expect(result.remainingTarget).toBe(2);
    expect(result.wasteQty).toBe(4);
  });

  it("includes goodA3Extra and supports varied qtyPerA3", () => {
    const result = calculateExcessLabelUsage({
      target: 37,
      wasteQty: 5,
      wasteA3: 2,
      qtyPerA3: 12,
      goodA3Extra: 2,
      excessAvailable: 10,
    });
    expect(result.excessUsed).toBe(10);
    expect(result.remainingTarget).toBe(27);
    expect(result.goodA3).toBe(5);
  });

  it("prefills goodA3Extra safely when editing a reconcile that used excess", () => {
    expect(
      calculateGoodA3ExtraPrefill(2, {
        target: 10,
        wasteQty: 0,
        wasteA3: 0,
        qtyPerA3: 10,
        excessAvailable: 8,
      }),
    ).toBe(1);
    expect(
      calculateGoodA3ExtraPrefill(1, {
        target: 10,
        wasteQty: 0,
        wasteA3: 0,
        qtyPerA3: 10,
        excessAvailable: 10,
      }),
    ).toBe(1);
    expect(
      calculateGoodA3ExtraPrefill(0, {
        target: 10,
        wasteQty: 0,
        wasteA3: 0,
        qtyPerA3: 10,
        excessAvailable: 8,
      }),
    ).toBe(0);
  });
});

describe("planExcessAvailability", () => {
  const orderKey = {
    product_id: "P1",
    lot_number: "LOT-1",
    production_date: "2026-11-01",
    expiry_date: "2027-11-01",
  };
  const row = (
    overrides: Partial<{
      source: string | null;
      change_qty: number | null;
      reversed_at: string | null;
      product_id: string;
      lot_number: string;
      production_date: string;
      expiry_date: string;
    }> = {},
  ) => ({
    source: "reconcile_in",
    change_qty: 10,
    reversed_at: null,
    product_id: "P1",
    lot_number: "LOT-1",
    production_date: "2026-11-01",
    expiry_date: "2027-11-01",
    ...overrides,
  });

  it("uses the order bucket when no active ledger rows exist", () => {
    expect(
      planExcessAvailability({
        orderKey,
        orderBucketQty: 12,
        ledgerRows: [],
        ledgerBucketQty: null,
      }),
    ).toEqual({
      availableForOrder: 12,
      blocked: false,
      blockedReason: null,
    });
  });

  it("uses zero when no bucket exists", () => {
    expect(
      planExcessAvailability({
        orderKey,
        orderBucketQty: null,
        ledgerRows: [],
        ledgerBucketQty: null,
      }).availableForOrder,
    ).toBe(0);
  });

  it("treats an active net-zero ledger as not consumed", () => {
    expect(
      planExcessAvailability({
        orderKey,
        orderBucketQty: 8,
        ledgerRows: [
          row({ change_qty: 5 }),
          row({ source: "reconcile_out", change_qty: -5 }),
        ],
        ledgerBucketQty: 8,
      }),
    ).toEqual({
      availableForOrder: 8,
      blocked: false,
      blockedReason: null,
    });
  });

  it("subtracts the net for a matching ledger key", () => {
    expect(
      planExcessAvailability({
        orderKey,
        orderBucketQty: 20,
        ledgerRows: [
          row({ change_qty: 10 }),
          row({ source: "reconcile_out", change_qty: -3 }),
        ],
        ledgerBucketQty: 20,
      }),
    ).toEqual({
      availableForOrder: 13,
      blocked: false,
      blockedReason: null,
    });
  });

  it("blocks when a matching ledger key has been consumed", () => {
    expect(
      planExcessAvailability({
        orderKey,
        orderBucketQty: 1,
        ledgerRows: [row({ change_qty: 10 }), row({ source: "reconcile_out", change_qty: -8 })],
        ledgerBucketQty: 3,
      }),
    ).toEqual({
      availableForOrder: 0,
      blocked: true,
      blockedReason: "consumed",
    });
  });

  it("blocks inconsistent keys in the active ledger", () => {
    expect(
      planExcessAvailability({
        orderKey,
        orderBucketQty: 20,
        ledgerRows: [
          row(),
          row({ lot_number: "LOT-2" }),
        ],
        ledgerBucketQty: 20,
      }),
    ).toEqual({
      availableForOrder: 0,
      blocked: true,
      blockedReason: "inconsistent",
    });
  });

  it("keeps the changed order lot as the available bucket", () => {
    expect(
      planExcessAvailability({
        orderKey: { ...orderKey, lot_number: "LOT-NEW" },
        orderBucketQty: 7,
        ledgerRows: [row({ change_qty: 10 }), row({ source: "reconcile_out", change_qty: -4 })],
        ledgerBucketQty: 12,
      }),
    ).toEqual({
      availableForOrder: 7,
      blocked: false,
      blockedReason: null,
    });
  });

  it("blocks changed order keys when the original ledger bucket is insufficient", () => {
    expect(
      planExcessAvailability({
        orderKey: { ...orderKey, lot_number: "LOT-NEW" },
        orderBucketQty: 7,
        ledgerRows: [row({ change_qty: 10 }), row({ source: "reconcile_out", change_qty: -8 })],
        ledgerBucketQty: 1,
      }),
    ).toEqual({
      availableForOrder: 7,
      blocked: true,
      blockedReason: "consumed",
    });
  });

  it("trims ledger and order lots for matching", () => {
    expect(
      planExcessAvailability({
        orderKey: { ...orderKey, lot_number: "  LOT-1  " },
        orderBucketQty: 12,
        ledgerRows: [row({ lot_number: " LOT-1 " })],
        ledgerBucketQty: 12,
      }).availableForOrder,
    ).toBe(2);
  });

  it("ignores reversed and manual rows", () => {
    expect(
      planExcessAvailability({
        orderKey,
        orderBucketQty: 12,
        ledgerRows: [
          row({ reversed_at: "2026-11-22T00:00:00Z" }),
          row({ source: "manual", change_qty: 99 }),
        ],
        ledgerBucketQty: 0,
      }),
    ).toEqual({
      availableForOrder: 12,
      blocked: false,
      blockedReason: null,
    });
  });

  it("matches a ledger lot even when its snapshot dates differ", () => {
    expect(
      planExcessAvailability({
        orderKey,
        orderBucketQty: 12,
        ledgerRows: [
          row({
            production_date: "2026-11-01T00:00:00Z",
            expiry_date: "2027-11-01T00:00:00Z",
          }),
        ],
        ledgerBucketQty: 12,
      }).availableForOrder,
    ).toBe(2);
  });
});

describe("getExcessBoxPlan", () => {
  const basePlan = {
    excessUsed: 0,
    remainingTarget: 10,
    excessAvailable: 0,
    excessQty: 0,
    wasteA3: 0,
    wasteQty: 0,
    sheetsNeeded: 1,
    datesDiffer: false,
  };

  it("shows both use and stock blocks for partial use", () => {
    expect(
      getExcessBoxPlan({
        ...basePlan,
        excessUsed: 4,
        remainingTarget: 6,
        excessAvailable: 4,
      }),
    ).toEqual({
      fullyCovered: false,
      showUseBlock: true,
      showStockSummary: true,
      showPaperBox: true,
      showDateWarning: false,
    });
  });

  it("hides the paper box when excess fully covers the order", () => {
    expect(
      getExcessBoxPlan({
        ...basePlan,
        excessUsed: 10,
        remainingTarget: 0,
        excessAvailable: 10,
        sheetsNeeded: 0,
      }),
    ).toEqual({
      fullyCovered: true,
      showUseBlock: true,
      showStockSummary: true,
      showPaperBox: false,
      showDateWarning: false,
    });
  });

  it("still marks full coverage when inventory exceeds the order", () => {
    expect(
      getExcessBoxPlan({
        ...basePlan,
        excessUsed: 10,
        remainingTarget: 0,
        excessAvailable: 30,
        sheetsNeeded: 0,
      }).fullyCovered,
    ).toBe(true);
  });

  it("shows the paper box when there is waste despite full coverage", () => {
    expect(
      getExcessBoxPlan({
        ...basePlan,
        excessUsed: 10,
        remainingTarget: 0,
        excessAvailable: 10,
        wasteQty: 1,
        sheetsNeeded: 1,
      }).showPaperBox,
    ).toBe(true);
  });

  it("shows only the paper box when there is no excess inventory or new excess", () => {
    expect(getExcessBoxPlan(basePlan)).toEqual({
      fullyCovered: false,
      showUseBlock: false,
      showStockSummary: false,
      showPaperBox: true,
      showDateWarning: false,
    });
  });

  it("shows only the stock summary when new excess is deposited without use", () => {
    expect(
      getExcessBoxPlan({
        ...basePlan,
        excessQty: 3,
      }),
    ).toEqual({
      fullyCovered: false,
      showUseBlock: false,
      showStockSummary: true,
      showPaperBox: true,
      showDateWarning: false,
    });
  });

  it("shows the date warning only when a stock lot is available or used", () => {
    expect(
      getExcessBoxPlan({
        ...basePlan,
        excessAvailable: 5,
        datesDiffer: true,
      }).showDateWarning,
    ).toBe(true);
    expect(
      getExcessBoxPlan({
        ...basePlan,
        excessQty: 5,
        datesDiffer: true,
      }).showDateWarning,
    ).toBe(false);
    expect(
      getExcessBoxPlan({
        ...basePlan,
        excessUsed: 2,
        datesDiffer: true,
      }).showDateWarning,
    ).toBe(true);
  });
});

describe("mapExcessLabelError", () => {
  it("maps all known excess label errors", () => {
    expect(
      mapExcessLabelError({
        code: "23514",
        constraint: "excess_label_stock_quantity_nonnegative",
      }),
    ).toBe(
      "ไม่สามารถยกเลิก/แก้ไขได้ เพราะฉลากเกินจากรายการนี้ถูกใช้ไปแล้วบางส่วน",
    );
    expect(mapExcessLabelError({ message: "Manager permission is required" })).toBe(
      "เฉพาะ Moderator และ Assistant Moderator เท่านั้น",
    );
    expect(mapExcessLabelError({ message: "Department not found" })).toBe(
      "ไม่พบแผนกนี้",
    );
    expect(
      mapExcessLabelError({
        message: "Excess label stock cannot be negative",
      }),
    ).toBe("ยอดฉลากเกินไม่เพียงพอ ไม่สามารถปรับลดได้");
    expect(mapExcessLabelError({ message: "Reason is required" })).toBe(
      "กรุณากรอกเหตุผล",
    );
    expect(
      mapExcessLabelError({
        message: "Order has inconsistent excess label product references",
      }),
    ).toBe(
      "ข้อมูลฉลากเกินของออเดอร์นี้ไม่สอดคล้องกัน กรุณาติดต่อผู้ดูแลระบบ",
    );
    expect(
      mapExcessLabelError({
        message: "Order not found or has no product",
      }),
    ).toBe("ไม่พบออเดอร์หรือสินค้าของออเดอร์นี้");
    expect(
      mapExcessLabelError({ message: "Lot number is required" }),
    ).toBe("กรุณากรอกเลขล็อต");
    expect(
      mapExcessLabelError({
        message: "Production date and expiry date are required",
      }),
    ).toBe("กรุณากรอกวันผลิตและวันหมดอายุ");
    expect(
      mapExcessLabelError({
        message: "Expiry date must be on or after production date",
      }),
    ).toBe("วันหมดอายุต้องไม่ก่อนวันผลิต");
    expect(mapExcessLabelError({ message: "Product not found" })).toBe(
      "ไม่พบสินค้านี้ในระบบ",
    );
    expect(mapExcessLabelError({ message: "Lot not found" })).toBe(
      "ไม่พบล็อตนี้",
    );
    expect(mapExcessLabelError({ message: "Lot already deleted" })).toBe(
      "ล็อตนี้ถูกลบไปแล้ว",
    );
  });

  it("falls back to the original message", () => {
    expect(mapExcessLabelError({ message: "Unexpected RPC failure" })).toBe(
      "Unexpected RPC failure",
    );
  });
});
