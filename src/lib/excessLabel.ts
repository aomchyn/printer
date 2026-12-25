export type ExcessLabelTransaction = {
  source?: string | null;
  change_qty?: number | null;
  reversed_at?: string | null;
};

export function decidePostAdjustAction({
  latestRow,
}: {
  latestRow: { quantity: number; deleted_at: string | null } | null;
  hadRow: boolean;
}): "reopen_detail" | "hide_zero_notice" {
  if (
    latestRow &&
    latestRow.quantity > 0 &&
    latestRow.deleted_at === null
  ) {
    return "reopen_detail";
  }
  return "hide_zero_notice";
}

export type ReconcileBaseResult = {
  target: number;
  remainingTarget: number;
  wasteQty: number;
  wasteA3: number;
  goodA3: number;
  autoGoodA3: number;
  sheetsNeeded: number;
  totalPrinted: number;
  excessQty: number;
};

export type ExcessLabelUsageResult = ReconcileBaseResult & {
  excessUsed: number;
};

export function planGoodPaperTransaction(
  goodA3: number,
  hasExisting: boolean,
): "insert" | "update" | "delete" | "none" {
  const normalizedGoodA3 = Number.isFinite(goodA3) ? Math.max(0, goodA3) : 0;

  if (normalizedGoodA3 > 0) return hasExisting ? "update" : "insert";
  return hasExisting ? "delete" : "none";
}

export function calculateExcessLabelUsage(input: {
  target: number;
  wasteQty: number;
  wasteA3: number;
  qtyPerA3: number;
  goodA3Extra: number;
  excessAvailable: number;
}): ExcessLabelUsageResult {
  const target = Math.max(0, input.target || 0);
  const wasteQty = Math.max(0, input.wasteQty || 0);
  const wasteA3 = Math.max(0, input.wasteA3 || 0);
  const qtyPerA3 =
    Number.isFinite(input.qtyPerA3) && input.qtyPerA3 > 0
      ? input.qtyPerA3
      : 0;
  const goodA3Extra = Math.max(0, input.goodA3Extra || 0);

  if (qtyPerA3 <= 0) {
    return {
      target,
      remainingTarget: target,
      wasteQty,
      wasteA3,
      goodA3: goodA3Extra,
      autoGoodA3: 0,
      sheetsNeeded: goodA3Extra + wasteA3,
      totalPrinted: 0,
      excessQty: 0,
      excessUsed: 0,
    };
  }

  const excessUsed = Math.min(
    Math.max(0, input.excessAvailable || 0),
    target,
  );
  const remainingTarget = Math.max(0, target - excessUsed);

  const baseSheetsForTarget =
    remainingTarget > 0 ? Math.ceil(remainingTarget / qtyPerA3) : 0;
  const naturalTotal = baseSheetsForTarget * qtyPerA3;
  const naturalExcess =
    remainingTarget > 0 ? naturalTotal - remainingTarget : 0;
  const extraSheetsForWaste =
    wasteQty > naturalExcess
      ? Math.ceil((wasteQty - naturalExcess) / qtyPerA3)
      : 0;
  const autoGoodA3 = baseSheetsForTarget + extraSheetsForWaste;
  const goodA3 = autoGoodA3 + goodA3Extra;
  const sheetsNeeded = goodA3 + wasteA3;
  const totalPrinted = goodA3 * qtyPerA3;
  const excessQty = Math.max(
    0,
    totalPrinted - remainingTarget - wasteQty,
  );

  return {
    target,
    remainingTarget,
    wasteQty,
    wasteA3,
    goodA3,
    autoGoodA3,
    sheetsNeeded,
    totalPrinted,
    excessQty,
    excessUsed,
  };
}

export type ExcessAvailabilityKey = {
  product_id: string;
  lot_number: string;
};

export type ExcessAvailabilityLedgerRow = {
  source: string | null;
  change_qty: number | null;
  reversed_at: string | null;
  product_id: string;
  lot_number: string;
};

export function planExcessAvailability(input: {
  orderKey: ExcessAvailabilityKey;
  orderBucketQty: number | null;
  ledgerRows: ExcessAvailabilityLedgerRow[];
  ledgerBucketQty: number | null;
}): {
  availableForOrder: number;
  blocked: boolean;
  blockedReason: "consumed" | "inconsistent" | null;
} {
  const activeRows = (input.ledgerRows || []).filter(
    (row) =>
      (row.source === "reconcile_in" || row.source === "reconcile_out") &&
      row.reversed_at == null &&
      Number(row.change_qty) !== 0,
  );

  if (activeRows.length === 0) {
    return {
      availableForOrder: Number(input.orderBucketQty) || 0,
      blocked: false,
      blockedReason: null,
    };
  }

  const normalizeKey = (key: ExcessAvailabilityKey) => ({
    product_id: key.product_id,
    lot_number: String(key.lot_number || "").trim(),
  });

  const orderKey = normalizeKey(input.orderKey);
  const ledgerKeys = new Map(
    activeRows.map((row) => {
      const key = normalizeKey(row);
      return [
        `${key.product_id}\u0000${key.lot_number}`,
        key,
      ];
    }),
  );

  if (ledgerKeys.size > 1) {
    return {
      availableForOrder: 0,
      blocked: true,
      blockedReason: "inconsistent",
    };
  }

  const net = activeRows.reduce(
    (sum, row) => sum + (Number(row.change_qty) || 0),
    0,
  );
  if (net === 0) {
    return {
      availableForOrder: Number(input.orderBucketQty) || 0,
      blocked: false,
      blockedReason: null,
    };
  }

  const ledgerKey = normalizeKey(
    activeRows[0] as ExcessAvailabilityLedgerRow,
  );
  const matchesOrder =
    ledgerKey.product_id === orderKey.product_id &&
    ledgerKey.lot_number === orderKey.lot_number;

  if (matchesOrder) {
    const available = (Number(input.orderBucketQty) || 0) - net;
    if (available < 0) {
      return {
        availableForOrder: 0,
        blocked: true,
        blockedReason: "consumed",
      };
    }
    return {
      availableForOrder: available,
      blocked: false,
      blockedReason: null,
    };
  }

  const ledgerAvailable = (Number(input.ledgerBucketQty) || 0) - net;
  if (ledgerAvailable < 0) {
    return {
      availableForOrder: Number(input.orderBucketQty) || 0,
      blocked: true,
      blockedReason: "consumed",
    };
  }
  return {
    availableForOrder: Number(input.orderBucketQty) || 0,
    blocked: false,
    blockedReason: null,
  };
}

export function calculateGoodA3ExtraPrefill(
  orderGoodA3: number | null | undefined,
  input: {
    target: number;
    wasteQty: number;
    wasteA3: number;
    qtyPerA3: number;
    excessAvailable: number;
  },
): number {
  if (orderGoodA3 == null) return 0;
  const usage = calculateExcessLabelUsage({
    ...input,
    goodA3Extra: 0,
  });
  return Math.max(0, orderGoodA3 - usage.autoGoodA3);
}

export function mapExcessLabelError(error: unknown): string {
  const candidate =
    error && typeof error === "object"
      ? (error as { code?: string; constraint?: string; message?: string })
      : null;
  const code = candidate?.code;
  const constraint = candidate?.constraint;
  const message = candidate?.message || "";

  if (
    code === "23514" &&
    (constraint === "excess_label_stock_quantity_nonnegative" ||
      message.includes("excess_label_stock_quantity_nonnegative"))
  ) {
    return "ไม่สามารถยกเลิก/แก้ไขได้ เพราะฉลากเกินจากรายการนี้ถูกใช้ไปแล้วบางส่วน";
  }
  if (message === "Manager permission is required") {
    return "เฉพาะ Moderator และ Assistant Moderator เท่านั้น";
  }
  if (message === "Department not found") {
    return "ไม่พบแผนกนี้";
  }
  if (message === "Excess label stock cannot be negative") {
    return "ยอดฉลากเกินไม่เพียงพอ ไม่สามารถปรับลดได้";
  }
  if (message === "Order not found or has no product") {
    return "ไม่พบออเดอร์หรือสินค้าของออเดอร์นี้";
  }
  if (message === "Lot number is required") {
    return "กรุณากรอกเลขล็อต";
  }
  if (message === "Production date and expiry date are required") {
    return "กรุณากรอกวันผลิตและวันหมดอายุ";
  }
  if (message === "Expiry date must be on or after production date") {
    return "วันหมดอายุต้องไม่ก่อนวันผลิต";
  }
  if (message === "Product not found") {
    return "ไม่พบสินค้านี้ในระบบ";
  }
  if (message === "Reason is required") {
    return "กรุณากรอกเหตุผล";
  }
  if (message === "Lot not found") {
    return "ไม่พบล็อตนี้";
  }
  if (message === "Lot already deleted") {
    return "ล็อตนี้ถูกลบไปแล้ว";
  }
  if (
    message === "Order has inconsistent excess label product references"
  ) {
    return "ข้อมูลฉลากเกินของออเดอร์นี้ไม่สอดคล้องกัน กรุณาติดต่อผู้ดูแลระบบ";
  }

  return message || "ไม่สามารถดำเนินการฉลากเกินได้";
}

export type ExcessBoxPlan = {
  fullyCovered: boolean;
  showUseBlock: boolean;
  showStockSummary: boolean;
  showPaperBox: boolean;
  showDateWarning: boolean;
};

export function getExcessBoxPlan(input: {
  excessUsed: number;
  remainingTarget: number;
  excessAvailable: number;
  excessQty: number;
  wasteA3: number;
  wasteQty: number;
  sheetsNeeded: number;
  datesDiffer: boolean;
}): ExcessBoxPlan {
  const fullyCovered =
    input.excessUsed > 0 && input.remainingTarget === 0;

  return {
    fullyCovered,
    showUseBlock: input.excessUsed > 0,
    showStockSummary:
      input.excessAvailable > 0 ||
      input.excessQty > 0 ||
      input.excessUsed > 0,
    showPaperBox:
      !fullyCovered ||
      input.wasteA3 > 0 ||
      input.wasteQty > 0 ||
      input.sheetsNeeded > 0,
    showDateWarning:
      input.datesDiffer &&
      (input.excessAvailable > 0 || input.excessUsed > 0),
  };
}
