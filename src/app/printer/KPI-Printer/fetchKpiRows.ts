import { supabase } from "@/lib/supabase";

const PAGE_SIZE = 1000;

// ดึงข้อมูลทั้งปีให้ครบทุกแถว (Supabase จำกัดจำนวนแถวต่อครั้ง)
export async function fetchKpiRows<T>(
  view: "urgent_kpi_jobs" | "paper_waste_kpi_records",
  year: number,
): Promise<T[]> {
  const dateColumn = view === "urgent_kpi_jobs" ? "due_at" : "created_at";
  const idColumn = view === "urgent_kpi_jobs" ? "job_id" : "id";
  const rows: T[] = [];

  for (;;) {
    const { data, error, count } = await supabase
      .from(view)
      .select("*", { count: "exact" })
      .gte(dateColumn, new Date(year, 0, 1).toISOString())
      .lt(dateColumn, new Date(year + 1, 0, 1).toISOString())
      // เรียงให้ลำดับคงที่ ไม่ให้แถวซ้ำหรือตกหล่นระหว่างหน้า
      .order(dateColumn)
      .order(idColumn)
      .range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw error;

    rows.push(...((data ?? []) as T[]));
    // นับจากจำนวนจริง จึงถูกต้องแม้ตั้ง Max rows ไว้ต่ำกว่า 1,000
    if (!data?.length || rows.length >= (count ?? 0)) return rows;
  }
}
