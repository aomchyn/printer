"use client";

import { isWorkingNow, LABEL_LIMIT_MS } from "@/lib/labelCountdown";
import { getEffectiveWorkingMs } from "@/lib/labelTimer";
import { CheckCircle2, Clock, PauseCircle } from "lucide-react";
import { useEffect, useState } from "react";

interface Props {
  createdAt: string;
  receivedAt?: string | null;
  holidays: ReadonlySet<string> | null;
  isNoFile?: boolean;
  noFileStartedAt?: string | null;
  noFilePausedMs?: number | null;
}

const clock = (ms: number) => {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
};

export default function LabelCountdown({
  createdAt,
  receivedAt,
  holidays,
  isNoFile = false,
  noFileStartedAt,
  noFilePausedMs,
}: Props) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (receivedAt || isNoFile) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [receivedAt, isNoFile]);

  const holidaySet = holidays ?? new Set<string>();
  const used = getEffectiveWorkingMs(
    {
      created_at: createdAt,
      received_at: receivedAt,
      no_file_started_at: noFileStartedAt,
      no_file_paused_ms: noFilePausedMs,
    },
    holidaySet,
    now,
  );
  const left = LABEL_LIMIT_MS - used;
  const late = left < 0;

  const isOffHours = !receivedAt && !isNoFile && !isWorkingNow(now, holidaySet);
  const paused = isNoFile || isOffHours;

  const tone = late
    ? "border-[#C8102E]/40 bg-[#FCEAEC] text-[#9B0B23]"
    : receivedAt
      ? "border-[#00B398]/40 bg-[#E6F8F4] text-[#006B5A]"
      : isNoFile
        ? "border-[#FF6A13]/40 bg-[#FFF0E7] text-[#9A3412]"
        : paused
          ? "border-slate-300 bg-slate-100 text-slate-600"
          : "border-[#0057B8]/30 bg-[#EAF3FC] text-[#0057B8]";

  const Icon = receivedAt ? CheckCircle2 : paused ? PauseCircle : Clock;

  const statusText = receivedAt
    ? late
      ? "รับแล้ว (เกิน 2 ชม.)"
      : "รับแล้วทันเวลา"
    : isNoFile
      ? `${late ? "เกินกำหนด" : "เวลาคงเหลือ"} (หยุดนับ: รอไฟล์)`
      : `${late ? "เกินกำหนด" : "เวลาคงเหลือ"}${isOffHours ? " (หยุดพัก)" : ""}`;

  return (
    <div className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${tone}`}>
      <span className="flex items-center gap-2 text-[12px] font-bold">
        <Icon className="h-4 w-4 shrink-0" />
        {statusText}
      </span>
      <span className="text-lg font-black tabular-nums">
        {receivedAt ? `ใช้ ${clock(used)}` : `${late ? "+" : ""}${clock(Math.abs(left))}`}
      </span>
    </div>
  );
}