export type DepartmentAccess = {
  code: string;
  can_use_excess_labels: boolean;
};

export function diffDepartmentAccess(
  original: readonly DepartmentAccess[],
  draft: readonly DepartmentAccess[],
): { enable: string[]; disable: string[] } {
  const originalByCode = new Map(
    original.map((department) => [
      department.code,
      department.can_use_excess_labels,
    ]),
  );
  const enable: string[] = [];
  const disable: string[] = [];

  for (const department of draft) {
    const originalValue = originalByCode.get(department.code);
    if (originalValue === undefined) continue;
    if (department.can_use_excess_labels === originalValue) continue;
    (department.can_use_excess_labels ? enable : disable).push(department.code);
  }

  enable.sort();
  disable.sort();
  return { enable, disable };
}

export function countEnabled(list: readonly DepartmentAccess[]): number {
  return list.reduce(
    (count, department) =>
      count + (department.can_use_excess_labels ? 1 : 0),
    0,
  );
}
