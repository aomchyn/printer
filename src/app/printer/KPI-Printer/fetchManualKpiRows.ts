import { supabase } from "@/lib/supabase";

export async function fetchManualKpiRows(year: number) {
  const rows: any[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from("label_manual_kpi_jobs").select("*")
      .gte("created_at", `${year}-01-01T00:00:00+07:00`)
      .lt("created_at", `${year + 1}-01-01T00:00:00+07:00`)
      .order("id").range(rows.length, rows.length + 999);
    if (error) throw error;
    if (!data.length) break;
    rows.push(...data);
  }

  const ids = [...new Set(rows.map((r) => r.product_id))];
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("fgcode").select("id, name").in("id", ids.slice(i, i + 200));
    data?.forEach((p) => names.set(p.id, p.name));
  }

  return rows.map((r) => ({
    ...r,
    id: -r.id, // กันชนกับ id ของ orders
    product_name: names.get(r.product_id) ?? r.product_id,
    created_by_department: r.department,
    received_at: r.completed_at,
    order_type: "พิมพ์ฉลาก",
    is_cancelled: false,
  }));
}