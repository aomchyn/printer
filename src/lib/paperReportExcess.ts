import { planExcessAvailability, type ExcessAvailabilityLedgerRow } from "./excessLabel";
import { supabase } from "./supabase";

async function stockQty(productId: string, lot: string): Promise<number | null> {
  const { data, error } = await supabase
    .from("excess_label_stock")
    .select("quantity")
    .eq("product_id", productId)
    .eq("lot_number", lot)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw error;
  return data?.quantity ?? null;
}

/** ยอดที่ใช้ได้หลังคืนรายการเดิมของ report/order นี้ (เงื่อนไขเดียวกับแดชบอร์ด) */
export async function loadReportExcess(input: {
  productId: string;
  lot: string;
  department: string;
  orderId: string | null;
  reportId: string | null;
}) {
  const lot = input.lot.trim();

  let rows: ExcessAvailabilityLedgerRow[] = [];
  const ref = input.orderId
    ? { column: "order_id", id: input.orderId }
    : input.reportId
      ? { column: "paper_report_id", id: input.reportId }
      : null;
  if (ref) {
    const { data, error } = await supabase
      .from("excess_label_transactions")
      .select("source,change_qty,reversed_at,product_id,lot_number")
      .eq(ref.column, ref.id);
    if (error) throw error;
    rows = (data || []) as ExcessAvailabilityLedgerRow[];
  }
  const active = rows.filter(
    (r) => (r.source === "reconcile_in" || r.source === "reconcile_out") && !r.reversed_at,
  );

  const { data: allowed, error } = await supabase.rpc("excess_label_department_allowed", {
    p_department_value: input.department,
  });
  if (error) throw error;

  const bucket = await stockQty(input.productId, lot);
  const plan = planExcessAvailability({
    orderKey: { product_id: input.productId, lot_number: lot },
    orderBucketQty: bucket,
    ledgerRows: active,
    ledgerBucketQty: active[0] ? await stockQty(active[0].product_id, active[0].lot_number) : null,
  });

  return {
    allowed: Boolean(allowed),
    available: allowed ? plan.availableForOrder : 0,
    blocked: plan.blocked,
    hadLedger: active.length > 0,
    hasStock: (bucket ?? 0) > 0,
  };
}
