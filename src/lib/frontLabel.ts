export const FRONT_LOT = "-";

export const isFrontLabel = (name?: string | null) =>
  (name ?? "").trim().toLowerCase().endsWith("front");

export const excessLot = (name: string | undefined, lot: string) =>
  isFrontLabel(name) ? FRONT_LOT : String(lot || "").trim();