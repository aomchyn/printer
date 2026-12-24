"use client";

import { getLateReasonOption } from "@/lib/labelKpiReasons";
import { getEffectiveWorkingMs } from "@/lib/labelTimer";
import { supabase } from "@/lib/supabase";
import {
  CheckCircle2,
  Clock,
  Hourglass,
  ShieldOff,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const COUNTDOWN_START = Date.parse("2026-12-24T08:10:00+07:00");
const TARGET_PERCENT = 98;
const LIMIT_MS = 2 * 60 * 60 * 1000; // 2 ชั่วโมง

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

interface LabelOrderRow {
  id: number;
  lot_number: string;
  product_name: string;
  created_by_department: string | null;
  created_at: string;
  received_at: string | null;
  no_file_started_at?: string | null;
  no_file_paused_ms?: number | null;
  order_type: string | null;
  is_cancelled: boolean | null;
  kpi_late_reason?: string | null;
  kpi_late_note?: string | null;
  kpi_excluded?: boolean | null;
}

export default function LabelKpiCard({
  year,
  month,
}: {
  year: number;
  month: number;
}) {
  const [yearRows, setYearRows] = useState<LabelOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [holidays, setHolidays] = useState<Set<string>>(new Set());

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const start = new Date(Date.UTC(year, 0, 1, -7, 0, 0)).toISOString();
      const end = new Date(Date.UTC(year + 1, 0, 1, -7, 0, 0)).toISOString();
      const { data: hData } = await supabase
        .from("company_holidays")
        .select("holiday_date");
      if (hData) {
        setHolidays(new Set(hData.map((h) => h.holiday_date)));
      }
      let allRows: LabelOrderRow[] = [];
      let from = 0;
      const pageSize = 1000;
      let hasMore = true;

      while (hasMore) {
        const { data, error } = await supabase
          .from("orders")
          .select(
            "id, lot_number, product_name, created_by_department, created_at, received_at, no_file_started_at, no_file_paused_ms, order_type, kpi_late_reason, kpi_late_note, kpi_excluded, is_cancelled",
          )
          .eq("is_deleted", false)
          .eq("is_cancelled", false)
          .eq("order_type", "พิมพ์ฉลาก")
          .gte("created_at", start)
          .lt("created_at", end)
          .order("created_at", { ascending: false })
          .range(from, from + pageSize - 1);

        if (error) {
          allRows = [];
          break;
        }
        if (data && data.length > 0) {
          allRows = [...allRows, ...(data as LabelOrderRow[])];
          from += pageSize;
          hasMore = data.length === pageSize;
        } else {
          hasMore = false;
        }
      }

      const filtered = allRows.filter(
        (o) =>
          Date.parse(o.created_at) >= COUNTDOWN_START &&
          /^(PD|QA)/i.test(o.created_by_department?.trim() ?? ""),
      );
      setYearRows(filtered);
      setLoading(false);
    };

    void load();
  }, [year]);

  const { stats, monthlyChartData, pieData, deptRows } = useMemo(() => {
    const now = Date.now();
    const getBkkMonth = (iso: string) =>
      Number(
        new Date(iso).toLocaleString("en-US", {
          timeZone: "Asia/Bangkok",
          month: "numeric",
        }),
      ) - 1;

    // 1. กราฟรายเดือน (ทั้งปี)
    const monthly = SHORT_MONTHS.map((label, m) => ({
      month: label,
      monthIndex: m,
      onTime: 0,
      late: 0,
      excluded: 0,
      overdueWaiting: 0,
      waiting: 0,
      totalCompleted: 0,
      kpiPercent: null as number | null,
    }));

    // 2. สรุปเฉพาะเดือนที่เลือก + แยกตามแผนก
    let onTime = 0;
    let late = 0;
    let excluded = 0;
    let overdueWaiting = 0;
    let waiting = 0;
    const missed: Array<
      LabelOrderRow & {
        elapsedMinutes: number;
        status: "late" | "overdue" | "excluded";
      }
    > = [];
    const deptMap = new Map<
      string,
      {
        dept: string;
        onTime: number;
        late: number;
        excluded: number;
        overdue: number;
        waiting: number;
      }
    >();

    for (const o of yearRows) {
      const mIdx = getBkkMonth(o.created_at);
      const isSelectedMonth = mIdx === month;
      const deptKey =
        o.created_by_department?.trim().split(" ")[0] || "ไม่ระบุ";

      if (isSelectedMonth && !deptMap.has(deptKey)) {
        deptMap.set(deptKey, {
          dept: deptKey,
          onTime: 0,
          late: 0,
          excluded: 0,
          overdue: 0,
          waiting: 0,
        });
      }
           const d = deptMap.get(deptKey);
      const elapsed = getEffectiveWorkingMs(o, holidays, now);

      // กรณียกเว้น KPI -> ให้นับรวมเป็นทันเวลา (ทำ KPI ได้)
      if (o.kpi_excluded) {
        if (monthly[mIdx]) monthly[mIdx].onTime++;
        if (isSelectedMonth) {
          onTime++;
          if (d) d.onTime++;
          // ถ้ายังอยากให้แสดงในตาราง "รายการที่เกิน 2 ชม." ด้านล่างไว้ดูประวัติ ก็คง push นี้ไว้ได้ครับ
          missed.push({
            ...o,
            elapsedMinutes: Math.round(elapsed / 60000),
            status: "excluded",
          });
        }
        continue;
      }

      if (o.received_at) {
        if (elapsed <= LIMIT_MS) {
          if (monthly[mIdx]) monthly[mIdx].onTime++;
          if (isSelectedMonth) {
            onTime++;
            if (d) d.onTime++;
          }
        } else {
          if (monthly[mIdx]) monthly[mIdx].late++;
          if (isSelectedMonth) {
            late++;
            if (d) d.late++;
            missed.push({
              ...o,
              elapsedMinutes: Math.round(elapsed / 60000),
              status: "late",
            });
          }
        }
      } else {
        if (elapsed > LIMIT_MS) {
          if (monthly[mIdx]) monthly[mIdx].overdueWaiting++;
          if (isSelectedMonth) {
            overdueWaiting++;
            if (d) d.overdue++;
            missed.push({
              ...o,
              elapsedMinutes: Math.round(elapsed / 60000),
              status: "overdue",
            });
          }
        } else {
          if (monthly[mIdx]) monthly[mIdx].waiting++;
          if (isSelectedMonth) {
            waiting++;
            if (d) d.waiting++;
          }
        }
      }
    }

    for (const m of monthly) {
      m.totalCompleted = m.onTime + m.late;
      m.kpiPercent =
        m.totalCompleted > 0
          ? Number(((m.onTime / m.totalCompleted) * 100).toFixed(1))
          : null;
    }

    const totalCompleted = onTime + late;
    const percent = totalCompleted > 0 ? (onTime / totalCompleted) * 100 : null;
    const passed = percent !== null ? percent >= TARGET_PERCENT : null;
    const allowedMiss = Math.floor(
      totalCompleted * ((100 - TARGET_PERCENT) / 100),
    );

    const pie = [
      { name: "ทันเวลา (≤2 ชม.)", value: onTime, color: "#00B398" },
      { name: "รับช้า (>2 ชม.)", value: late, color: "#C8102E" },
      { name: "ยกเว้น KPI", value: excluded, color: "#64748B" },
      {
        name: "เลย 2 ชม. (ยังไม่รับ)",
        value: overdueWaiting,
        color: "#FF6A13",
      },
      { name: "รอรับ (≤2 ชม.)", value: waiting, color: "#94A3B8" },
    ].filter((item) => item.value > 0);

    const depts = Array.from(deptMap.values()).sort((a, b) =>
      a.dept.localeCompare(b.dept),
    );

    return {
      stats: {
        onTime,
        late,
        excluded,
        overdueWaiting,
        waiting,
        totalCompleted,
        percent,
        passed,
        allowedMiss,
        missed,
      },
      monthlyChartData: monthly,
      pieData: pie,
      deptRows: depts,
    };
  }, [yearRows, month, holidays]);

  const fmtDuration = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h} ชม. ${m} นาที` : `${m} นาที`;
  };

  return (
    <section className="rounded-2xl border border-[#D9E1E2] bg-white p-5 shadow-sm space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-black text-[#00263A] flex items-center gap-2">
            <Clock className="h-5 w-5 text-[#0057B8]" />
            KPI รับฉลากภายใน 2 ชม. (PD / QA)
          </h2>
          <p className="text-xs text-[#5F6B70]">
            เป้าหมาย: QA กดรับฉลากไม่เกิน 2 ชม. อย่างน้อย {TARGET_PERCENT}%
          </p>
        </div>
        {stats.percent !== null && (
          <span
            className={`rounded-full px-3 py-1 text-xs font-black ${
              stats.passed
                ? "bg-[#E6F8F4] text-[#008C78] border border-[#00B398]/30"
                : "bg-[#FCEAEC] text-[#C8102E] border border-[#C8102E]/30"
            }`}
          >
            {stats.passed ? "✓ ผ่านเป้า" : "✗ ต่ำกว่าเป้า"} (≥ {TARGET_PERCENT}
            %)
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-400">
          กำลังโหลดข้อมูล...
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
            <div className="rounded-xl border border-[#D9E1E2] bg-[#F8FAFC] p-3">
              <div className="text-[11px] font-bold text-[#5F6B70]">
                อัตราผ่าน KPI
              </div>
              <div
                className={`mt-1 text-2xl font-black tabular-nums ${
                  stats.percent === null
                    ? "text-slate-400"
                    : stats.passed
                      ? "text-[#008C78]"
                      : "text-[#C8102E]"
                }`}
              >
                {stats.percent !== null ? `${stats.percent.toFixed(1)}%` : "-"}
              </div>
            </div>
            <div className="rounded-xl border border-[#00B398]/25 bg-[#E6F8F4] p-3">
              <div className="flex items-center gap-1 text-[11px] font-bold text-[#008C78]">
                <CheckCircle2 className="h-3.5 w-3.5" /> ทันเวลา (≤2 ชม.)
              </div>
              <div className="mt-1 text-2xl font-black text-[#003B32] tabular-nums">
                {stats.onTime}
              </div>
            </div>
            <div className="rounded-xl border border-[#C8102E]/25 bg-[#FCEAEC] p-3">
              <div className="flex items-center gap-1 text-[11px] font-bold text-[#C8102E]">
                <XCircle className="h-3.5 w-3.5" /> รับช้า (&gt;2 ชม.)
              </div>
              <div className="mt-1 text-2xl font-black text-[#9B0B23] tabular-nums">
                {stats.late}
              </div>
            </div>
            <div className="rounded-xl border border-slate-300 bg-slate-100 p-3">
              <div className="flex items-center gap-1 text-[11px] font-bold text-slate-600">
                <ShieldOff className="h-3.5 w-3.5" /> ยกเว้น KPI
              </div>
              <div className="mt-1 text-2xl font-black text-slate-700 tabular-nums">
                {stats.excluded}
              </div>
            </div>
            <div className="rounded-xl border border-[#FF6A13]/25 bg-[#FFF0E7] p-3">
              <div className="flex items-center gap-1 text-[11px] font-bold text-[#9A3412]">
                <Hourglass className="h-3.5 w-3.5" /> เลย 2 ชม. (ยังไม่รับ)
              </div>
              <div className="mt-1 text-2xl font-black text-[#9A3412] tabular-nums">
                {stats.overdueWaiting}
              </div>
            </div>
            <div className="rounded-xl border border-[#D9E1E2] bg-slate-50 p-3">
              <div className="text-[11px] font-bold text-slate-500">
                รอรับ (≤2 ชม.)
              </div>
              <div className="mt-1 text-2xl font-black text-slate-700 tabular-nums">
                {stats.waiting}
              </div>
            </div>
            <div className="rounded-xl border border-[#0057B8]/20 bg-[#EAF3FC] p-3">
              <div className="text-[11px] font-bold text-[#0057B8]">
                พลาด / โควต้าที่พลาดได้
              </div>
              <div className="mt-1 text-2xl font-black text-[#00263A] tabular-nums">
                {stats.late} / {stats.allowedMiss}
              </div>
            </div>
          </div>

          {/* Charts Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* 1. ComposedChart: อัตรา KPI รายเดือน เทียบเป้า 98% */}
            <div className="rounded-xl border border-[#D9E1E2] p-4 lg:col-span-2">
              <h3 className="mb-3 text-xs font-black uppercase tracking-wider text-[#00263A]">
                อัตรา KPI รับฉลากรายเดือน ปี {year} (เป้า ≥ {TARGET_PERCENT}%)
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(
                        val: number | string | ReadonlyArray<number | string> | undefined,
                      ) => {
                        const n = typeof val === "number" ? val : Number(val ?? 0);
                        return `${Number.isFinite(n) ? n : val ?? 0}%`;
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <ReferenceLine
                      y={TARGET_PERCENT}
                      stroke="#C8102E"
                      strokeDasharray="4 4"
                      label={{
                        value: `เป้า ${TARGET_PERCENT}%`,
                        position: "insideTopRight",
                        fill: "#C8102E",
                        fontSize: 10,
                      }}
                    />
                    <Bar
                      dataKey="kpiPercent"
                      name="KPI (%)"
                      fill="#0057B8"
                      radius={[4, 4, 0, 0]}
                    />
                    <Line
                      type="monotone"
                      dataKey="kpiPercent"
                      name="แนวโน้ม"
                      stroke="#00B398"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 2. PieChart: สัดส่วนเดือนที่เลือก */}
            <div className="rounded-xl border border-[#D9E1E2] p-4">
              <h3 className="mb-3 text-xs font-black uppercase tracking-wider text-[#00263A]">
                สัดส่วนสถานะ ({SHORT_MONTHS[month]} {year})
              </h3>
              <div className="h-64 w-full">
                {pieData.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-slate-400">
                    ไม่มีข้อมูลในเดือนนี้
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={45}
                        outerRadius={75}
                        paddingAngle={2}
                      >
                        {pieData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* 3. BarChart: จำนวนงานรายเดือน */}
            <div className="rounded-xl border border-[#D9E1E2] p-4 lg:col-span-3">
              <h3 className="mb-3 text-xs font-black uppercase tracking-wider text-[#00263A]">
                จำนวนงานพิมพ์ฉลากรายเดือน ปี {year}
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      dataKey="onTime"
                      name="ทันเวลา (≤2 ชม.)"
                      stackId="a"
                      fill="#00B398"
                    />
                    <Bar
                      dataKey="late"
                      name="รับช้า (>2 ชม.)"
                      stackId="a"
                      fill="#C8102E"
                    />
                    <Bar
                      dataKey="excluded"
                      name="ยกเว้น KPI"
                      stackId="a"
                      fill="#64748B"
                    />
                    <Bar
                      dataKey="overdueWaiting"
                      name="เลย 2 ชม. (ยังไม่รับ)"
                      stackId="a"
                      fill="#FF6A13"
                    />
                    <Bar
                      dataKey="waiting"
                      name="รอรับ (≤2 ชม.)"
                      stackId="a"
                      fill="#94A3B8"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Department Table */}
          {deptRows.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-[#00263A]">
                สรุปตามแผนก ({SHORT_MONTHS[month]} {year})
              </h3>
              <div className="overflow-x-auto rounded-xl border border-[#D9E1E2]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[#5F6B70]">
                    <tr>
                      <th className="px-3 py-2 font-bold">แผนก</th>
                      <th className="px-3 py-2 font-bold text-right">ทันเวลา</th>
                      <th className="px-3 py-2 font-bold text-right">รับช้า</th>
                      <th className="px-3 py-2 font-bold text-right">
                        ยกเว้น KPI
                      </th>
                      <th className="px-3 py-2 font-bold text-right">
                        เลยกำหนด
                      </th>
                      <th className="px-3 py-2 font-bold text-right">รอรับ</th>
                      <th className="px-3 py-2 font-bold text-right">
                        KPI (%)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {deptRows.map((d) => {
                      const done = d.onTime + d.late;
                      const pct = done > 0 ? (d.onTime / done) * 100 : null;
                      return (
                        <tr key={d.dept}>
                          <td className="px-3 py-2 font-bold text-[#00263A]">
                            {d.dept}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-[#008C78] tabular-nums">
                            {d.onTime}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-[#C8102E] tabular-nums">
                            {d.late}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-slate-600 tabular-nums">
                            {d.excluded}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-[#9A3412] tabular-nums">
                            {d.overdue}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-500 tabular-nums">
                            {d.waiting}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-black tabular-nums ${
                              pct === null
                                ? "text-slate-400"
                                : pct >= TARGET_PERCENT
                                  ? "text-[#008C78]"
                                  : "text-[#C8102E]"
                            }`}
                          >
                            {pct !== null ? `${pct.toFixed(1)}%` : "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Missed Jobs Table */}
          {stats.missed.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-[#C8102E]">
                รายการที่เกิน 2 ชม. ({stats.missed.length} รายการ)
              </h3>
              <div className="overflow-x-auto rounded-xl border border-[#D9E1E2]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[#5F6B70]">
                    <tr>
                      <th className="px-3 py-2 font-bold">ล็อต</th>
                      <th className="px-3 py-2 font-bold">สินค้า</th>
                      <th className="px-3 py-2 font-bold">แผนก</th>
                      <th className="px-3 py-2 font-bold">สถานะ</th>
                      <th className="px-3 py-2 font-bold">สาเหตุ</th>
                      <th className="px-3 py-2 font-bold text-right">
                        ใช้เวลา
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.missed.map((m) => {
                      const reasonOpt = getLateReasonOption(m.kpi_late_reason);
                      const reasonText =
                        reasonOpt?.label ?? m.kpi_late_reason ?? "-";
                      return (
                        <tr key={m.id}>
                          <td className="px-3 py-2 font-bold text-[#00263A] whitespace-nowrap">
                            {m.lot_number}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {m.product_name}
                          </td>
                          <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                            {m.created_by_department?.split(" ")[0] || "-"}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                m.status === "excluded"
                                  ? "bg-slate-200 text-slate-700"
                                  : m.status === "late"
                                    ? "bg-[#FCEAEC] text-[#C8102E]"
                                    : "bg-[#FFF0E7] text-[#9A3412]"
                              }`}
                            >
                              {m.status === "excluded"
                                ? "ยกเว้น KPI"
                                : m.status === "late"
                                  ? "รับช้า (นับ KPI)"
                                  : "ยังไม่รับ (เลยกำหนด)"}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            <div>{reasonText}</div>
                            {m.kpi_late_note && (
                              <div className="text-[10px] text-slate-400">
                                {m.kpi_late_note}
                              </div>
                            )}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-bold tabular-nums whitespace-nowrap ${
                              m.status === "excluded"
                                ? "text-slate-500"
                                : "text-[#C8102E]"
                            }`}
                          >
                            {fmtDuration(m.elapsedMinutes)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}