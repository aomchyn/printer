"use client";

import { currentBangkokMonth } from "@/lib/specialMonthlyPaper";
import { supabase } from "@/lib/supabase";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Swal from "sweetalert2";

const TARGET_PCT = 98;
const MONTHS_TH = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];

const day = (d: Date) =>
  d.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
const th = (s: string) => s.split("-").reverse().join("/");

function dueDate(ordered: string, holidays: Set<string>) {
  const d = new Date(`${ordered}T00:00:00Z`);
  for (let n = 0; n < 3; ) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0 && !holidays.has(d.toISOString().slice(0, 10))) n++;
  }
  return d.toISOString().slice(0, 10);
}

export default function MintKpiPanel({
  revision = 0,
  selectedMonth,
  readOnly = false,
}: {
  revision?: number;
  selectedMonth?: string;
  readOnly?: boolean;
}) {
  const [jobs, setJobs] = useState<any[]>([]);
  const [holidays, setHolidays] = useState<Set<string> | null>(null);
  const [internalMonth, setInternalMonth] = useState(currentBangkokMonth());
  const [error, setError] = useState("");

  const month = selectedMonth ?? internalMonth;
  const year = month.slice(0, 4);
  const thaiYear = Number(year) + 543;

  const load = async () => {
    const [j, h] = await Promise.all([
      supabase.from("mint_kpi_jobs").select("*").order("ordered_date"),
      supabase.from("company_holidays").select("holiday_date"),
    ]);
    if (j.error || h.error) return setError("โหลด KPI คุณมิ้นท์ไม่สำเร็จ");
    setError("");
    setJobs(j.data);
    setHolidays(new Set(h.data.map((x) => x.holiday_date)));
  };

  useEffect(() => {
    void load();
  }, [revision]);

  const done = async (id: number) => {
    const ok = await Swal.fire({
      title: "ยืนยันว่างานเสร็จแล้ว?",
      showCancelButton: true,
      confirmButtonText: "ยืนยัน",
      cancelButtonText: "ยกเลิก",
      confirmButtonColor: "#008C78",
    });
    if (!ok.isConfirmed) return;
    const { error } = await supabase
      .from("mint_kpi_jobs")
      .update({ completed_at: new Date().toISOString() })
      .eq("paper_report_id", id);
    if (error) return void Swal.fire("บันทึกไม่สำเร็จ", error.message, "error");
    await load();
  };

  const rows = useMemo(() => {
    if (!holidays) return [];
    const today = day(new Date());
    return jobs.map((j) => {
      const due = dueDate(j.ordered_date, holidays);
      const end = j.completed_at ? day(new Date(j.completed_at)) : today;
      return { ...j, due, late: end > due };
    });
  }, [jobs, holidays]);

  const stats = useMemo(() => {
    const inMonth = rows.filter((r) => r.due.startsWith(month));
    const onTime = inMonth.filter((r) => r.completed_at && !r.late).length;
    const lateDone = inMonth.filter((r) => r.completed_at && r.late).length;
    const overdue = inMonth.filter((r) => !r.completed_at && r.late).length;
    const waiting = inMonth.filter((r) => !r.completed_at && !r.late).length;
    const counted = onTime + lateDone + overdue;
    const missed = lateDone + overdue;
    const pct = counted > 0 ? (onTime / counted) * 100 : null;
    const allowedMiss = Math.floor(counted * ((100 - TARGET_PCT) / 100));
    return { onTime, lateDone, overdue, waiting, counted, missed, allowedMiss, pct };
  }, [rows, month]);

  const monthlyChart = useMemo(() => {
    return MONTHS_TH.map((label, idx) => {
      const mKey = `${year}-${String(idx + 1).padStart(2, "0")}`;
      const inM = rows.filter((r) => r.due.startsWith(mKey));
      const counted = inM.filter((r) => r.completed_at || r.late);
      const passed = counted.filter((r) => !r.late).length;
      const pct =
        counted.length > 0 ? Math.floor((passed / counted.length) * 1000) / 10 : 0;
      return {
        month: label,
        pct,
        hasData: counted.length > 0,
        passed,
        total: counted.length,
      };
    });
  }, [rows, year]);

  if (error) return <p className="text-sm text-red-700">{error}</p>;
  if (!holidays) return null;

  const list = rows.filter((r) => !r.completed_at || r.due.startsWith(month));

  return (
    <section className="rounded-xl border border-[#D9E1E2] bg-white p-5 space-y-5 shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-[16px]">📋</span>
          <h2 className="text-[15px] font-bold text-[#101820]">
            KPI งานคุณมิ้นท์ (ไม่ด่วน){" "}
            <span className="text-[#5F6B70] font-normal">(เป้า ≥{TARGET_PCT}%)</span>
          </h2>
        </div>
        {!selectedMonth && (
          <input
            type="month"
            value={internalMonth}
            onChange={(e) => setInternalMonth(e.target.value)}
            className="rounded-lg border border-[#D9E1E2] px-3 py-1.5 text-xs font-medium text-[#101820]"
          />
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-xl border border-[#D9E1E2] bg-[#F5F7F8]/60 p-3">
          <div className="text-[11px] font-bold text-[#5F6B70]">KPI (เป้า ≥{TARGET_PCT}%)</div>
          <div className={`mt-1 text-xl font-black ${stats.pct === null ? "text-[#8A9498]" : stats.pct >= TARGET_PCT ? "text-[#008C78]" : "text-[#C8102E]"}`}>
            {stats.pct === null ? "-" : `${(Math.floor(stats.pct * 10) / 10).toFixed(1)}% ${stats.pct >= TARGET_PCT ? "✅" : "❌"}`}
          </div>
        </div>
        <div className="rounded-xl border border-[#D9E1E2] bg-[#F5F7F8]/60 p-3">
          <div className="text-[11px] font-bold text-[#5F6B70]">ในเป้า</div>
          <div className="mt-1 text-xl font-black text-[#101820]">{stats.onTime}</div>
        </div>
        <div className="rounded-xl border border-[#D9E1E2] bg-[#F5F7F8]/60 p-3">
          <div className="text-[11px] font-bold text-[#5F6B70]">เสร็จช้า</div>
          <div className={`mt-1 text-xl font-black ${stats.lateDone > 0 ? "text-[#C8102E]" : "text-[#101820]"}`}>{stats.lateDone}</div>
        </div>
        <div className="rounded-xl border border-[#D9E1E2] bg-[#F5F7F8]/60 p-3">
          <div className="text-[11px] font-bold text-[#5F6B70]">ค้างเลยกำหนด</div>
          <div className={`mt-1 text-xl font-black ${stats.overdue > 0 ? "text-[#C8102E]" : "text-[#101820]"}`}>{stats.overdue}</div>
        </div>
        <div className="rounded-xl border border-[#D9E1E2] bg-[#F5F7F8]/60 p-3">
          <div className="text-[11px] font-bold text-[#5F6B70]">ยังไม่ถึงกำหนด</div>
          <div className="mt-1 text-xl font-black text-[#101820]">{stats.waiting}</div>
        </div>
        <div className="rounded-xl border border-[#D9E1E2] bg-[#F5F7F8]/60 p-3">
          <div className="text-[11px] font-bold text-[#5F6B70]">หลุดแล้ว / หลุดได้</div>
          <div className="mt-1 text-xl font-black text-[#101820]">
            {stats.missed}/{stats.allowedMiss}
          </div>
        </div>
      </div>

      {/* Monthly Bar Chart */}
      <div className="rounded-xl border border-[#D9E1E2] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs">
          <span className="font-bold text-[#101820]">% ทันกำหนด รายเดือน ปี {thaiYear}</span>
          <div className="flex items-center gap-3 text-[11px] text-[#5F6B70]">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#00B398]" /> ผ่านเป้า (≥{TARGET_PCT}%)</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#C8102E]" /> หลุดเป้า (&lt;{TARGET_PCT}%)</span>
          </div>
        </div>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyChart} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#5F6B70" }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#5F6B70" }} unit="%" />
              <Tooltip
                formatter={(val: any, _name: any, item: any) =>
                  item.payload.hasData
                    ? [`${val}% (${item.payload.passed}/${item.payload.total})`, "ทันกำหนด"]
                    : ["ไม่มีข้อมูล", "ทันกำหนด"]
                }
              />
              <ReferenceLine
                y={TARGET_PCT}
                stroke="#C8102E"
                strokeDasharray="4 4"
                label={{ value: `${TARGET_PCT}%`, position: "right", fill: "#C8102E", fontSize: 11 }}
              />
              <Bar dataKey="pct" radius={[4, 4, 0, 0]} maxBarSize={36}>
                {monthlyChart.map((entry, idx) => (
                  <Cell
                    key={idx}
                    fill={!entry.hasData ? "#E2E8F0" : entry.pct >= TARGET_PCT ? "#00B398" : "#C8102E"}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Job List Table */}
      <div className="overflow-x-auto rounded-xl border border-[#D9E1E2]">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-[#F5F7F8] border-b border-[#D9E1E2] text-[#5F6B70]">
            <tr>
              <th className="px-4 py-2.5 font-bold">ล็อต / แผนก</th>
              <th className="px-4 py-2.5 font-bold text-center">วันที่สั่ง</th>
              <th className="px-4 py-2.5 font-bold text-center">วันที่ต้องการ</th>
              <th className="px-4 py-2.5 font-bold text-center">กำหนด KPI (3 วันทำการ)</th>
              <th className="px-4 py-2.5 font-bold text-right">
                {readOnly ? "สถานะ" : "สถานะ / จัดการ"}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F3F4]">
            {list.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-[#8A9498]">
                  ไม่มีรายการในเดือนนี้
                </td>
              </tr>
            ) : (
              list.map((r) => (
                <tr key={r.paper_report_id} className="hover:bg-[#F5F7F8]/50">
                  <td className="px-4 py-2.5">
                    <span className="font-bold text-[#101820]">ล็อต {r.lot_number}</span>
                    <span className="ml-1.5 text-[#5F6B70]">· {r.department}</span>
                  </td>
                  <td className="px-4 py-2.5 text-center text-[#5F6B70]">{th(r.ordered_date)}</td>
                  <td className="px-4 py-2.5 text-center text-[#5F6B70]">{th(r.requested_date)}</td>
                  <td className={`px-4 py-2.5 text-center font-bold ${r.late ? "text-[#C8102E]" : "text-[#101820]"}`}>
                    {th(r.due)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {r.completed_at ? (
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          r.late
                            ? "bg-[#FCEAEC] text-[#C8102E]"
                            : "bg-[#E6F8F4] text-[#008C78]"
                        }`}
                      >
                        {r.late ? "เสร็จช้า" : "ผ่าน"}
                      </span>
                    ) : readOnly ? (
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          r.late
                            ? "bg-[#FCEAEC] text-[#C8102E]"
                            : "bg-[#F0F3F4] text-[#5F6B70]"
                        }`}
                      >
                        {r.late ? "เลยกำหนด" : "รอดำเนินการ"}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => done(r.paper_report_id)}
                        className="rounded-lg bg-[#008C78] hover:bg-[#007564] px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
                      >
                        กดเมื่องานเสร็จ
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}