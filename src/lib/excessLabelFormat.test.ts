import { describe, expect, it } from "vitest";
import { formatExcessLabelDateTime } from "./excessLabelFormat";

describe("formatExcessLabelDateTime", () => {
  it("formats ISO UTC in Asia/Bangkok with Gregorian calendar", () => {
    expect(
      formatExcessLabelDateTime("2026-11-25T06:09:18Z"),
    ).toBe("25/11/2026 13:09:18");
  });

  it("returns dash for empty or invalid values", () => {
    expect(formatExcessLabelDateTime("")).toBe("-");
    expect(formatExcessLabelDateTime("not-a-date")).toBe("-");
  });
});
