import { describe, expect, it } from "vitest";
import {
  countEnabled,
  diffDepartmentAccess,
  type DepartmentAccess,
} from "./excessLabelDepartments";

const departments: DepartmentAccess[] = [
  { code: "PD", can_use_excess_labels: true },
  { code: "QA", can_use_excess_labels: false },
  { code: "VD", can_use_excess_labels: false },
  { code: "WH", can_use_excess_labels: true },
];

describe("diffDepartmentAccess", () => {
  it("returns no changes when original and draft match", () => {
    expect(diffDepartmentAccess(departments, departments)).toEqual({
      enable: [],
      disable: [],
    });
  });

  it("returns changed codes sorted into enable and disable groups", () => {
    const draft = [
      { code: "PD", can_use_excess_labels: false },
      { code: "QA", can_use_excess_labels: true },
      { code: "VD", can_use_excess_labels: true },
      { code: "WH", can_use_excess_labels: false },
    ];

    expect(diffDepartmentAccess(departments, draft)).toEqual({
      enable: ["QA", "VD"],
      disable: ["PD", "WH"],
    });
  });

  it("ignores departments absent from the draft", () => {
    expect(
      diffDepartmentAccess(departments, [
        { code: "PD", can_use_excess_labels: false },
      ]),
    ).toEqual({ enable: [], disable: ["PD"] });
  });

  it("returns no changes for an empty draft", () => {
    expect(diffDepartmentAccess(departments, [])).toEqual({
      enable: [],
      disable: [],
    });
  });
});

describe("countEnabled", () => {
  it("counts enabled departments and handles an empty list", () => {
    expect(countEnabled(departments)).toBe(2);
    expect(countEnabled([])).toBe(0);
  });
});
