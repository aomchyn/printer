"use client";

import { supabase } from "@/lib/supabase";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchKpiRows } from "./fetchKpiRows";

import { getLateReasonOption } from "@/lib/labelKpiReasons";

interface ReceiveInfo {
  id: number;
  received_at: string | null;
  received_by: string | null;
  kpi_late_reason: string | null;
  kpi_late_note: string | null;
}

const TARGET = 95; // ผ่านเมื่อได้ตั้งแต่ค่านี้ (หลุดได้ไม่เกิน 5%)
const BOX = "bg-white border border-[#D9E1E2] rounded-2xl p-6";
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

const isMissed = (j: Job) =>
  !j.kpi_excluded && // สาเหตุไม่นับ KPI ให้ถือว่าผ่าน
  (j.completed_at
    ? Date.parse(j.completed_at) > Date.parse(j.due_at)
    : Date.parse(j.due_at) < Date.now());

    const isLateOrOverdue = (j: Job) =>
  j.completed_at
    ? Date.parse(j.completed_at) > Date.parse(j.due_at)
    : Date.parse(j.due_at) < Date.now();

function summarize(list: Job[]) {
  const onTime = list.filter((j) => j.completed_at && !isMissed(j)).length;
  const missed = list.filter(isMissed);
  const late = missed.filter((j) => j.completed_at).length;
  const counted = onTime + missed.length;
  const pct = counted ? (onTime / counted) * 100 : null;
  return {
    onTime,
    missed,
    late,
    overdue: missed.length - late,
    pct,
    waiting: list.length - counted,
  };
}

interface Job {
  source: "dashboard" | "paper_report";
  job_id: string;
  lot_number: string | null;
  product_id: string | null;
  due_at: string;
  completed_at: string | null;
  department: string | null;
  kpi_excluded: boolean;
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("th-TH", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Bangkok",
  });

export default function UrgentKpiCard({
  year,
  month,
}: {
  year: number;
  month: number;
}) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [received, setReceived] = useState<Record<string, ReceiveInfo>>({});
interface LateInfo {
  kpi_late_reason: string | null;
  kpi_late_note: string | null;
}

const [paperLateInfo, setPaperLateInfo] = useState<Record<string, LateInfo>>({});

useEffect(() => {
  let active = true;
  const dashboardIds = jobs
    .filter((j) => j.source === "dashboard")
    .map((j) => j.job_id);
  const paperIds = jobs
    .filter((j) => j.source === "paper_report")
    .map((j) => j.job_id);

  const load = async () => {
    const found: Record<string, ReceiveInfo> = {};
    for (let i = 0; i < dashboardIds.length; i += 200) {
      const { data, error } = await supabase
        .from("orders")
        .select("id, received_at, received_by, kpi_late_reason, kpi_late_note")
        .in("id", dashboardIds.slice(i, i + 200));
      if (error) {
        console.error(error);
        return;
      }
      for (const o of data ?? []) found[String(o.id)] = o;
    }

    const foundPaper: Record<string, LateInfo> = {};
    for (let i = 0; i < paperIds.length; i += 200) {
      const { data, error } = await supabase
        .from("paper_reports")
        .select("id, kpi_late_reason, kpi_late_note")
        .in("id", paperIds.slice(i, i + 200));
      if (error) {
        console.error(error);
        return;
      }
      for (const p of data ?? []) {
        foundPaper[String(p.id)] = {
          kpi_late_reason: p.kpi_late_reason,
          kpi_late_note: p.kpi_late_note,
        };
      }
    }

    if (active) {
      setReceived(found);
      setPaperLateInfo(foundPaper);
    }
  };
  void load();
  return () => {
    active = false;
  };
}, [jobs]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const rows = await fetchKpiRows<Job>("urgent_kpi_jobs", year);
      if (!active) return;
      setError(false);
      setJobs(rows);

      // ดึงชื่อสินค้าจากรหัส แบ่งทีละ 200 กัน URL ยาวเกินและติดเพดานแถว
      const ids = [...new Set(rows.map((j) => j.product_id).filter(Boolean))];
      const found: Record<string, string> = {};
      for (let i = 0; i < ids.length; i += 200) {
        const { data: products } = await supabase
          .from("fgcode")
          .select("id, name")
          .in("id", ids.slice(i, i + 200));
        if (!active) return;
        for (const p of products ?? []) found[p.id] = p.name;
      }
      setNames(found);
    };
    load().catch(() => {
      if (!active) return;
      setError(true);
      setJobs([]);
    });
    return () => {
      active = false;
    };
  }, [year]);

  const inMonth = (j: Job, m: number) => new Date(j.due_at).getMonth() === m;
  const current = summarize(jobs.filter((j) => inMonth(j, month)));
  const { missed, pct } = current;
  const lateList = jobs.filter((j) => inMonth(j, month) && isLateOrOverdue(j));

  const monthlyTrend = SHORT_MONTHS.map((label, m) => {
    const r = summarize(jobs.filter((j) => inMonth(j, m)));
    const hasData = r.pct !== null;
    const pctVal = hasData ? Math.floor(r.pct! * 10) / 10 : 0;
    return {
      monthIndex: m,
      label,
      onTime: r.onTime,
      missedCount: r.missed.length,
      totalCounted: r.onTime + r.missed.length,
      hasData,
      pct: pctVal,
      passed: hasData && pctVal >= TARGET,
    };
  });

  const dept = (j: Job) => j.department?.trim() || "ไม่ระบุหน่วยงาน";
  const departments = [...new Set(jobs.map(dept))]
    .map((name) => {
      const all = jobs.filter((j) => dept(j) === name);
      const inSelected = all.filter((j) => inMonth(j, month));
      return {
        name,
        yearTotal: all.length,
        total: inSelected.length,
        ...summarize(inSelected),
      };
    })
    .sort((a, b) => b.total - a.total || b.yearTotal - a.yearTotal);

  const pie = [
    { name: "ในเป้า", value: current.onTime, color: "#0057B8" },
    { name: "เสร็จช้า", value: current.late, color: "#FF6A13" },
    { name: "ค้างเลยกำหนด", value: current.overdue, color: "#C8102E" },
  ].filter((p) => p.value > 0);

  const cards = [
    [
      "KPI (เป้า ≥95%)",
      pct === null
        ? "-"
        : `${(Math.floor(pct * 10) / 10).toFixed(1)}% ${pct >= TARGET ? "✅" : "❌"}`,
    ],
    ["ในเป้า", current.onTime],
    ["เสร็จช้า", current.late],
    ["ค้างเลยกำหนด", current.overdue],
    ["ยังไม่ถึงกำหนด", current.waiting],
    [
      "หลุดแล้ว / หลุดได้",
      `${missed.length} / ${Math.floor(((current.onTime + missed.length) * (100 - TARGET)) / 100)}`,
    ],
  ];

  return (
    <section className="bg-white border border-[#D9E1E2] rounded-2xl p-6 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-base font-black text-[#00263A]">
          🚨 KPI งานด่วน (ตามเดือนกำหนดเสร็จ)
        </h2>
      </div>
      {error ? (
        <p className="text-sm text-[#C8102E]">โหลด KPI งานด่วนไม่สำเร็จ</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            {cards.map(([label, value]) => (
              <div key={label} className="rounded-xl bg-[#F0F3F4] p-3">
                <div className="text-xs text-[#5F6B70]">{label}</div>
                <div className="text-2xl font-black text-[#00263A]">
                  {value}
                </div>
              </div>
            ))}
          </div>

          {/* ── กราฟ 12 เดือน (% ทันกำหนด แบบเดียวกับ PaperWasteKpiCard) ── */}
          <div className="mt-6 pt-5 border-t border-[#D9E1E2]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-[#00263A]">
                % ทันกำหนด รายเดือน ปี {year + 543}
              </h3>
              <div className="flex items-center gap-3 text-xs text-[#5F6B70]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#008C78]" />
                  ผ่านเป้า (&ge;{TARGET}%)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#C8102E]" />
                  หลุดเป้า (&lt;{TARGET}%)
                </span>
              </div>
            </div>

            <ResponsiveContainer width="100%" height={260}>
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
                  domain={[0, 100]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#5F6B70", fontSize: 12 }}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  cursor={{ fill: "#F5F7F8" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0]
                      .payload as (typeof monthlyTrend)[number];
                    if (!d.hasData) {
                      return (
                        <div className="rounded-lg border border-[#D9E1E2] bg-white px-3 py-2 text-xs shadow-md">
                          <div className="font-bold text-[#00263A]">
                            {d.label} {year + 543}
                          </div>
                          <div className="text-[#8A9498]">ไม่มีข้อมูล</div>
                        </div>
                      );
                    }
                    return (
                      <div className="rounded-lg border border-[#D9E1E2] bg-white px-3 py-2 text-xs shadow-md space-y-1">
                        <div className="font-bold text-[#00263A]">
                          {d.label} {year + 543}
                        </div>
                        <div
                          className={`font-bold ${d.passed ? "text-[#008C78]" : "text-[#C8102E]"}`}
                        >
                          {d.pct.toFixed(1)}% (
                          {d.passed ? "ผ่านเป้า ✅" : "หลุดเป้า ❌"})
                        </div>
                        <div className="text-[#5F6B70]">
                          ในเป้า: {d.onTime} | หลุดเป้า: {d.missedCount} (รวม{" "}
                          {d.totalCounted} งาน)
                        </div>
                      </div>
                    );
                  }}
                />
                <ReferenceLine
                  y={TARGET}
                  stroke="#C8102E"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `เป้า ${TARGET}%`,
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

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
            <div className={BOX}>
              <h3 className="text-sm font-black text-[#00263A] mb-4">
                จำนวนงาน ในเป้า / หลุดเป้า ม.ค.–ธ.ค. {year + 543}
              </h3>
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={monthlyTrend}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#D9E1E2"
                  />
                  <XAxis
                    dataKey="label"
                    interval={0}
                    fontSize={11}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip />
                  <Legend iconType="circle" />
                  <Bar
                    dataKey="onTime"
                    name="ในเป้า"
                    fill="#0057B8"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="missedCount"
                    name="หลุดเป้า"
                    fill="#C8102E"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
            {pie.length > 0 && (
              <div className={BOX}>
                <h3 className="text-sm font-black text-[#00263A] mb-4">
                  สัดส่วนสถานะ เดือนที่เลือก
                </h3>
                <ResponsiveContainer width="100%" height={260}>
                  <PieChart>
                    <Pie
                      data={pie}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={60}
                      outerRadius={90}
                    >
                      {pie.map((p) => (
                        <Cell key={p.name} fill={p.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend iconType="circle" />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className={`${BOX} mt-6 overflow-x-auto`}>
            <h3 className="text-sm font-black text-[#00263A] mb-3">
              งานด่วนแยกหน่วยงาน
            </h3>
            {departments.length === 0 ? (
              <p className="text-sm text-[#8A9498]">ยังไม่มีงานด่วนในปีนี้</p>
            ) : (
              <table className="w-full text-sm whitespace-nowrap">
                <thead className="text-[#8A9498]">
                  <tr>
                    <th className="text-left">หน่วยงาน</th>
                    <th>ด่วนเดือนนี้</th>
                    <th>ในเป้า</th>
                    <th>เสร็จช้า</th>
                    <th>ค้างเลยกำหนด</th>
                    <th>ยังไม่ถึงกำหนด</th>
                    <th>% ทันกำหนด</th>
                    <th>ด่วนทั้งปี</th>
                  </tr>
                </thead>
                <tbody className="text-center">
                  {departments.map((d) => (
                    <tr key={d.name} className="border-t border-[#D9E1E2]">
                      <td className="py-1.5 pr-3 text-left font-bold">
                        {d.name}
                      </td>
                      <td>{d.total}</td>
                      <td>{d.onTime}</td>
                      <td>{d.late}</td>
                      <td>{d.overdue}</td>
                      <td>{d.waiting}</td>
                      <td>
                        {d.pct === null
                          ? "-"
                          : `${Math.floor(d.pct * 10) / 10}%`}
                      </td>
                      <td>{d.yearTotal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

{lateList.length > 0 && (
  <div className="overflow-x-auto mt-4">
    <h3 className="text-sm font-black text-[#00263A] mb-2">
      รายละเอียดงานด่วนที่เลยกำหนด ({lateList.length} งาน)
    </h3>
    <table className="w-full text-sm whitespace-nowrap">
      <thead className="text-left text-[#8A9498]">
        <tr>
          <th>หน่วยงาน</th>
          <th>Lot</th>
          <th>สินค้า</th>
          <th>สถานะ KPI</th>
          <th>กำหนด</th>
          <th>เสร็จเมื่อ</th>
          <th className="pl-3">รับเมื่อ</th>
          <th className="pl-3">รับโดย</th>
          <th className="pl-3">สาเหตุ</th>
        </tr>
      </thead>
      <tbody>
        {lateList.map((j) => {
          const r = j.source === "dashboard" ? received[j.job_id] : undefined;
          const lateReason =
            j.source === "dashboard"
              ? r?.kpi_late_reason
              : paperLateInfo[j.job_id]?.kpi_late_reason;
          const lateNote =
            j.source === "dashboard"
              ? r?.kpi_late_note
              : paperLateInfo[j.job_id]?.kpi_late_note;

          return (
            <tr
              key={`${j.source}-${j.job_id}`}
              className="border-t border-[#D9E1E2]"
            >
              <td className="py-1.5 pr-3">{dept(j)}</td>
              <td className="pr-3">{j.lot_number}</td>
              <td className="pr-3">
                {names[j.product_id ?? ""] || j.product_id}
              </td>
              <td className="pr-3">
                {j.kpi_excluded ? (
                  <span className="inline-block rounded-full bg-[#F0F3F4] px-2 py-0.5 text-xs font-bold text-[#5F6B70]">
                    ไม่นับ KPI
                  </span>
                ) : (
                  <span className="inline-block rounded-full bg-[#FCEAEC] px-2 py-0.5 text-xs font-bold text-[#C8102E]">
                    หลุด KPI
                  </span>
                )}
              </td>
              <td className="pr-3">{fmt(j.due_at)}</td>
              <td className="text-[#C8102E]">
                {j.completed_at ? fmt(j.completed_at) : "ยังไม่เสร็จ"}
              </td>
              <td className="pl-3">
                {r?.received_at ? fmt(r.received_at) : r ? "ยังไม่รับ" : "-"}
              </td>
              <td className="pl-3">{r?.received_by || "-"}</td>
              <td className="pl-3">
                {getLateReasonOption(lateReason)?.label ?? lateReason ?? "-"}
                {lateNote && (
                  <div className="text-xs text-[#8A9498]">{lateNote}</div>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
)}
        </>
      )}
    </section>
  );
}