import { workingMsBetween } from "@/lib/labelCountdown";

export interface LabelTimerOrder {
  created_at: string;
  received_at?: string | null;
  no_file_started_at?: string | null;
  no_file_paused_ms?: number | null;
}

export function getPausedMs(
  order: {
    no_file_started_at?: string | null;
    no_file_paused_ms?: number | null;
  },
  nowMs = Date.now(),
): number {
  const base = Number(order.no_file_paused_ms) || 0;
  if (order.no_file_started_at) {
    const started = Date.parse(order.no_file_started_at);
    if (!Number.isNaN(started)) {
      return base + Math.max(0, nowMs - started);
    }
  }
  return base;
}

export function getEffectiveElapsedMs(
  order: LabelTimerOrder,
  nowMs = Date.now(),
): number {
  const endMs = order.received_at ? Date.parse(order.received_at) : nowMs;
  const createdMs = Date.parse(order.created_at);
  const pausedMs = getPausedMs(order, endMs);
  return Math.max(0, endMs - createdMs - pausedMs);
}

/**
 * คำนวณเวลาทำการที่ใช้ไปจริง (ms)
 * = เวลาทำการระหว่าง created_at ถึง (received_at || now)
 *   ลบด้วยเวลาที่หยุดรอไฟล์ (เฉพาะส่วนที่ทับซ้อนกับเวลาทำการ ไม่หักซ้ำช่วงพักเที่ยง/เลิกงาน/วันหยุด)
 */
export function getEffectiveWorkingMs(
  order: LabelTimerOrder,
  holidays: ReadonlySet<string>,
  nowMs = Date.now(),
): number {
  const createdMs = Date.parse(order.created_at);
  const endMs = order.received_at ? Date.parse(order.received_at) : nowMs;
  if (Number.isNaN(createdMs) || Number.isNaN(endMs) || endMs <= createdMs) {
    return 0;
  }

  const rawWorkingMs = workingMsBetween(createdMs, endMs, holidays);

  let pausedWorkingMs = Number(order.no_file_paused_ms) || 0;
  if (order.no_file_started_at) {
    const startedMs = Date.parse(order.no_file_started_at);
    if (!Number.isNaN(startedMs) && endMs > startedMs) {
      pausedWorkingMs += workingMsBetween(startedMs, endMs, holidays);
    }
  }

  return Math.max(0, rawWorkingMs - pausedWorkingMs);
}