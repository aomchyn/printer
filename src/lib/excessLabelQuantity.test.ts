import { describe, expect, it } from "vitest";
import {
  buildSignedChange,
  computeRemaining,
  parseQuantityInput,
} from "./excessLabelQuantity";

describe("parseQuantityInput", () => {
  it.each([
    ["", true, "", null],
    ["0", true, "0", null],
    ["007", true, "7", 7],
    ["12", true, "12", 12],
    [" -1", false, " -1", null],
    ["-1", false, "-1", null],
    ["1-", false, "1-", null],
    ["+5", false, "+5", null],
    ["1e3", false, "1e3", null],
    ["1.5", false, "1.5", null],
    ["1,000", false, "1,000", null],
    ["abc", false, "abc", null],
    ["๑๒", false, "๑๒", null],
    ["   ", false, "   ", null],
    ["2147483648", false, "2147483648", null],
    ["2147483647", true, "2147483647", 2147483647],
  ] as const)(
    "parses %s",
    (raw, accepted, sanitized, value) => {
      expect(parseQuantityInput(raw)).toEqual({
        accepted,
        sanitized,
        value,
      });
    },
  );
});

describe("buildSignedChange", () => {
  it("builds add and reduce changes", () => {
    expect(buildSignedChange("add", 12)).toBe(12);
    expect(buildSignedChange("reduce", 12)).toBe(-12);
    expect(buildSignedChange("add", null)).toBeNull();
  });
});

describe("computeRemaining", () => {
  it("handles reduction boundaries", () => {
    expect(computeRemaining(10, -11)).toBeNull();
    expect(computeRemaining(10, -10)).toBe(0);
    expect(computeRemaining(10, 5)).toBe(15);
    expect(computeRemaining(2147483647, 1)).toBeNull();
  });
});
