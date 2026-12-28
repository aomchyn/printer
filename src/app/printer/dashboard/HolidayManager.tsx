"use client";

import { supabase } from "@/lib/supabase";
import { CalendarDays, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import Swal from "sweetalert2";

type Holiday = { holiday_date: string; name: string };

const AppSwal = Swal.mixin({
  confirmButtonColor: "#0057B8",
  cancelButtonColor: "#75787B",
  confirmButtonText: "รับทราบ",
});

const thaiDate = (value: string) => {
  const [y, m, d] = value.split("-");
  if (!y || !m || !d) return value;
  const dateObj = new Date(`${value}T00:00:00+07:00`);
  if (isNaN(dateObj.getTime())) return `${d}/${m}/${y}`;
  return dateObj.toLocaleDateString("th-TH", {
    timeZone: "Asia/Bangkok",
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

export default function HolidayManager({
  onChanged,
}: {
  onChanged?: () => void;
}) {
  const [list, setList] = useState<Holiday[]>([]);
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const fail = (title: string, text = "กรุณาลองใหม่อีกครั้ง") =>
    AppSwal.fire({ icon: "error", title, text });

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("company_holidays")
      .select("holiday_date, name")
      .order("holiday_date", { ascending: false });
    if (error) {
      fail("โหลดวันหยุดไม่สำเร็จ");
    } else {
      setList((data || []) as Holiday[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || !name.trim()) return;
    setSaving(true);
    const { error } = await supabase
      .from("company_holidays")
      .insert({ holiday_date: date, name: name.trim() });
    setSaving(false);
    if (error) {
      return fail(
        "เพิ่มไม่สำเร็จ",
        error.code === "23505" ? "มีวันที่นี้อยู่แล้ว" : undefined,
      );
    }
    setDate("");
    setName("");
    await load();
    onChanged?.();

    AppSwal.fire({
      toast: true,
      position: "top-end",
      icon: "success",
      title: "เพิ่มวันหยุดเรียบร้อย",
      showConfirmButton: false,
      timer: 2000,
    });
  };

  const edit = async (holiday: Holiday) => {
    const escapedName = holiday.name
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    const { value, isConfirmed } = await AppSwal.fire({
      title: "แก้ไขวันหยุด",
      html: `
        <div style="text-align:left;display:flex;flex-direction:column;gap:12px;">
          <div>
            <label for="edit-holiday-date" style="display:block;font-size:12px;font-weight:700;color:#64748B;margin-bottom:4px;">วันที่หยุด</label>
            <input
              id="edit-holiday-date"
              type="date"
              value="${holiday.holiday_date}"
              style="box-sizing:border-box;width:100%;min-height:44px;padding:0 12px;border:1px solid #E2E8F0;border-radius:12px;font-size:14px;font-weight:600;color:#101820;background:#fff;cursor:pointer;"
            />
          </div>
          <div>
            <label for="edit-holiday-name" style="display:block;font-size:12px;font-weight:700;color:#64748B;margin-bottom:4px;">ชื่อวันหยุด</label>
            <input
              id="edit-holiday-name"
              type="text"
              value="${escapedName}"
              placeholder="เช่น วันขึ้นปีใหม่, วันสงกรานต์"
              style="box-sizing:border-box;width:100%;min-height:44px;padding:0 12px;border:1px solid #E2E8F0;border-radius:12px;font-size:14px;font-weight:500;color:#101820;background:#fff;"
            />
          </div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: "บันทึกการแก้ไข",
      cancelButtonText: "ยกเลิก",
      focusConfirm: false,
      didOpen: () => {
        const dateEl = document.getElementById(
          "edit-holiday-date",
        ) as HTMLInputElement | null;
        if (dateEl) {
          // บังคับห้ามพิมพ์เอง เลือกได้เฉพาะจากปฏิทินเท่านั้น
          dateEl.addEventListener("keydown", (e) => e.preventDefault());
          dateEl.addEventListener("paste", (e) => e.preventDefault());
          dateEl.addEventListener("click", () => dateEl.showPicker?.());
        }
      },
      preConfirm: () => {
        const newDate = (
          document.getElementById("edit-holiday-date") as HTMLInputElement
        ).value;
        const newName = (
          document.getElementById("edit-holiday-name") as HTMLInputElement
        ).value.trim();

        if (!newDate || !newName) {
          Swal.showValidationMessage("กรุณาระบุทั้งวันที่และชื่อวันหยุด");
          return false;
        }
        return { holiday_date: newDate, name: newName };
      },
    });

    if (!isConfirmed || !value) return;

    if (
      value.holiday_date === holiday.holiday_date &&
      value.name === holiday.name
    ) {
      return;
    }

    const { error } = await supabase
      .from("company_holidays")
      .update({ holiday_date: value.holiday_date, name: value.name })
      .eq("holiday_date", holiday.holiday_date);

    if (error) {
      return fail(
        "แก้ไขไม่สำเร็จ",
        error.code === "23505" ? "มีวันที่นี้อยู่แล้ว" : undefined,
      );
    }

    await load();
    onChanged?.();

    AppSwal.fire({
      toast: true,
      position: "top-end",
      icon: "success",
      title: "แก้ไขวันหยุดเรียบร้อย",
      showConfirmButton: false,
      timer: 2000,
    });
  };

  const remove = async (holiday: Holiday) => {
    const result = await AppSwal.fire({
      icon: "warning",
      title: "ลบวันหยุด?",
      text: `${thaiDate(holiday.holiday_date)} — ${holiday.name}`,
      showCancelButton: true,
      confirmButtonText: "ลบ",
      cancelButtonText: "ยกเลิก",
      confirmButtonColor: "#C8102E",
    });
    if (!result.isConfirmed) return;
    const { error } = await supabase
      .from("company_holidays")
      .delete()
      .eq("holiday_date", holiday.holiday_date);
    if (error) return fail("ลบไม่สำเร็จ");
    await load();
    onChanged?.();
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-br from-[#00263A] via-[#003B56] to-[#0057B8] px-6 py-5 text-white">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 border border-white/15">
              <CalendarDays className="h-5 w-5 text-[#BFEFF5]" />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight">
                วันหยุดบริษัท
              </h2>
              <p className="text-xs text-white/75 font-medium">
                ใช้สำหรับข้ามวันหยุดในการคำนวณเวลานับถอยหลังงานพิมพ์ฉลาก
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-[#BFEFF5] border border-white/10">
            {list.length} วัน
          </span>
        </div>
      </div>

      {/* Form เพิ่มวันหยุด */}
      <form
        onSubmit={add}
        className="p-5 border-b border-slate-100 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-3 items-end"
      >
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            วันที่หยุด
          </label>
          <input
            type="date"
            aria-label="วันที่หยุด"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            onKeyDown={(e) => e.preventDefault()}
            onPaste={(e) => e.preventDefault()}
            onClick={(e) => e.currentTarget.showPicker?.()}
            className="w-full min-h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-[#101820] cursor-pointer focus:outline-none focus:border-[#0057B8] focus:ring-4 focus:ring-[#0057B8]/10"
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            ชื่อวันหยุด
          </label>
          <input
            type="text"
            aria-label="ชื่อวันหยุด"
            required
            placeholder="เช่น วันขึ้นปีใหม่, วันสงกรานต์"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full min-h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-[#101820] focus:outline-none focus:border-[#0057B8] focus:ring-4 focus:ring-[#0057B8]/10"
          />
        </div>
        <button
          type="submit"
          disabled={saving || !date || !name.trim()}
          className="min-h-11 px-5 rounded-xl bg-[#0057B8] hover:bg-[#004A9F] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          {saving ? "กำลังบันทึก..." : "เพิ่มวันหยุด"}
        </button>
      </form>

      {/* List วันหยุด */}
      <div className="p-5">
        {loading ? (
          <div className="py-10 text-center text-sm text-slate-400">
            กำลังโหลดรายการวันหยุด...
          </div>
        ) : list.length === 0 ? (
          <div className="py-10 text-center">
            <CalendarDays className="h-10 w-10 mx-auto text-slate-300 mb-2" />
            <p className="text-sm font-bold text-slate-500">
              ยังไม่มีวันหยุดบริษัทในระบบ
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {list.map((h) => (
              <li
                key={h.holiday_date}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 hover:border-[#00AEC7]/50 hover:shadow-sm transition-all"
              >
                <div className="min-w-0">
                  <div className="text-sm font-black text-[#00263A]">
                    {thaiDate(h.holiday_date)}
                  </div>
                  <div className="text-xs font-medium text-slate-500 break-words mt-0.5">
                    {h.name}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void edit(h)}
                    aria-label={`แก้ไข ${h.name}`}
                    title={`แก้ไข ${h.name}`}
                    className="h-9 w-9 rounded-xl text-[#0057B8] hover:bg-[#EAF3FC] flex items-center justify-center transition-colors"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(h)}
                    aria-label={`ลบ ${h.name}`}
                    title={`ลบ ${h.name}`}
                    className="h-9 w-9 rounded-xl text-[#C8102E] hover:bg-[#FCEAEC] flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}