"use client";

import { Clock } from "lucide-react";
import { useEffect, useState } from "react";

interface UrgentCountdownProps {
  createdAt: string;
  requiredAt: string;
  receivedAt?: string | null;
}

function formatDuration(ms: number): string {
  const total = Math.floor(Math.abs(ms) / 1000);
  const days = Math.floor(total / 86_400);
  const clock = [
    Math.floor((total % 86_400) / 3600),
    Math.floor((total % 3600) / 60),
    total % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");

  return days > 0 ? `${days} วัน ${clock}` : clock;
}

const formatDateTime = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function UrgentCountdown({
  createdAt,
  requiredAt,
  receivedAt,
}: UrgentCountdownProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (receivedAt) return; // รับฉลากแล้ว หยุดเวลา
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [receivedAt]);

  const start = Date.parse(createdAt);
  const due = Date.parse(requiredAt);
  const ref = receivedAt ? Date.parse(receivedAt) : now;
  const remaining = due - ref;
  const isLate = remaining < 0;

  // สัดส่วนเวลาที่ใช้ไป นับจากเวลาสั่งถึงกำหนด
  const used =
    due > start ? Math.min(100, Math.max(0, ((ref - start) / (due - start)) * 100)) : 100;

  const tone = isLate
    ? { box: "border-[#C8102E]/40 bg-[#FCEAEC] text-[#9B0B23]", bar: "bg-[#C8102E]" }
    : receivedAt
      ? { box: "border-[#00B398]/35 bg-[#E6F8F4] text-[#006B5C]", bar: "bg-[#00B398]" }
      : { box: "border-[#FF6A13]/35 bg-[#FFF4EC] text-[#9A3412]", bar: "bg-[#FF6A13]" };

  const label = receivedAt
    ? isLate
      ? "รับช้ากว่ากำหนด"
      : "รับทันก่อนกำหนด"
    : isLate
      ? "เกินกำหนด"
      : "เหลือเวลา";

  return (
    <div className={`rounded-xl border px-3.5 py-2.5 ${tone.box}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[12px] font-black">
          <Clock className="h-4 w-4" />
          {label}
        </span>
        <span className="text-lg font-black tabular-nums">
          {formatDuration(remaining)}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white">
        <div className={`h-full ${tone.bar}`} style={{ width: `${used}%` }} />
      </div>
      <div className="mt-1.5 flex justify-between gap-3 text-[11px] font-bold tabular-nums opacity-80">
        <span>สั่ง {formatDateTime(start)}</span>
        <span>ต้องการ {formatDateTime(due)}</span>
      </div>
    </div>
  );
}
