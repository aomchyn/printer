import {
  calculateProductExpiryDate,
  parseCalendarDate,
  parseProductShelfLifeMonths,
} from "./productDate";

export type ResolveExpiryForExcessLotInput = {
  productionDate: string;
  exp: string | null;
  expiryOffsetDays: number | null;
};

export type ResolveExpiryForExcessLotResult =
  | {
      status: "ok";
      expiryDate: string;
      months: number;
      offsetDays: number;
    }
  | {
      status: "invalid_product";
      reason: string;
    }
  | {
      status: "invalid_date";
    };

export function resolveExpiryForExcessLot({
  productionDate,
  exp,
  expiryOffsetDays,
}: ResolveExpiryForExcessLotInput): ResolveExpiryForExcessLotResult {
  try {
    parseCalendarDate(productionDate);
  } catch {
    return { status: "invalid_date" };
  }

  if (typeof exp !== "string") {
    return {
      status: "invalid_product",
      reason: "อายุสินค้าต้องเป็นจำนวนเต็มบวกของเดือน",
    };
  }

  let months: number;
  try {
    months = parseProductShelfLifeMonths(exp);
  } catch {
    return {
      status: "invalid_product",
      reason: "อายุสินค้าต้องเป็นจำนวนเต็มบวกของเดือน",
    };
  }

  if (expiryOffsetDays !== 0 && expiryOffsetDays !== -1) {
    return {
      status: "invalid_product",
      reason: "expiry_offset_days ต้องเป็น 0 หรือ -1",
    };
  }

  try {
    return {
      status: "ok",
      expiryDate: calculateProductExpiryDate({
        productionDate,
        shelfLifeMonths: exp,
        actualExpiryOffsetDays: expiryOffsetDays,
      }),
      months,
      offsetDays: expiryOffsetDays,
    };
  } catch {
    return { status: "invalid_date" };
  }
}
