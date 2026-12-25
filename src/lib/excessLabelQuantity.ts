export type ParsedQuantityInput = {
  accepted: boolean;
  sanitized: string;
  value: number | null;
};

export const EXCESS_LABEL_INT4_MAX = 2_147_483_647;

export function parseQuantityInput(raw: string): ParsedQuantityInput {
  if (raw === "") {
    return { accepted: true, sanitized: "", value: null };
  }

  if (!/^[0-9]+$/.test(raw)) {
    return { accepted: false, sanitized: raw, value: null };
  }

  const sanitized = raw.replace(/^0+(?=\d)/, "");
  if (sanitized === "") {
    return { accepted: true, sanitized: "", value: null };
  }

  if (sanitized.length > 10) {
    return { accepted: false, sanitized: raw, value: null };
  }

  const value = Number(sanitized);
  if (!Number.isSafeInteger(value) || value > EXCESS_LABEL_INT4_MAX) {
    return { accepted: false, sanitized: raw, value: null };
  }

  if (value === 0) {
    return { accepted: true, sanitized: "0", value: null };
  }

  return { accepted: true, sanitized, value };
}

export function buildSignedChange(
  direction: "add" | "reduce",
  qty: number | null,
): number | null {
  if (
    qty === null ||
    !Number.isInteger(qty) ||
    qty < 1 ||
    qty > EXCESS_LABEL_INT4_MAX
  ) {
    return null;
  }
  return direction === "add" ? qty : -qty;
}

export function computeRemaining(
  base: number,
  signedChange: number | null,
): number | null {
  if (
    !Number.isInteger(base) ||
    base < 0 ||
    base > EXCESS_LABEL_INT4_MAX ||
    signedChange === null ||
    !Number.isInteger(signedChange) ||
    signedChange === 0 ||
    Math.abs(signedChange) > EXCESS_LABEL_INT4_MAX
  ) {
    return null;
  }
  const remaining = base + signedChange;
  if (
    remaining < 0 ||
    remaining > EXCESS_LABEL_INT4_MAX
  ) {
    return null;
  }
  return remaining;
}
