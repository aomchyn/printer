import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

export interface PaperUsageRow {
  department: string;
  paper_type: string;
  good_a3: number;
  waste_a3: number;
}

interface PaperReportRow {
  department: string | null;
  paper_type: string | null;
  product_id: string | null;
  good_a3: number | null;
  waste_a3: number | null;
}

// Supabase คืนสูงสุด 1,000 แถวต่อ query จึงต้องดึงทีละหน้า
const PAGE_SIZE = 1000;

// ตารางที่ยังไม่ถูกสร้าง (ยังไม่ได้รัน migration) — ไม่ถือเป็น error
const MISSING_TABLE_CODES = ["PGRST205", "42P01"];

async function fetchReportRows(
  table: "paper_reports" | "paper_reports_archive",
  startIso: string,
  endIso: string,
): Promise<{ rows: PaperReportRow[]; error: PostgrestError | null }> {
  const rows: PaperReportRow[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select("department, paper_type, product_id, good_a3, waste_a3")
      .gte("created_at", startIso)
      .lte("created_at", endIso)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) return { rows, error };
    rows.push(...((data ?? []) as PaperReportRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }

  return { rows, error: null };
}

// ใช้เติมประเภทกระดาษเมื่อแถวใน paper_reports ไม่มี paper_type
async function fetchDefaultPaperTypes(): Promise<Record<string, string>> {
  const map: Record<string, string> = {};

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("fgcode")
      .select("id, default_paper_type")
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      console.error("Error loading fgcode paper types:", error.message);
      break;
    }
    (data ?? []).forEach((p: { id: string; default_paper_type: string | null }) => {
      if (p.default_paper_type) map[String(p.id)] = p.default_paper_type;
    });
    if (!data || data.length < PAGE_SIZE) break;
  }

  return map;
}

const describeError = (e: PostgrestError) =>
  [e.code, e.message].filter(Boolean).join(" — ") || "ไม่ทราบสาเหตุ";

/**
 * รวมยอดกระดาษ A3 (ดี + เสีย) แยกตามแผนก × ประเภทกระดาษ ในช่วงเวลาที่กำหนด
 * อ่านจาก paper_reports โดยตรง และรวม paper_reports_archive ถ้ามีตารางนี้อยู่
 */
export async function loadPaperUsage(
  startIso: string,
  endIso: string,
): Promise<{ rows: PaperUsageRow[]; error: string | null }> {
  const [current, archive] = await Promise.all([
    fetchReportRows("paper_reports", startIso, endIso),
    fetchReportRows("paper_reports_archive", startIso, endIso),
  ]);

  if (current.error) {
    console.error("Error loading paper_reports:", {
      message: current.error.message,
      code: current.error.code,
      details: current.error.details,
      hint: current.error.hint,
    });
    return { rows: [], error: describeError(current.error) };
  }

  // archive ยังไม่มี = ยังไม่มีข้อมูลเก่า ไม่ใช่ข้อผิดพลาด
  let warning: string | null = null;
  if (archive.error && !MISSING_TABLE_CODES.includes(archive.error.code)) {
    console.error("Error loading paper_reports_archive:", archive.error);
    warning = `archive: ${describeError(archive.error)}`;
  }

  const reports = [...current.rows, ...archive.rows];

  const needTypeLookup = reports.some((r) => !r.paper_type && r.product_id);
  const typeByProduct = needTypeLookup ? await fetchDefaultPaperTypes() : {};

  const grouped = new Map<string, PaperUsageRow>();
  reports.forEach((r) => {
    // ตัดชื่อแผนกแบบเดียวกับกราฟอื่นในหน้านี้
    const department = r.department ? r.department.split(" ")[0] : "ไม่ระบุ";
    const paper_type =
      r.paper_type ||
      (r.product_id ? typeByProduct[String(r.product_id)] : "") ||
      "ไม่ระบุ";

    const key = `${department}||${paper_type}`;
    const row = grouped.get(key) ?? {
      department,
      paper_type,
      good_a3: 0,
      waste_a3: 0,
    };
    row.good_a3 += Number(r.good_a3 || 0);
    row.waste_a3 += Number(r.waste_a3 || 0);
    grouped.set(key, row);
  });

  return { rows: Array.from(grouped.values()), error: warning };
}
