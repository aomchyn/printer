import { describe, expect, it } from "vitest";
import { fieldStateClass } from "./excessLabelUi";

describe("fieldStateClass", () => {
  it("uses the required empty state", () => {
    expect(
      fieldStateClass({
        required: true,
        filled: false,
        invalid: false,
        locked: false,
      }),
    ).toBe("border-[#0057B8]/50 bg-[#F5F9FF] text-slate-800");
  });

  it("uses the valid filled state", () => {
    expect(
      fieldStateClass({
        required: true,
        filled: true,
        invalid: false,
        locked: false,
      }),
    ).toBe("border-[#00B398] bg-white text-slate-800");
  });

  it("prioritizes the touched invalid state over a filled value", () => {
    expect(
      fieldStateClass({
        required: true,
        filled: true,
        invalid: true,
        locked: false,
      }),
    ).toBe("border-[#C8102E] bg-[#FCEAEC] text-slate-800");
  });

  it("prioritizes the locked state", () => {
    expect(
      fieldStateClass({
        required: true,
        filled: true,
        invalid: true,
        locked: true,
      }),
    ).toBe("border-slate-300 bg-slate-100 text-slate-500");
  });

  it("uses a neutral state for an optional empty field", () => {
    expect(
      fieldStateClass({
        required: false,
        filled: false,
        invalid: false,
        locked: false,
      }),
    ).toBe("border-slate-300 bg-white text-slate-800");
  });
});
