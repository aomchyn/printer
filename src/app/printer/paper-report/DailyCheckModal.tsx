"use client";

import { Check, X } from "lucide-react";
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
          {all.length === 0 && (
            <p className="p-8 text-center text-[13px] text-[#5F6B70]">
              วันนี้ยังไม่มีรายการพิมพ์
            </p>
          )}
          {Object.entries(ordersByPaperType).map(([paperType, orders]) => {
            const visible = orders.filter((o) => !onlyPending || !isChecked(o));
            if (visible.length === 0) return null;
            return (
              <section key={paperType}>
                <h4 className="sticky top-0 bg-[#EAF3FC] px-4 py-2 text-[13px] font-bold text-[#0057B8]">
                  {paperType}
                </h4>
                {visible.map((o) => {
                  const good = o.totalPrinted - o.wasteQty;
                  const short = o.targetQty - good;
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
                          สั่ง {o.targetQty.toLocaleString()} / ได้ดี{" "}
                          {good.toLocaleString()} ชิ้น{" "}
                          {o.targetQty === 0 ? (
                            <b className="text-[#5F6B70]">ไม่ระบุยอดสั่ง</b>
                          ) : short > 0 ? (
                            <b className="text-[#C8102E]">
                              ขาด {short.toLocaleString()}
                            </b>
                          ) : (
                            <b className="text-[#008C78]">
                              ครบ{short < 0 && ` เกิน ${(-short).toLocaleString()}`}
                            </b>
                          )}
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
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
