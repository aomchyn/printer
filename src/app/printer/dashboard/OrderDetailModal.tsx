"use client";

import { formatProductDate } from "@/lib/productPrinting";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileQuestion,
  Printer,
  UserCircle,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { OrderInterface } from "./page";

interface OrderDetailModalProps {
  order: OrderInterface;
  printText: string | null;
  formatDescription: string | null;
  printState?: "invalid_config" | "not_configured" | "incomplete" | "unavailable" | "ready";
  isAdmin?: boolean;
  onClose: () => void;
}

function formatThaiDateTimeFromISO(isoString?: string | null): string {
  if (!isoString) return "ไม่ระบุ";
  try {
    const hasTimezone =
      isoString.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(isoString);
    const normalized = hasTimezone ? isoString : isoString + "+07:00";
    const date = new Date(normalized);
    if (isNaN(date.getTime())) return isoString;
    const thaiDate = date.toLocaleDateString("th-TH", {
      timeZone: "Asia/Bangkok",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const thaiTime = date.toLocaleTimeString("th-TH", {
      timeZone: "Asia/Bangkok",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return `${thaiDate}, ${thaiTime}`;
  } catch {
    return isoString;
  }
}

function DualDate({ dateString }: { dateString: string }) {
  if (!dateString) return <span>-</span>;
  try {
    const thaiDate = formatProductDate(dateString, {
      pattern: "DD/MM/YYYY",
      calendar: "buddhist",
    });
    const gregorianDate = formatProductDate(dateString, {
      pattern: "DD/MM/YYYY",
      calendar: "gregorian",
    });
    return (
      <>
        {thaiDate}
        <br />
        <span className="text-base opacity-75">{gregorianDate}</span>
      </>
    );
  } catch {
    return <span>{dateString}</span>;
  }
}

export default function OrderDetailModal({
  order,
  printText,
  formatDescription,
  printState = printText ? "ready" : "not_configured",
  isAdmin = false,
  onClose,
}: OrderDetailModalProps) {
  const [copiedLot, setCopiedLot] = useState(false);
  const [copiedPrint, setCopiedPrint] = useState(false);

  // กด Esc เพื่อปิด
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const copyText = async (text: string, type: "lot" | "print") => {
    await navigator.clipboard.writeText(text);
    if (type === "lot") {
      setCopiedLot(true);
      setTimeout(() => setCopiedLot(false), 2000);
    } else {
      setCopiedPrint(true);
      setTimeout(() => setCopiedPrint(false), 2000);
    }
  };

  // สีแถบซ้ายและ Header ตามสถานะเดียวกับการ์ดหน้า Dashboard
  let borderLeftCls = "border-l-[6px] border-l-[#7C3AED]";
  let headerBgCls = "bg-[#F7F3FF] border-b border-[#7C3AED]/20";
  if (order.is_cancelled) {
    borderLeftCls = "border-l-[6px] border-l-[#C8102E]";
    headerBgCls = "bg-[#FCEAEC] border-b border-[#C8102E]/15";
  } else if (order.is_verified) {
    borderLeftCls = "border-l-[6px] border-l-[#00B398]";
    headerBgCls = "bg-[#E6F8F4] border-b border-[#00B398]/15";
  } else if (order.is_no_file) {
    borderLeftCls = "border-l-[6px] border-l-[#FF6A13]";
    headerBgCls = "bg-[#FFF0E7] border-b border-[#FF6A13]/15";
  } else if (order.is_printed) {
    borderLeftCls = "border-l-[6px] border-l-[#0057B8]";
    headerBgCls = "bg-[#EAF3FC] border-b border-[#0057B8]/20";
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ${borderLeftCls}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header เหมือนการ์ด */}
        <div className={`relative px-7 py-6 ${headerBgCls}`}>
          <button
            type="button"
            onClick={onClose}
            className="absolute right-5 top-5 flex h-10 w-10 items-center justify-center rounded-full bg-white/80 text-slate-600 shadow-sm transition hover:bg-white hover:text-[#C8102E]"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="mb-3 flex flex-wrap items-center gap-2 pr-12">
            <span className="rounded-lg border border-[#0057B8]/15 bg-[#EAF3FC] px-3 py-1 font-mono text-sm font-black tracking-wider text-[#0057B8]">
              {order.product_id}
            </span>
            {order.order_type && (
              <span
                className={`rounded-full border px-3 py-1 text-sm font-bold shadow-sm ${
                  order.is_cancelled
                    ? "border-[#C8102E]/20 bg-[#FCEAEC] text-[#9B0B23]"
                    : order.order_type === "พิมพ์ฉลาก"
                      ? "border-[#00AEC7]/25 bg-[#E5F8FB] text-[#007C8F]"
                      : "border-[#0057B8]/20 bg-[#EAF3FC] text-[#0057B8]"
                }`}
              >
                {order.order_type === "พิมพ์ฉลาก" ? "🖨️ พิมพ์ฉลาก" : "🔖 ปั๊มถุง"}
              </span>
            )}
            {order.is_urgent && !order.is_cancelled && (
              <span className="rounded-full bg-[#C8102E] px-3 py-1 text-xs font-black uppercase tracking-wider text-white shadow-sm">
                🚨 งานด่วน
              </span>
            )}
          </div>

          <h2 className="pr-10 text-2xl font-black leading-snug text-[#00263A] md:text-3xl">
            {order.product_name}
          </h2>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="rounded-lg border border-[#0057B8]/15 bg-[#EAF3FC] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#0057B8]">
              LOT NO.
            </span>
            <span className="text-2xl font-black tracking-wide text-[#00263A] md:text-3xl">
              {order.lot_number}
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={() => void copyText(order.lot_number, "lot")}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#0057B8]/15 bg-white text-[#0057B8] transition hover:bg-[#EAF3FC]"
                title="คัดลอกเลขลอต"
              >
                {copiedLot ? (
                  <Check className="h-5 w-5 text-[#00B398]" />
                ) : (
                  <Copy className="h-5 w-5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Body เหมือนการ์ด แต่ขยายขนาดตัวอักษร */}
        <div className="flex-1 space-y-5 overflow-y-auto p-7 text-base md:text-lg">
          <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
            <span className="text-sm font-bold uppercase tracking-wider text-[#5F6B70]">
              เวลาสั่ง (Order Time):
            </span>
            <span className="font-bold text-slate-800 sm:text-right">
              {formatThaiDateTimeFromISO(order.created_at)}
            </span>
          </div>

          <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
            <span className="text-sm font-bold uppercase tracking-wider text-[#5F6B70]">
              ผู้สั่ง (Created By):
            </span>
            <span className="flex items-center gap-2 font-bold text-slate-800 sm:justify-end">
              <UserCircle className="h-5 w-5 text-slate-400" />
              {order.created_by || "-"}
              <span className="text-sm font-bold text-slate-400">
                (
                {order.created_by_department
                  ? order.created_by_department.split(" ")[0]
                  : "ไม่ระบุ"}
                )
              </span>
            </span>
          </div>

          <div className="border-t border-slate-100" />

          <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-start">
            <span className="text-sm font-bold uppercase tracking-wider text-[#5F6B70]">
              วันที่ผลิต (Mfg Date):
            </span>
            <span className="text-xl font-black text-slate-800 sm:text-right">
              <DualDate dateString={order.production_date} />
            </span>
          </div>

          <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-start">
            <span className="text-sm font-bold uppercase tracking-wider text-[#5F6B70]">
              วันหมดอายุ (Exp Date):
            </span>
            <span className="text-xl font-black text-[#C8102E] sm:text-right">
              <DualDate dateString={order.expiry_date} />
            </span>
          </div>

          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
            <span className="text-sm font-bold uppercase tracking-wider text-[#5F6B70]">
              รูปแบบการพิมพ์ (Print Format):
            </span>
            <div className="sm:text-right">
              {printState === "invalid_config" ? (
                <span className="font-bold text-[#C8102E]">
                  รูปแบบการพิมพ์ที่บันทึกไว้ไม่ถูกต้อง
                </span>
              ) : printState === "not_configured" ? (
                <span className="font-bold text-slate-500">ยังไม่ได้กำหนด</span>
              ) : (
                <div className="space-y-1">
                  {formatDescription && (
                    <div className="whitespace-pre-line text-sm text-slate-500">
                      {formatDescription}
                    </div>
                  )}
                  {printState === "ready" && printText ? (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <div className="whitespace-pre-wrap rounded-xl bg-slate-100 px-3 py-1.5 text-2xl font-black tabular-nums text-[#101820]">
                        {printText}
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void copyText(printText, "print")}
                          className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#0057B8]/20 text-[#0057B8] transition hover:bg-[#EAF3FC]"
                          title="คัดลอกข้อความสำหรับพิมพ์"
                        >
                          {copiedPrint ? (
                            <Check className="h-5 w-5 text-[#00B398]" />
                          ) : (
                            <Copy className="h-5 w-5" />
                          )}
                        </button>
                      )}
                    </div>
                  ) : printState === "incomplete" ? (
                    <span className="font-semibold text-[#A88700]">
                      กรุณากรอก LOT เพื่อดูข้อความสำหรับพิมพ์
                    </span>
                  ) : (
                    <span className="font-semibold text-[#C8102E]">
                      ไม่สามารถสร้างข้อความสำหรับพิมพ์ได้
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="border-t border-slate-100" />

          <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
            <span className="text-sm font-bold uppercase tracking-wider text-[#5F6B70]">
              อายุผลิตภัณฑ์ (Shelf Life):
            </span>
            <span className="text-xl font-black text-[#0057B8]">
              {order.product_exp} เดือน
            </span>
          </div>

          <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
            <span className="text-sm font-bold uppercase tracking-wider text-[#5F6B70]">
              จำนวน (Quantity):
            </span>
            <span className="text-4xl font-black text-[#00263A]">
              {order.quantity.toLocaleString()}
            </span>
          </div>

          {order.notes && order.notes !== "-" && (
            <div className="rounded-2xl border border-[#F1C400]/30 bg-[#FFF8D6] p-4 text-base text-[#6E5B00]">
              <span className="mb-1 block font-bold text-[#5A4A00]">
                📝 หมายเหตุ:
              </span>
              {order.notes}
            </div>
          )}

          {order.image_url && (
            <div className="flex justify-center rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <img
                src={order.image_url}
                alt={`ตัวอย่างฉลาก ${order.lot_number}`}
                className="max-h-80 w-full cursor-pointer rounded-xl object-contain"
                onClick={() => window.open(order.image_url || "", "_blank")}
              />
            </div>
          )}
        </div>

        {/* Footer สถานะเหมือนการ์ด */}
        <div
          className={`px-6 py-4 text-center text-base font-bold tracking-wide ${
            order.is_cancelled
              ? "bg-[#C8102E] text-white"
              : order.is_verified
                ? "bg-[#00B398] text-[#003B32]"
                : order.is_no_file
                  ? "bg-[#FF6A13] text-[#4A1E00]"
                  : order.is_printed
                    ? "bg-[#0057B8] text-white"
                    : "border-t border-[#D9E1E2] bg-[#F0F3F4] text-[#5F6B70]"
          }`}
        >
          {order.is_cancelled ? (
            <span className="inline-flex items-center gap-2">
              <X className="h-5 w-5" /> คำสั่งพิมพ์นี้ถูกยกเลิกแล้ว
            </span>
          ) : order.is_verified ? (
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5" /> ตรวจสอบแล้วโดย{" "}
              {order.verified_by || "-"}
            </span>
          ) : order.is_no_file ? (
            <span className="inline-flex items-center gap-2">
              <FileQuestion className="h-5 w-5" /> แจ้งเตือน: ไม่มีไฟล์ฉลาก
            </span>
          ) : order.is_printed ? (
            <span className="inline-flex items-center gap-2">
              <Printer className="h-5 w-5" /> พิมพ์ฉลากแล้ว รอตัดชิ้นงาน
            </span>
          ) : (
            <span className="inline-flex items-center gap-2">
              <Clock className="h-5 w-5" /> กำลังรอการจัดทำชิ้นงาน
            </span>
          )}
        </div>
      </div>
    </div>
  );
}