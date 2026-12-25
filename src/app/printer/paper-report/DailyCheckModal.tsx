"use client";

import { Check, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export interface CheckItem {
  id: string;
  department: string;
  lotName: string;
  productName: string;
  targetQty: number;
  sheetsNeeded: number;
  totalPrinted: number;
  wasteQty: number;
}

interface Props {
  ordersByPaperType: Record<string, CheckItem[]>;
  onClose: () => void;
}

const PREFIX = "paper-daily-check:";

// ถ้ายอดถูกแก้ไข ลายเซ็นยอดจะเปลี่ยน รายการนั้นจึงต้องเช็คใหม่
const signature = (o: CheckItem) =>
  `${o.targetQty}|${o.sheetsNeeded}|${o.totalPrinted}|${o.wasteQty}`;

export default function DailyCheckModal({ ordersByPaperType, onClose }: Props) {
  const [storageKey] = useState(
    () =>
      PREFIX +
      new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }),
  );
  const [checked, setChecked] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || "{}");
    } catch {
      return {};
    }
  });
  const [onlyPending, setOnlyPending] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    try {
      // ล้างผลเช็คของวันก่อนๆ
      Object.keys(localStorage)
        .filter((k) => k.startsWith(PREFIX) && k !== storageKey)
        .forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(storageKey, JSON.stringify(checked));
    } catch {
      // เก็บไม่ได้ก็ยังเช็คได้จนกว่าจะปิดหน้าต่าง
    }
  }, [checked, storageKey]);

  const isChecked = (o: CheckItem) => checked[o.id] === signature(o);

  const toggle = (o: CheckItem) =>
    setChecked((prev) => {
      const next = { ...prev };
      if (next[o.id] === signature(o)) delete next[o.id];
      else next[o.id] = signature(o);
      return next;
    });

  const all = Object.values(ordersByPaperType).flat();
  const done = all.filter(isChecked).length;
  const keyword = searchQuery.trim().toLowerCase();

  const visibleEntries = Object.entries(ordersByPaperType)
    .map(([paperType, orders]) => {
      const visible = orders.filter((o) => {
        if (onlyPending && isChecked(o)) return false;
        if (keyword && !o.productName.toLowerCase().includes(keyword)) {
          return false;
        }
        return true;
      });
      return [paperType, visible] as const;
    })
    .filter(([, visible]) => visible.length > 0);

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-[#00263A]/35 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="เช็คยอดพิมพ์ประจำวัน"
        className="flex h-[100dvh] sm:h-[90dvh] w-full max-w-4xl flex-col overflow-hidden sm:rounded-2xl bg-white shadow-2xl"
      >
        <div className="border-b border-[#D9E1E2] px-4 py-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[16px] font-bold text-[#00263A]">
              เช็คยอดพิมพ์ประจำวัน
            </h3>
            <button onClick={onClose} aria-label="ปิด" className="p-1">
              <X className="h-5 w-5 text-[#5F6B70]" />
            </button>
          </div>
          <p className="mt-1 text-[13px] text-[#5F6B70]">
            เช็คแล้ว {done} จาก {all.length} รายการ
          </p>
          <div className="mt-2 h-2 rounded-full bg-[#F0F3F4]">
            <div
              className="h-2 rounded-full bg-[#00B398]"
              style={{ width: `${all.length ? (done / all.length) * 100 : 0}%` }}
            />
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5F6B70]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อสินค้า..."
              className="w-full rounded-lg border border-[#D9E1E2] bg-[#F8FAFB] py-2 pl-9 pr-9 text-[13px] text-[#101820] placeholder-[#5F6B70] focus:border-[#0057B8] focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="ล้างคำค้นหา"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#5F6B70] hover:text-[#101820]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="mt-2 flex justify-between text-[12px]">
            <label className="flex items-center gap-1.5 text-[#101820]">
              <input
                type="checkbox"
                checked={onlyPending}
                onChange={(e) => setOnlyPending(e.target.checked)}
              />
              แสดงเฉพาะที่ยังไม่เช็ค
            </label>
            <button
              onClick={() => setChecked({})}
              className="font-semibold text-[#C8102E]"
            >
              ล้างการเช็ค
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {all.length === 0 ? (
            <p className="p-8 text-center text-[13px] text-[#5F6B70]">
              วันนี้ยังไม่มีรายการพิมพ์
            </p>
          ) : visibleEntries.length === 0 ? (
            <p className="p-8 text-center text-[13px] text-[#5F6B70]">
              ไม่พบรายการที่ตรงกับเงื่อนไขการค้นหา
            </p>
          ) : (
            visibleEntries.map(([paperType, visible]) => (
              <section key={paperType}>
                <h4 className="sticky top-0 bg-[#EAF3FC] px-4 py-2 text-[13px] font-bold text-[#0057B8]">
                  {paperType}
                </h4>
                {visible.map((o) => {
                  const ok = isChecked(o);
                  return (
                    <div
                      key={o.id}
                      className={`flex items-center gap-3 border-b border-[#F0F3F4] px-4 py-3 ${ok ? "bg-[#E6F8F4]" : ""}`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-bold text-[#101820]">
                          {o.lotName}{" "}
                          <span className="font-normal text-[#5F6B70]">
                            {o.department}
                          </span>
                        </p>
                        <p className="text-[12px] text-[#5F6B70]">
                          {o.productName}
                        </p>
                        <p className="mt-1 text-[12px] text-[#101820]">
                          A3{" "}
                          <b className="text-[#0057B8]">
                            {o.sheetsNeeded.toLocaleString()} แผ่น
                          </b>
                        </p>
                      </div>
                      <button
                        onClick={() => toggle(o)}
                        aria-pressed={ok}
                        className={`flex min-h-11 shrink-0 items-center gap-1 rounded-lg border px-3 text-[13px] font-bold ${ok ? "border-[#00B398] bg-[#00B398] text-white" : "border-[#D9E1E2] bg-white text-[#00263A]"}`}
                      >
                        {ok && <Check className="h-4 w-4" />}
                        {ok ? "เช็คแล้ว" : "เช็ค"}
                      </button>
                    </div>
                  );
                })}
              </section>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}