import { getLateReasonOption, LABEL_LATE_REASONS } from "@/lib/labelKpiReasons";
import { getEffectiveWorkingMs } from "@/lib/labelTimer";
import Swal from "sweetalert2";
import type { OrderInterface } from "@/app/printer/dashboard/page";

export const COUNTDOWN_START = Date.parse("2026-12-24T08:10:00+07:00");
export const LABEL_LIMIT_MS = 2 * 60 * 60 * 1000;

/** เกินกำหนดหรือไม่ ณ เวลา atMs: งานด่วนใช้ required_at, งานปกติใช้กฎ 2 ชม. */
export function isOrderLate(
  order: OrderInterface,
  atMs: number,
  holidays: Set<string>,
): boolean {
  if (Date.parse(order.created_at) < COUNTDOWN_START) return false;

  if (order.is_urgent) {
    return Boolean(order.required_at) && atMs > Date.parse(order.required_at!);
  }

  if (order.order_type !== "พิมพ์ฉลาก") return false;
  if (!/^(PD|QA)/i.test(order.created_by_department?.trim() ?? "")) return false;
  return getEffectiveWorkingMs(order, holidays, atMs) > LABEL_LIMIT_MS;
}

/** คืน null เมื่อผู้ใช้กดยกเลิก */
export async function promptLateReason(
  order: OrderInterface,
  confirmText = "✓ บันทึกสาเหตุ",
) {
  const options = (excluded: boolean) =>
    LABEL_LATE_REASONS.filter((r) => r.excludeFromKpi === excluded)
      .map(
        (r) => `
          <label style="display:flex;gap:8px;padding:6px 4px;cursor:pointer;">
            <input type="radio" name="late-reason" value="${r.code}" />
            <span>${r.label}</span>
          </label>`,
      )
      .join("");

  const { value, isConfirmed } = await Swal.fire({
    title: order.is_urgent ? "เกินเวลาที่ต้องการ" : "เกินกำหนด 2 ชม.",
    icon: "warning",
    html: `
      <div style="text-align:left;font-size:13px;">
        <div style="font-weight:800;color:#15803d;">🟢 ไม่นับ KPI</div>
        ${options(true)}
        <div style="font-weight:800;color:#b91c1c;margin-top:8px;">🔴 นับ KPI</div>
        ${options(false)}
        <textarea id="late-note" class="swal2-textarea"
          placeholder="รายละเอียดเพิ่มเติม (บังคับเมื่อเลือก อื่นๆ)"
          style="width:100%;margin:8px 0 0;font-size:13px;"></textarea>
      </div>`,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: "ยกเลิก",
    confirmButtonColor: "#0057B8",
    cancelButtonColor: "#75787B",
    didOpen: (popup) => {
      // ใส่ค่าเดิมผ่าน DOM เพื่อไม่ให้ข้อความถูกตีความเป็น HTML
      popup.querySelector<HTMLTextAreaElement>("#late-note")!.value =
        order.kpi_late_note ?? "";
      popup
        .querySelectorAll<HTMLInputElement>('input[name="late-reason"]')
        .forEach((el) => (el.checked = el.value === order.kpi_late_reason));
    },
    preConfirm: () => {
      const popup = Swal.getPopup()!;
      const code = popup.querySelector<HTMLInputElement>(
        'input[name="late-reason"]:checked',
      )?.value;
      const note = popup
        .querySelector<HTMLTextAreaElement>("#late-note")!
        .value.trim();
      const option = getLateReasonOption(code);

      if (!option) {
        Swal.showValidationMessage("กรุณาเลือกสาเหตุที่เกินกำหนด");
        return false;
      }
      if (option.requireNote && !note) {
        Swal.showValidationMessage("กรุณากรอกรายละเอียดเพิ่มเติม");
        return false;
      }
      return { code: option.code, note, excludeFromKpi: option.excludeFromKpi };
    },
  });

  if (!isConfirmed || !value) return null;
  return value as { code: string; note: string; excludeFromKpi: boolean };
}
