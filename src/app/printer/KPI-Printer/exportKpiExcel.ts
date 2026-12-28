import { getEffectiveWorkingMs } from "@/lib/labelTimer";
import { supabase } from "@/lib/supabase";
import ExcelJS from "exceljs";
import { fetchKpiRows } from "./fetchKpiRows";
import { fetchManualKpiRows } from "./fetchManualKpiRows";

const URGENT_TARGET = 95; // ผ่านเมื่อ >= 95%
const WASTE_TARGET = 1; // ผ่านเมื่อ < 1%
const LABEL_TARGET = 98; // ผ่านเมื่อ >= 98%
const MINT_TARGET = 98; // ผ่านเมื่อ >= 98%
const COUNTDOWN_START = Date.parse("2026-12-24T08:10:00+07:00");
const LIMIT_MS = 2 * 60 * 60 * 1000; // 2 ชั่วโมง

const MONTHS = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
];

type Urgent = {
  due_at: string;
  completed_at: string | null;
  kpi_excluded: boolean;
};
type Waste = {
  created_at: string;
  total_a3: number;
  waste_a3: number;
  waste_a3_is_kpi: boolean;
};
type LabelOrder = {
  id: number;
  created_at: string;
  received_at: string | null;
  no_file_started_at?: string | null;
  no_file_paused_ms?: number | null;
  created_by_department: string | null;
  is_urgent?: boolean | null;
  kpi_excluded?: boolean | null;
};
type MintJob = {
  ordered_date: string;
  completed_at: string | null;
};

const toBkkDay = (d: Date) =>
  d.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });

function mintDueDate(ordered: string, holidays: Set<string>) {
  const d = new Date(`${ordered}T00:00:00Z`);
  for (let n = 0; n < 3; ) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0 && !holidays.has(d.toISOString().slice(0, 10))) n++;
  }
  return d.toISOString().slice(0, 10);
}

async function fetchHolidays(): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("company_holidays")
    .select("holiday_date");
  if (error || !data) return new Set();
  return new Set(data.map((h) => h.holiday_date));
}

async function fetchLabelOrders(year: number): Promise<LabelOrder[]> {
  const start = new Date(Date.UTC(year, 0, 1, -7, 0, 0)).toISOString();
  const end = new Date(Date.UTC(year + 1, 0, 1, -7, 0, 0)).toISOString();
  let allRows: LabelOrder[] = [];
  let from = 0;
  const pageSize = 1000;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await supabase
      .from("orders")
      .select(
        "id, created_at, received_at, no_file_started_at, no_file_paused_ms, created_by_department, is_urgent, kpi_excluded",
      )
      .eq("is_deleted", false)
      .eq("is_cancelled", false)
      .eq("order_type", "พิมพ์ฉลาก")
      .gte("created_at", start)
      .lt("created_at", end)
      .range(from, from + pageSize - 1);

    if (error) throw error;
    if (data && data.length > 0) {
      allRows = [...allRows, ...(data as LabelOrder[])];
      from += pageSize;
      hasMore = data.length === pageSize;
    } else {
      hasMore = false;
    }
  }

  return allRows.filter(
    (o) =>
      Date.parse(o.created_at) >= COUNTDOWN_START &&
      !o.is_urgent &&
      /^(PD|QA)/i.test(o.created_by_department?.trim() ?? ""),
  );
}

export async function exportKpiExcel(year: number) {
  const [urgent, waste, labelOrders, holidays, mintRes] = await Promise.all([
    fetchKpiRows<Urgent>("urgent_kpi_jobs", year),
    fetchKpiRows<Waste>("paper_waste_kpi_records", year),
    fetchLabelOrders(year),
    fetchHolidays(),
    supabase.from("mint_kpi_jobs").select("ordered_date, completed_at"),
  ]);
  if (mintRes.error) throw mintRes.error;
  const allLabels = [...labelOrders, ...(await fetchManualKpiRows(year))];
  const mintJobs = (mintRes.data ?? []) as MintJob[];
  const today = toBkkDay(new Date());

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`KPI ${year}`, {
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
    },
  });

  // A-F (งานด่วน), G-J (กระดาษเสีย), K-O (รับฉลาก 2 ชม.), P-T (งานคุณมิ้นท์ ไม่ด่วน)
  ws.columns = [
    16, 12, 10, 12, 12, 16,
    14, 14, 12, 16,
    12, 10, 14, 12, 16,
    12, 10, 14, 12, 16,
  ].map((width) => ({ width }));

  ws.addRow([`สรุป KPI ประจำปี ${year}`]).font = { bold: true, size: 16 };
  ws.mergeCells("A1:T1");
  ws.addRow([
    "เดือน",
    `งานด่วน (เป้า ≥ ${URGENT_TARGET}%)`,
    "",
    "",
    "",
    "",
    `กระดาษเสีย KPI (เป้า < ${WASTE_TARGET}%)`,
    "",
    "",
    "",
    `รับฉลากภายใน 2 ชม. PD/QA (เป้า ≥ ${LABEL_TARGET}%)`,
    "",
    "",
    "",
    "",
    `งานคุณมิ้นท์ (ไม่ด่วน) (เป้า ≥ ${MINT_TARGET}%)`,
  ]);
  ws.addRow([
    "",
    "ทันเวลา",
    "หลุด",
    "ยังไม่ครบกำหนด",
    "% ทันเวลา",
    "ผล",
    "A3 ใช้ทั้งหมด",
    "A3 เสีย KPI",
    "% เสีย",
    "ผล",
    "ทันเวลา",
    "รับช้า",
    "ยังไม่ครบกำหนด",
    "% ทันเวลา",
    "ผล",
    "ทันเวลา",
    "หลุด",
    "ยังไม่ถึงกำหนด",
    "% ทันเวลา",
    "ผล",
  ]);
  ["A2:A3", "B2:F2", "G2:J2", "K2:O2", "P2:T2"].forEach((range) =>
    ws.mergeCells(range),
  );

  const now = new Date();
  const getBkkMonth = (iso: string) =>
    Number(
      new Date(iso).toLocaleString("en-US", {
        timeZone: "Asia/Bangkok",
        month: "numeric",
      }),
    ) - 1;

  const count = {
    urgentPass: 0,
    urgentFail: 0,
    wastePass: 0,
    wasteFail: 0,
    labelPass: 0,
    labelFail: 0,
    mintPass: 0,
    mintFail: 0,
  };

  MONTHS.forEach((name, m) => {
    // 1. งานด่วน
    const jobs = urgent.filter((j) => new Date(j.due_at).getMonth() === m);
    const isMissed = (j: Urgent) =>
      !j.kpi_excluded &&
      (j.completed_at
        ? Date.parse(j.completed_at) > Date.parse(j.due_at)
        : Date.parse(j.due_at) < now.getTime());
    const missed = jobs.filter(isMissed).length;
    const onTime = jobs.filter((j) => j.completed_at && !isMissed(j)).length;
    const counted = onTime + missed;
    const urgentPct = counted
      ? Math.floor((onTime / counted) * 1000) / 10
      : null;

    // 2. กระดาษเสีย
    const records = waste.filter(
      (r) => new Date(r.created_at).getMonth() === m,
    );
    const totalA3 = records.reduce((s, r) => s + (r.total_a3 || 0), 0);
    const kpiA3 = records
      .filter((r) => r.waste_a3_is_kpi)
      .reduce((s, r) => s + (r.waste_a3 || 0), 0);
    const wastePct =
      totalA3 > 0 ? Number(((kpiA3 / totalA3) * 100).toFixed(2)) : null;

    // 3. รับฉลากภายใน 2 ชม. (PD/QA) — หักเวลารอไฟล์แล้ว
    const lOrders = allLabels.filter((o) => getBkkMonth(o.created_at) === m);
    const labelOnTime = lOrders.filter(
      (o) =>
        o.received_at &&
        (o.kpi_excluded ||
          getEffectiveWorkingMs(o, holidays, now.getTime()) <= LIMIT_MS),
    ).length;
    const labelLate = lOrders.filter(
      (o) =>
        !(o.received_at && o.kpi_excluded) &&
        getEffectiveWorkingMs(o, holidays, now.getTime()) > LIMIT_MS,
    ).length;
    const labelCounted = labelOnTime + labelLate;
    const labelPct = labelCounted
      ? Number(((labelOnTime / labelCounted) * 100).toFixed(1))
      : null;

    // 4. งานคุณมิ้นท์ (ไม่ด่วน)
    const mKey = `${year}-${String(m + 1).padStart(2, "0")}`;
    const mJobs = mintJobs
      .map((j) => {
        const due = mintDueDate(j.ordered_date, holidays);
        const end = j.completed_at ? toBkkDay(new Date(j.completed_at)) : today;
        return { ...j, due, late: end > due };
      })
      .filter((j) => j.due.startsWith(mKey));
    const mintOnTime = mJobs.filter((j) => j.completed_at && !j.late).length;
    const mintMissed = mJobs.filter(
      (j) => (j.completed_at && j.late) || (!j.completed_at && j.late),
    ).length;
    const mintCounted = mintOnTime + mintMissed;
    const mintPct = mintCounted
      ? Math.floor((mintOnTime / mintCounted) * 1000) / 10
      : null;

    const current = year === now.getFullYear() && m === now.getMonth();
    const result = (pct: number | null, passed: boolean) =>
      pct === null
        ? "ไม่มีข้อมูล"
        : `${passed ? "ผ่าน" : "หลุดเป้า"}${current ? " (ยังไม่จบเดือน)" : ""}`;

    const urgentOk = urgentPct !== null && urgentPct >= URGENT_TARGET;
    const wasteOk = wastePct !== null && wastePct < WASTE_TARGET;
    const labelOk = labelPct !== null && labelPct >= LABEL_TARGET;
    const mintOk = mintPct !== null && mintPct >= MINT_TARGET;

    if (urgentPct !== null) count[urgentOk ? "urgentPass" : "urgentFail"]++;
    if (wastePct !== null) count[wasteOk ? "wastePass" : "wasteFail"]++;
    if (labelPct !== null) count[labelOk ? "labelPass" : "labelFail"]++;
    if (mintPct !== null) count[mintOk ? "mintPass" : "mintFail"]++;

    const row = ws.addRow([
      name,
      onTime,
      missed,
      jobs.length - counted,
      urgentPct === null ? "-" : urgentPct / 100,
      result(urgentPct, urgentOk),
      totalA3,
      kpiA3,
      wastePct === null ? "-" : wastePct / 100,
      result(wastePct, wasteOk),
      labelOnTime,
      labelLate,
      lOrders.length - labelCounted,
      labelPct === null ? "-" : labelPct / 100,
      result(labelPct, labelOk),
      mintOnTime,
      mintMissed,
      mJobs.length - mintCounted,
      mintPct === null ? "-" : mintPct / 100,
      result(mintPct, mintOk),
    ]);
    row.getCell(5).numFmt = "0.0%";
    row.getCell(9).numFmt = "0.00%";
    row.getCell(14).numFmt = "0.0%";
    row.getCell(19).numFmt = "0.0%";

    for (const [col, pct, ok] of [
      [6, urgentPct, urgentOk],
      [10, wastePct, wasteOk],
      [15, labelPct, labelOk],
      [20, mintPct, mintOk],
    ] as const) {
      if (pct === null) continue;
      const cell = row.getCell(col);
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: ok ? "FFE6F8F4" : "FFFCEAEC" },
      };
      cell.font = { bold: true, color: { argb: ok ? "FF008C78" : "FFC8102E" } };
    }
  });

  ws.addRow([
    "รวมทั้งปี",
    "",
    "",
    "",
    "",
    `ผ่าน ${count.urgentPass} / หลุด ${count.urgentFail}`,
    "",
    "",
    "",
    `ผ่าน ${count.wastePass} / หลุด ${count.wasteFail}`,
    "",
    "",
    "",
    "",
    `ผ่าน ${count.labelPass} / หลุด ${count.labelFail}`,
    "",
    "",
    "",
    "",
    `ผ่าน ${count.mintPass} / หลุด ${count.mintFail}`,
  ]).font = { bold: true };

  for (let r = 2; r <= ws.rowCount; r++) {
    for (let c = 1; c <= 20; c++) {
      const cell = ws.getRow(r).getCell(c);
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      if (r <= 3) cell.font = { bold: true };
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer]));
  const a = document.createElement("a");
  a.href = url;
  a.download = `kpi-${year}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}