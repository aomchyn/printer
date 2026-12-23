export interface WasteReasonOption {
  value: string;
  label: string;
  isKpi: boolean;
}

export const WASTE_A3_REASONS: WasteReasonOption[] = [
  // ไม่นับ KPI (ปัญหาเครื่องจักร / ปัจจัยภายนอก)
  { value: "printer_jam", label: "ติดเครื่องพิมพ์", isKpi: false },
  { value: "diecut_jam", label: "ติดเครื่องไดคัต", isKpi: false },
  { value: "ink_smudge", label: "หมึกเปื้อน", isKpi: false },
  { value: "wet_paper", label: "เปียกน้ำ", isKpi: false },
  { value: "other_non_kpi", label: "อื่นๆ (โปรดระบุรายละเอียด)", isKpi: false },

  // นับ KPI (ความผิดพลาดจากผู้ใช้)
  { value: "wrong_diecut", label: "ใช้ไดคัตผิด", isKpi: true },
  { value: "wrong_lot", label: "พิมพ์ลอตผิด", isKpi: true },
  { value: "wrong_product_label", label: "พิมพ์ฉลากสินค้าคนละรายการกับคำสั่ง", isKpi: true },
  { value: "other_kpi", label: "อื่นๆ (โปรดระบุรายละเอียด)", isKpi: true },
];

export const isWasteReasonKpi = (reasonValue?: string | null): boolean =>
  WASTE_A3_REASONS.find((r) => r.value === reasonValue)?.isKpi ?? false;

export const getWasteReasonLabel = (reasonValue?: string | null): string =>
  WASTE_A3_REASONS.find((r) => r.value === reasonValue)?.label ?? reasonValue ?? "ไม่ระบุสาเหตุ";