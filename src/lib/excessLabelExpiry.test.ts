import { describe, expect, it } from "vitest";
import { resolveExpiryForExcessLot } from "./excessLabelExpiry";

describe("resolveExpiryForExcessLot", () => {
  it("uses the canonical 12-month expiry calculation", () => {
    expect(
      resolveExpiryForExcessLot({
        productionDate: "2026-11-25",
        exp: "12",
        expiryOffsetDays: 0,
      }),
    ).toEqual({
      status: "ok",
      expiryDate: "2027-11-25",
      months: 12,
      offsetDays: 0,
    });
  });

  it("applies the canonical one-day expiry offset after adding months", () => {
    expect(
      resolveExpiryForExcessLot({
        productionDate: "2026-11-25",
        exp: "12",
        expiryOffsetDays: -1,
      }),
    ).toEqual({
      status: "ok",
      expiryDate: "2027-11-24",
      months: 12,
      offsetDays: -1,
    });
  });

  it.each([
    ["31 ส.ค. + 6 เดือน", "2026-08-31", "6", 0, "2027-02-28"],
    ["29 ก.พ. ปีอธิกสุรทิน + 12 เดือน", "2024-02-29", "12", 0, "2025-02-28"],
    ["31 ม.ค. + 1 เดือน", "2025-01-31", "1", 0, "2025-02-28"],
    ["ข้ามปี", "2026-12-15", "1", 0, "2027-01-15"],
    ["offset -1 หลังวันปลายเดือน", "2026-08-31", "6", -1, "2027-02-27"],
  ] as const)("matches order expiry for %s", (_label, productionDate, exp, expiryOffsetDays, expiryDate) => {
    expect(
      resolveExpiryForExcessLot({
        productionDate,
        exp,
        expiryOffsetDays,
      }),
    ).toEqual({
      status: "ok",
      expiryDate,
      months: Number(exp),
      offsetDays: expiryOffsetDays,
    });
  });

  it.each(["", "abc", "0", "-3", "12 เดือน", "1.5"])(
    "rejects invalid shelf life %s",
    (exp) => {
      expect(
        resolveExpiryForExcessLot({
          productionDate: "2026-01-01",
          exp,
          expiryOffsetDays: 0,
        }).status,
      ).toBe("invalid_product");
    },
  );

  it.each([null, 1, -2])("rejects invalid expiry offset %s", (expiryOffsetDays) => {
    expect(
      resolveExpiryForExcessLot({
        productionDate: "2026-01-01",
        exp: "12",
        expiryOffsetDays,
      }).status,
    ).toBe("invalid_product");
  });

  it.each(["", "2026-2-03", "2026-02-30", "2026-13-01"])(
    "rejects invalid production date %s",
    (productionDate) => {
      expect(
        resolveExpiryForExcessLot({
          productionDate,
          exp: "12",
          expiryOffsetDays: 0,
        }),
      ).toEqual({ status: "invalid_date" });
    },
  );

  it("classifies a missing product age as an invalid product", () => {
    expect(
      resolveExpiryForExcessLot({
        productionDate: "2026-01-01",
        exp: null,
        expiryOffsetDays: 0,
      }).status,
    ).toBe("invalid_product");
  });
});
