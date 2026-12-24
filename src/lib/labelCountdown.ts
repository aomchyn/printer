import { LateReasonOption } from './labelKpiReasons';
// นับเวลาทำการตามเวลาไทย: จันทร์–เสาร์ 08:10–12:00 และ 13:00–16:40 ยกเว้นวันหยุดบริษัท
export const LABEL_LIMIT_MS = 2 * 60 * 60 * 1000;

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;
const BANGKOK_OFFSET = 7 * HOUR;

const SHIFTS = [
  [8 * HOUR + 10 * MINUTE, 12 * HOUR],
  [13 * HOUR, 16 * HOUR + 40 * MINUTE],
];

// รับเวลาที่บวก offset ไทยแล้ว
function isWorkday(dayStart: number, holidays: ReadonlySet<string>) {
  const date = new Date(dayStart);
  return date.getUTCDay() !== 0 && !holidays.has(date.toISOString().slice(0, 10));
}

export function workingMsBetween(from: number, to: number, holidays: ReadonlySet<string>) {
  const start = from + BANGKOK_OFFSET;
  const end = to + BANGKOK_OFFSET;
  let total = 0;
  for (let day = Math.floor(start / DAY) * DAY; day < end; day += DAY) {
    if (!isWorkday(day, holidays)) continue;
    for (const [open, close] of SHIFTS) {
      total += Math.max(0, Math.min(end, day + close) - Math.max(start, day + open));
    }
  }
  return total;
}

export function isWorkingNow(now: number, holidays: ReadonlySet<string>) {
  const local = now + BANGKOK_OFFSET;
  const day = Math.floor(local / DAY) * DAY;
  return (
    isWorkday(day, holidays) &&
    SHIFTS.some(([open, close]) => local >= day + open && local < day + close)
  );
}


