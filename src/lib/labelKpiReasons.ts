export interface LateReasonOption {
  code: string;
  label: string;
  /** true = ยกเว้นไม่นับเป็นหลุด KPI (ตัดออกจากตัวหาร) */
  excludeFromKpi: boolean;
  /** true = บังคับพิมพ์รายละเอียดเพิ่มเติม */
  requireNote?: boolean;
}

export const LABEL_LATE_REASONS: LateReasonOption[] = [
  // --- กลุ่มที่ "ไม่นับ" (ยกเว้น KPI) ---
  { code: "NO_FILE", label: "ไม่มีไฟล์ / รอไฟล์จากผู้สั่ง", excludeFromKpi: true },
  { code: "ORDER_REVISED", label: "ผู้สั่งขอแก้ไขข้อมูล / เปลี่ยนล็อต", excludeFromKpi: true },
  { code: "MACHINE_DOWN", label: "เครื่องพิมพ์เสีย / รอซ่อมบำรุง", excludeFromKpi: true },
  { code: "SYSTEM_DOWN", label: "ระบบล่ม / อินเทอร์เน็ตขัดข้อง", excludeFromKpi: true },
  { code: "QA_LATE_RECEIVE", label: "QA กดรับฉลากช้า", excludeFromKpi: true },
  { code: "SPEC_QA", label: "ขึ้นสเปคฉลาก", excludeFromKpi: true},

  // --- กลุ่มที่ "นับ" (หลุด KPI) ---
  { code: "INTERNAL_DELAY", label: "ดำเนินการไม่ทันตามกำหนด", excludeFromKpi: false },
  { code: "MISSED_QUEUE", label: "ตกหล่น / ลืมตรวจสอบคำสั่ง", excludeFromKpi: false },
  { code: "PRINT_DEFECT", label: "พิมพ์เสีย / ต้องพิมพ์ซ้ำ", excludeFromKpi: false },
  { code: "OTHER", label: "อื่นๆ (ระบุรายละเอียด)", excludeFromKpi: false, requireNote: true },
];

export const getLateReasonOption = (code?: string | null) =>
  LABEL_LATE_REASONS.find((r) => r.code === code);