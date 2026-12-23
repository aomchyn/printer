"use client";

import { supabase } from "@/lib/supabase";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getWasteReasonLabel } from "../constants/wasteReasons";

const WASTE_KPI_TARGET = 1; // อัตราสูญเสีย KPI ต้องน้อยกว่า 1%
const SHORT_MONTHS = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];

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

  const monthlyTrend = useMemo(() => {
    return SHORT_MONTHS.map((label, m) => {
      const inMonth = rows.filter(
        (r) => new Date(r.created_at).getMonth() === m,
      );
      const totalA3 = inMonth.reduce((s, r) => s + (r.total_a3 || 0), 0);
      const kpiWasteA3 = inMonth
        .filter((r) => r.waste_a3_is_kpi)
        .reduce((s, r) => s + (r.waste_a3 || 0), 0);
      const hasData = totalA3 > 0;
      const pct = hasData ? Number(((kpiWasteA3 / totalA3) * 100).toFixed(2)) : 0;

      return {
        monthIndex: m,
        label,
        totalA3,
        kpiWasteA3,
        hasData,
        pct,
        passed: pct < WASTE_KPI_TARGET,
      };
    });
  }, [rows]);

  const maxPct = useMemo(() => {
    const highest = Math.max(...monthlyTrend.map((d) => d.pct), WASTE_KPI_TARGET);
    return Math.ceil((highest + 0.3) * 2) / 2;
  }, [monthlyTrend]);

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

          {/* ── กราฟ 12 เดือน ── */}
          <div className="mt-6 pt-5 border-t border-[#D9E1E2]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-[#00263A]">
                อัตราสูญเสีย KPI รายเดือน ปี {year}
              </h3>
              <div className="flex items-center gap-3 text-xs text-[#5F6B70]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#008C78]" />
                  ผ่านเป้า (&lt;{WASTE_KPI_TARGET}%)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#C8102E]" />
                  หลุดเป้า (&ge;{WASTE_KPI_TARGET}%)
                </span>
              </div>
            </div>

            <ResponsiveContainer width="100%" height={250}>
              <BarChart
                data={monthlyTrend}
                margin={{ top: 24, right: 16, left: -8, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#D9E1E2"
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#5F6B70", fontSize: 12 }}
                />
                <YAxis
                  domain={[0, maxPct]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#5F6B70", fontSize: 12 }}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  cursor={{ fill: "#F5F7F8" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0].payload as (typeof monthlyTrend)[number];
                    if (!d.hasData) {
                      return (
                        <div className="rounded-lg border border-[#D9E1E2] bg-white px-3 py-2 text-xs shadow-md">
                          <div className="font-bold text-[#00263A]">
                            {d.label} {year}
                          </div>
                          <div className="text-[#8A9498]">ไม่มีข้อมูล</div>
                        </div>
                      );
                    }
                    return (
                      <div className="rounded-lg border border-[#D9E1E2] bg-white px-3 py-2 text-xs shadow-md space-y-1">
                        <div className="font-bold text-[#00263A]">
                          {d.label} {year}
                        </div>
                        <div
                          className={`font-bold ${d.passed ? "text-[#008C78]" : "text-[#C8102E]"}`}
                        >
                          {d.pct.toFixed(2)}% ({d.passed ? "ผ่านเป้า ✅" : "หลุดเป้า ❌"})
                        </div>
                        <div className="text-[#5F6B70]">
                          เสีย (นับ KPI): {d.kpiWasteA3.toLocaleString()} /{" "}
                          {d.totalA3.toLocaleString()} ใบ
                        </div>
                      </div>
                    );
                  }}
                />
                <ReferenceLine
                  y={WASTE_KPI_TARGET}
                  stroke="#C8102E"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `เป้า ${WASTE_KPI_TARGET}%`,
                    position: "insideTopRight",
                    fill: "#C8102E",
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                />
                <Bar dataKey="pct" radius={[6, 6, 0, 0]} maxBarSize={36}>
                  {monthlyTrend.map((entry) => (
                    <Cell
                      key={entry.label}
                      fill={
                        !entry.hasData
                          ? "#D9E1E2"
                          : entry.passed
                            ? "#008C78"
                            : "#C8102E"
                      }
                      stroke={entry.monthIndex === month ? "#0057B8" : "none"}
                      strokeWidth={entry.monthIndex === month ? 2 : 0}
                    />
                  ))}
                  <LabelList
                    dataKey="pct"
                    position="top"
                    formatter={(v: unknown) => {
                      const num = Number(v);
                      return num > 0 ? `${num.toFixed(1)}%` : "";
                    }}
                    style={{ fill: "#5F6B70", fontSize: 11, fontWeight: 700 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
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