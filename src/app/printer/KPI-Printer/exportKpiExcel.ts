import ExcelJS from "exceljs";
import { fetchKpiRows } from "./fetchKpiRows";

// ต้องตรงกับ TARGET ใน UrgentKpiCard และ WASTE_KPI_TARGET ใน PaperWasteKpiCard
const URGENT_TARGET = 95; // ผ่านเมื่อ >= 95%
const WASTE_TARGET = 1; // ผ่านเมื่อ < 1%

const MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

type Urgent = { due_at: string; completed_at: string | null };
type Waste = { created_at: string; total_a3: number; waste_a3: number; waste_a3_is_kpi: boolean };

export async function exportKpiExcel(year: number) {
  const [urgent, waste] = await Promise.all([
    fetchKpiRows<Urgent>("urgent_kpi_jobs", year),
    fetchKpiRows<Waste>("paper_waste_kpi_records", year),
  ]);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`KPI ${year}`, {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
  });
  ws.columns = [16, 12, 10, 12, 12, 16, 14, 14, 12, 16].map((width) => ({ width }));

  ws.addRow([`สรุป KPI ประจำปี ${year}`]).font = { bold: true, size: 16 };
  ws.mergeCells("A1:J1");
  ws.addRow(["เดือน", `งานด่วน (เป้า ≥ ${URGENT_TARGET}%)`, "", "", "", "", `กระดาษเสีย KPI (เป้า < ${WASTE_TARGET}%)`]);
  ws.addRow(["", "ทันเวลา", "หลุด", "ยังไม่ครบกำหนด", "% ทันเวลา", "ผล", "A3 ใช้ทั้งหมด", "A3 เสีย KPI", "% เสีย", "ผล"]);
  ["A2:A3", "B2:F2", "G2:J2"].forEach((range) => ws.mergeCells(range));

  const now = new Date();
  const count = { urgentPass: 0, urgentFail: 0, wastePass: 0, wasteFail: 0 };

  MONTHS.forEach((name, m) => {
    const jobs = urgent.filter((j) => new Date(j.due_at).getMonth() === m);
    const missed = jobs.filter((j) =>
      j.completed_at
        ? Date.parse(j.completed_at) > Date.parse(j.due_at)
        : Date.parse(j.due_at) < now.getTime(),
    ).length;
    const onTime = jobs.filter(
      (j) => j.completed_at && Date.parse(j.completed_at) <= Date.parse(j.due_at),
    ).length;
    const counted = onTime + missed;
    const urgentPct = counted ? Math.floor((onTime / counted) * 1000) / 10 : null;

    const records = waste.filter((r) => new Date(r.created_at).getMonth() === m);
    const totalA3 = records.reduce((s, r) => s + (r.total_a3 || 0), 0);
    const kpiA3 = records.filter((r) => r.waste_a3_is_kpi).reduce((s, r) => s + (r.waste_a3 || 0), 0);
    const wastePct = totalA3 > 0 ? Number(((kpiA3 / totalA3) * 100).toFixed(2)) : null;

    const current = year === now.getFullYear() && m === now.getMonth();
    const result = (pct: number | null, passed: boolean) =>
      pct === null ? "ไม่มีข้อมูล" : `${passed ? "ผ่าน" : "หลุดเป้า"}${current ? " (ยังไม่จบเดือน)" : ""}`;

    const urgentOk = urgentPct !== null && urgentPct >= URGENT_TARGET;
    const wasteOk = wastePct !== null && wastePct < WASTE_TARGET;
    if (urgentPct !== null) count[urgentOk ? "urgentPass" : "urgentFail"]++;
    if (wastePct !== null) count[wasteOk ? "wastePass" : "wasteFail"]++;

    const row = ws.addRow([
      name,
      onTime, missed, jobs.length - counted,
      urgentPct === null ? "-" : urgentPct / 100, result(urgentPct, urgentOk),
      totalA3, kpiA3,
      wastePct === null ? "-" : wastePct / 100, result(wastePct, wasteOk),
    ]);
    row.getCell(5).numFmt = "0.0%";
    row.getCell(9).numFmt = "0.00%";

    for (const [col, pct, ok] of [[6, urgentPct, urgentOk], [10, wastePct, wasteOk]] as const) {
      if (pct === null) continue;
      const cell = row.getCell(col);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ok ? "FFE6F8F4" : "FFFCEAEC" } };
      cell.font = { bold: true, color: { argb: ok ? "FF008C78" : "FFC8102E" } };
    }
  });

  ws.addRow([
    "รวมทั้งปี", "", "", "", "",
    `ผ่าน ${count.urgentPass} / หลุด ${count.urgentFail}`, "", "", "",
    `ผ่าน ${count.wastePass} / หลุด ${count.wasteFail}`,
  ]).font = { bold: true };

  for (let r = 2; r <= ws.rowCount; r++) {
    for (let c = 1; c <= 10; c++) {
      const cell = ws.getRow(r).getCell(c);
      cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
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
