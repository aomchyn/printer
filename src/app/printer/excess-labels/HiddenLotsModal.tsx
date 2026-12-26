"use client";

import { useEffect, useState } from "react";
import Swal from "sweetalert2";
import Modal from "../components/Modal";
import { supabase } from "@/lib/supabase";
import { formatExcessLabelDateTime } from "@/lib/excessLabelFormat";
import { mapExcessLabelError } from "@/lib/excessLabel";
import { FRONT_LOT, isFrontLabel } from "@/lib/frontLabel";

type HiddenLot = {
  id: number;
  product_id: string;
  lot_number: string;
  production_date: string;
  expiry_date: string;
  deleted_at: string | null;
  deleted_by: string | null;
  delete_reason: string | null;
  updated_at: string;
};

type Props = {
  productMap: ReadonlyMap<string, string>;
  userMap: ReadonlyMap<string, string>;
  onClose: () => void;
  onRestored: () => void;
};

export default function HiddenLotsModal({ productMap, userMap, onClose, onRestored }: Props) {
  const [rows, setRows] = useState<HiddenLot[]>([]);
  const [term, setTerm] = useState("");
  const [message, setMessage] = useState("กำลังโหลด...");

  useEffect(() => {
    const load = async () => {
      const { data, error } = await supabase
        .from("excess_label_stock")
        .select("id,product_id,lot_number,production_date,expiry_date,deleted_at,deleted_by,delete_reason,updated_at")
        .or("deleted_at.not.is.null,quantity.eq.0")
        .order("updated_at", { ascending: false });
      if (error) {
        setMessage("โหลดข้อมูลไม่สำเร็จ");
        return;
      }
      setRows((data || []) as HiddenLot[]);
      setMessage("");
    };
    void load();
  }, []);

  const restore = async (row: HiddenLot) => {
    const quantity = await Swal.fire({
      title: "จำนวนที่นับได้จริง (ชิ้น)",
      input: "number",
      showCancelButton: true,
      confirmButtonText: "ถัดไป",
      cancelButtonText: "ยกเลิก",
      inputValidator: (value) =>
        Number.isInteger(Number(value)) && Number(value) > 0
          ? null
          : "กรอกจำนวนเต็มที่มากกว่า 0",
    });
    if (!quantity.isConfirmed) return;

    const reason = await Swal.fire({
      title: `กู้คืน ${quantity.value} ชิ้น เพราะอะไร`,
      input: "text",
      showCancelButton: true,
      confirmButtonText: "ยืนยันกู้คืน",
      cancelButtonText: "ยกเลิก",
      inputValidator: (value) => (value.trim() ? null : "กรุณากรอกเหตุผล"),
    });
    if (!reason.isConfirmed) return;

    const { error } = await supabase.rpc("adjust_excess_label_stock", {
      p_product_id: row.product_id,
      p_lot_number: row.lot_number,
      p_production_date: row.production_date,
      p_expiry_date: row.expiry_date,
      p_change_qty: Number(quantity.value),
      p_reason: `กู้คืน: ${reason.value.trim()}`,
    });
    if (error) {
      await Swal.fire({ icon: "error", title: "กู้คืนไม่สำเร็จ", text: mapExcessLabelError(error) });
      return;
    }
    setRows((current) => current.filter((item) => item.id !== row.id));
    onRestored();
    await Swal.fire({ icon: "success", title: "กู้คืนแล้ว", timer: 1500, showConfirmButton: false });
  };

const removePermanently = async (row: HiddenLot) => {
  const confirm = await Swal.fire({
    title: "ลบถาวร?",
    text: `ต้องการลบล็อต ${row.lot_number} (${row.product_id}) ออกจากฐานข้อมูลถาวรใช่ไหม (กู้คืนไม่ได้)`,
    icon: "warning",
    showCancelButton: true,
    confirmButtonColor: "#C8102E",
    confirmButtonText: "ยืนยันลบถาวร",
    cancelButtonText: "ยกเลิก",
  });
  if (!confirm.isConfirmed) return;

  const { error } = await supabase.rpc("hard_delete_excess_label_lot", {
    p_stock_id: row.id,
  });

  if (error) {
    await Swal.fire({
      icon: "error",
      title: "ลบถาวรไม่สำเร็จ",
      text: mapExcessLabelError(error),
    });
    return;
  }

  setRows((current) => current.filter((item) => item.id !== row.id));
  await Swal.fire({
    icon: "success",
    title: "ลบออกจากฐานข้อมูลแล้ว",
    timer: 1500,
    showConfirmButton: false,
  });
};

  const keyword = term.trim().toLowerCase();
  const filtered = rows.filter((row) =>
    `${row.product_id} ${productMap.get(row.product_id) || ""} ${row.lot_number}`
      .toLowerCase()
      .includes(keyword),
  );

  return (
    <Modal id="excess-label-hidden-lots" title="ล็อตที่ซ่อน" size="lg" onClose={onClose}>
      <input
        value={term}
        onChange={(event) => setTerm(event.target.value)}
        placeholder="ค้นหารหัส ชื่อสินค้า หรือเลขล็อต"
        className="mb-3 w-full rounded-lg border border-[#D9E1E2] px-3 py-2.5 text-sm"
      />
      <div className="max-h-[60dvh] space-y-2 overflow-y-auto">
        {message && <p className="text-sm text-slate-500">{message}</p>}
        {!message && filtered.length === 0 && (
          <p className="text-sm text-slate-400">ไม่มีรายการ</p>
        )}
        {filtered.map((row) => (
          <div key={row.id} className="rounded-lg border border-[#D9E1E2] p-3 text-xs">
            <div className="flex justify-between gap-2">
              <b>{row.product_id} · ล็อต {row.lot_number}</b>
              <span className={row.deleted_at ? "font-bold text-[#C8102E]" : "text-slate-500"}>
                {row.deleted_at ? "ถูกลบ" : "ยอดเป็น 0"}
              </span>
            </div>
            <div className="text-slate-500">{productMap.get(row.product_id) || "-"}</div>
            {row.deleted_at && (
              <div className="mt-1">เหตุผล: {row.delete_reason || "-"}</div>
            )}
            <div className="mt-1 text-slate-400">
              {formatExcessLabelDateTime(row.deleted_at || row.updated_at)}
              {row.deleted_by && ` · ${userMap.get(row.deleted_by) || row.deleted_by}`}
            </div>
            <div className="mt-2 flex gap-2">
              {/* ล็อต Front เก่าถูกรวมเข้าล็อต - แล้ว จึงไม่ให้กู้ */}
              {!(isFrontLabel(productMap.get(row.product_id)) && row.lot_number !== FRONT_LOT) && (
                <button
                  type="button"
                  onClick={() => void restore(row)}
                  className="flex-1 rounded-lg border border-[#0057B8] py-2 font-bold text-[#0057B8]"
                >
                  กู้คืน
                </button>
              )}
            <button
  type="button"
  onClick={() => void removePermanently(row)}
  className="flex-1 rounded-lg border border-[#C8102E] py-2 font-bold text-[#C8102E]"
>
  ลบถาวร
</button>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}