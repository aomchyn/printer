"use client";

import { supabase } from "@/lib/supabase";
import { useEffect, useMemo, useState } from "react";
import { getWasteReasonLabel } from "../constants/wasteReasons";

const WASTE_KPI_TARGET = 1; // อัตราสูญเสีย KPI ต้องน้อยกว่า 1%

interface WasteKpiRow {
  id: string;
  created_at: string;
  department: string | null;
  lot_number: string | null;
  total_a3: number;
  waste_a3: number;
  waste_a3_reason: string | null;
  waste_a3_remark: string | null;
  waste_a3_is_kpi: boolean;
}

export default function PaperWasteKpiCard({
  year,
  month,
}: {
  year: number;
  month: number;
}) {
  const [rows, setRows] = useState<WasteKpiRow[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    supabase
      .from("paper_waste_kpi_records")
      .select("*")
      .gte("created_at", new Date(year, 0, 1).toISOString())
      .lt("created_at", new Date(year + 1, 0, 1).toISOString())
      .then(({ data, error }) => {
        if (!active) return;
        setError(Boolean(error));
        setRows((data as WasteKpiRow[]) ?? []);
      });
    return () => {
      active = false;
    };
  }, [year]);

  const summary = useMemo(() => {
    const inMonth = rows.filter(
      (r) => new Date(r.created_at).getMonth() === month,
    );
    const totalA3 = inMonth.reduce((s, r) => s + (r.total_a3 || 0), 0);
    const totalWasteA3 = inMonth.reduce((s, r) => s + (r.waste_a3 || 0), 0);
    const kpiWasteA3 = inMonth
      .filter((r) => r.waste_a3_is_kpi)
      .reduce((s, r) => s + (r.waste_a3 || 0), 0);
    const nonKpiWasteA3 = totalWasteA3 - kpiWasteA3;
    const kpiPct = totalA3 > 0 ? (kpiWasteA3 / totalA3) * 100 : 0;

    // สรุปแยกตามสาเหตุ
    const byReason: Record<
      string,
      { label: string; qty: number; isKpi: boolean }
    > = {};
    inMonth.forEach((r) => {
      if ((r.waste_a3 || 0) <= 0) return;

      // 1. ถ้ามี waste_a3_reason ใช้ชื่อจาก constants
      // 2. ถ้าไม่มี (ข้อมูลเก่า) ดึงข้อความจาก waste_a3_remark มาแสดงเลย
      const label = r.waste_a3_reason
        ? getWasteReasonLabel(r.waste_a3_reason)
        : r.waste_a3_remark?.trim() || "ไม่ระบุสาเหตุ";

      const key = `${r.waste_a3_is_kpi ? "kpi" : "nonkpi"}:${label}`;
      if (!byReason[key]) {
        byReason[key] = { label, qty: 0, isKpi: r.waste_a3_is_kpi };
      }
      byReason[key].qty += r.waste_a3;
    });

    return {
      totalA3,
      totalWasteA3,
      kpiWasteA3,
      nonKpiWasteA3,
      kpiPct,
      passed: kpiPct < WASTE_KPI_TARGET,
      byReason: Object.values(byReason).sort((a, b) => b.qty - a.qty),
    };
  }, [rows, month]);

  return (
    <section className="bg-white border border-[#D9E1E2] rounded-2xl p-6 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-base font-black text-[#00263A]">
          📉 KPI อัตราสูญเสียกระดาษ A3 (เป้า &lt; {WASTE_KPI_TARGET}%)
        </h2>
      </div>

      {error ? (
        <p className="text-sm text-[#C8102E]">
          โหลดข้อมูล KPI กระดาษเสียไม่สำเร็จ
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="rounded-xl bg-[#F0F3F4] p-3">
              <div className="text-xs text-[#5F6B70]">
                อัตราเสีย KPI (&lt;1%)
              </div>
              <div
                className={`text-2xl font-black ${summary.passed ? "text-[#008C78]" : "text-[#C8102E]"}`}
              >
                {summary.totalA3 > 0 ? `${summary.kpiPct.toFixed(2)}%` : "-"}{" "}
                {summary.totalA3 > 0 && (summary.passed ? "✅" : "❌")}
              </div>
            </div>
            <div className="rounded-xl bg-[#F0F3F4] p-3">
              <div className="text-xs text-[#5F6B70]">A3 ใช้ทั้งหมด (ใบ)</div>
              <div className="text-2xl font-black text-[#00263A]">
                {summary.totalA3.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-[#F0F3F4] p-3">
              <div className="text-xs text-[#5F6B70]">A3 เสียรวม (ใบ)</div>
              <div className="text-2xl font-black text-[#00263A]">
                {summary.totalWasteA3.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-[#FCEAEC] p-3">
              <div className="text-xs text-[#C8102E]">A3 เสีย (นับ KPI)</div>
              <div className="text-2xl font-black text-[#C8102E]">
                {summary.kpiWasteA3.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-[#E6F8F4] p-3">
              <div className="text-xs text-[#008C78]">A3 เสีย (ไม่นับ KPI)</div>
              <div className="text-2xl font-black text-[#008C78]">
                {summary.nonKpiWasteA3.toLocaleString()}
              </div>
            </div>
          </div>

          {summary.byReason.length > 0 && (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-sm whitespace-nowrap">
                <thead className="text-left text-[#8A9498]">
                  <tr>
                    <th className="py-1.5">สาเหตุกระดาษเสีย</th>
                    <th className="text-center">ประเภท</th>
                    <th className="text-right">จำนวน (ใบ)</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.byReason.map((d) => (
                    <tr
                      key={`${d.isKpi ? "kpi" : "nonkpi"}-${d.label}`}
                      className="border-t border-[#D9E1E2]"
                    >
                      <td className="py-1.5 pr-3">{d.label}</td>
                      <td className="text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                            d.isKpi
                              ? "bg-[#FCEAEC] text-[#C8102E]"
                              : "bg-[#E6F8F4] text-[#008C78]"
                          }`}
                        >
                          {d.isKpi ? "นับ KPI" : "ไม่นับ KPI"}
                        </span>
                      </td>
                      <td className="text-right font-bold">
                        {d.qty.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
