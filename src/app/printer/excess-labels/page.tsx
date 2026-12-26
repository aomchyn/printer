"use client";

import {
  decidePostAdjustAction,
  mapExcessLabelError,
} from "@/lib/excessLabel";
import { formatExcessLabelDateTime } from "@/lib/excessLabelFormat";
import {
  computeBalancesAfter,
  countLinkedOrders,
  describeTransaction,
  type ExcessLabelHistoryOrder,
} from "@/lib/excessLabelHistory";
import {
  computeRemaining,
} from "@/lib/excessLabelQuantity";
import { fieldStateClass } from "@/lib/excessLabelUi";
import { formatProductDate } from "@/lib/productPrinting";
import { supabase } from "@/lib/supabase";
import {
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Tags,
  Trash2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import Swal from "sweetalert2";
import Modal from "../components/Modal";
import ExcessLabelAdjustmentModal, {
  type ExcessLabelAdjustmentDraft,
  type ExcessLabelProduct,
} from "./ExcessLabelAdjustmentModal";
import ExcessLabelDepartmentSettings from "./ExcessLabelDepartmentSettings";
import HiddenLotsModal from "./HiddenLotsModal";

const AppSwal = Swal.mixin({
  confirmButtonColor: "#0057B8",
  cancelButtonColor: "#75787B",
  confirmButtonText: "รับทราบ",
});

type StockRow = {
  id: number;
  product_id: string;
  lot_number: string;
  production_date: string;
  expiry_date: string;
  quantity: number;
  updated_at: string;
  updated_by: string | null;
  deleted_at: string | null;
};

type ProductRow = ExcessLabelProduct;

type UserRow = {
  id: string;
  name: string;
};

type TransactionRow = {
  id: number;
  product_id: string;
  lot_number: string;
  production_date: string;
  expiry_date: string;
  change_qty: number;
  reason: string | null;
  source: "reconcile_in" | "reconcile_out" | "manual" | "reconcile_reverse" | "delete";
  order_id: number | null;
  created_at: string;
  created_by: string | null;
  reversed_at: string | null;
};

function formatDate(date: string) {
  if (!date) return "-";
  try {
    return formatProductDate(date, {
      pattern: "DD/MM/YYYY",
      calendar: "gregorian",
    });
  } catch {
    return date.slice(0, 10);
  }
}

function formatDateTime(value: string) {
  return formatExcessLabelDateTime(value);
}

function getLotHistoryKey(productId: string, lotNumber: string) {
  return `${productId}\u0000${lotNumber.trim()}`;
}

export default function ExcessLabelsPage() {
  const router = useRouter();
  const [accessStatus, setAccessStatus] = useState<
    "checking" | "allowed" | "denied"
  >("checking");
  const [stock, setStock] = useState<StockRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState<
    "updated" | "expiry" | "product"
  >("updated");
  const [selectedRow, setSelectedRow] = useState<StockRow | null>(null);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [orderLoadError, setOrderLoadError] = useState("");
  const [ordersById, setOrdersById] = useState<
    ReadonlyMap<number, ExcessLabelHistoryOrder>
  >(() => new Map());
  const [historyLoadedKey, setHistoryLoadedKey] = useState<string | null>(null);
  const [adjustMode, setAdjustMode] = useState<"row" | "new" | null>(null);
  const [showDepartmentSettings, setShowDepartmentSettings] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [adjustmentRow, setAdjustmentRow] = useState<StockRow | null>(null);
  const [deletingRow, setDeletingRow] = useState<StockRow | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const adjustmentSavedRef = useRef(false);
  const historyRequestsRef = useRef(new Map<string, Promise<boolean>>());

  const fetchData = async (initial = false) => {
    if (initial) setIsInitialLoading(true);
    else setIsRefreshing(true);
    setLoadError("");
    try {
      const [stockResult, productResult, userResult] = await Promise.all([
        supabase
          .from("excess_label_stock")
          .select(
            "id,product_id,lot_number,production_date,expiry_date,quantity,updated_at,updated_by,deleted_at",
          )
          .is("deleted_at", null)
          .gt("quantity", 0)
          .order("updated_at", { ascending: false }),
        supabase
          .from("fgcode")
          .select("id,name,exp,expiry_offset_days")
          .order("name"),
        supabase.from("users").select("id,name"),
      ]);
      if (stockResult.error) throw stockResult.error;
      if (productResult.error) throw productResult.error;
      if (userResult.error) throw userResult.error;
      const nextStock = (stockResult.data || []) as StockRow[];
      setStock(nextStock);
      setProducts((productResult.data || []) as ProductRow[]);
      setUsers((userResult.data || []) as UserRow[]);
      return nextStock;
    } catch (error) {
      setLoadError(mapExcessLabelError(error));
      return null;
    } finally {
      if (initial) setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    const checkAccess = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
          router.push("/login");
          return;
        }
        const { data } = await supabase
          .from("users")
          .select("role")
          .eq("id", session.user.id)
          .single();
        if (
          data?.role === "moderator" ||
          data?.role === "assistant_moderator"
        ) {
          setAccessStatus("allowed");
          await fetchData(true);
        } else {
          setAccessStatus("denied");
        }
      } catch {
        router.push("/login");
      }
    };
    void checkAccess();
  }, [router]);

  const productMap = useMemo(
    () => new Map(products.map((product) => [product.id, product.name])),
    [products],
  );
  const userMap = useMemo(
    () => new Map(users.map((user) => [user.id, user.name])),
    [users],
  );

  const fetchHistory = (row: StockRow): Promise<boolean> => {
    const key = getLotHistoryKey(row.product_id, row.lot_number);
    const activeRequest = historyRequestsRef.current.get(key);
    if (activeRequest) return activeRequest;

    const request = Promise.resolve().then(async () => {
      setHistoryLoading(true);
      setHistoryError("");
      setOrderLoadError("");
      setHistoryLoadedKey(null);
      setOrdersById(new Map());
      try {
        const { data, error } = await supabase
          .from("excess_label_transactions")
          .select(
            "id,product_id,lot_number,production_date,expiry_date,change_qty,reason,source,order_id,created_at,created_by,reversed_at",
          )
          .eq("product_id", row.product_id)
          .eq("lot_number", row.lot_number.trim())
          .order("created_at", { ascending: false });
        if (error) throw error;

        const historyRows = (data || []) as TransactionRow[];
        setTransactions(historyRows);
        const orderIds = Array.from(
          new Set(
            historyRows.flatMap((transaction) =>
              transaction.order_id == null ? [] : [transaction.order_id],
            ),
          ),
        );
        if (orderIds.length > 0) {
          try {
            const { data: orderData, error: orderError } = await supabase
              .from("orders")
              .select(
                "id,product_name,lot_number,quantity,order_datetime,created_by,created_by_department,production_date,expiry_date",
              )
              .in("id", orderIds);
            if (orderError) throw orderError;
            const nextOrdersById = new Map<number, ExcessLabelHistoryOrder>();
            ((orderData || []) as ExcessLabelHistoryOrder[]).forEach(
              (order) => nextOrdersById.set(order.id, order),
            );
            setOrdersById(nextOrdersById);
          } catch {
            setOrdersById(new Map());
            setOrderLoadError("โหลดข้อมูลออเดอร์ไม่สำเร็จ");
          }
        }
        setHistoryLoadedKey(key);
        return true;
      } catch (error) {
        setTransactions([]);
        setOrdersById(new Map());
        setHistoryLoadedKey(null);
        setHistoryError(mapExcessLabelError(error));
        return false;
      } finally {
        setHistoryLoading(false);
      }
    });
    historyRequestsRef.current.set(key, request);
    void request.finally(() => {
      if (historyRequestsRef.current.get(key) === request) {
        historyRequestsRef.current = new Map(
          [...historyRequestsRef.current].filter(
            ([activeKey]) => activeKey !== key,
          ),
        );
      }
    });
    return request;
  };

  const openRow = (row: StockRow) => {
    setSelectedRow(row);
    setAdjustMode(null);
    void fetchHistory(row);
  };

  const refreshDataAndHistory = async () => {
    const nextStock = await fetchData(false);
    if (!selectedRow || !nextStock) return;

    const lotNumber = selectedRow.lot_number.trim();
    const refreshedRow =
      nextStock.find(
        (row) =>
          row.product_id === selectedRow.product_id &&
          row.lot_number.trim() === lotNumber,
      ) || null;
    if (
      !refreshedRow ||
      decidePostAdjustAction({ latestRow: refreshedRow, hadRow: true }) !==
        "reopen_detail"
    ) {
      setSelectedRow(null);
      setTransactions([]);
      setHistoryError("");
      await AppSwal.fire({
        icon: "info",
        title: "ซ่อนล็อตจากรายการ",
        text: "ยอดคงเหลือเป็น 0 ล็อตนี้จะถูกซ่อนจากรายการ",
      });
      return;
    }

    setSelectedRow(refreshedRow);
    await fetchHistory(refreshedRow);
  };

  const filteredStock = useMemo(() => {
    const term = searchTerm.trim().toLocaleLowerCase("th");
    const rows = stock.filter((row) => {
      if (!term) return true;
      const name = productMap.get(row.product_id) || "";
      return (
        row.product_id.toLocaleLowerCase("th").includes(term) ||
        name.toLocaleLowerCase("th").includes(term) ||
        row.lot_number.toLocaleLowerCase("th").includes(term)
      );
    });
    return [...rows].sort((a, b) => {
      if (sortBy === "expiry") {
        return a.expiry_date.localeCompare(b.expiry_date);
      }
      if (sortBy === "product") {
        return (
          a.product_id.localeCompare(b.product_id) ||
          a.lot_number.localeCompare(b.lot_number)
        );
      }
      return b.updated_at.localeCompare(a.updated_at);
    });
  }, [stock, searchTerm, sortBy, productMap]);

  const openNewAdjustment = () => {
    adjustmentSavedRef.current = false;
    setSelectedRow(null);
    setAdjustmentRow(null);
    setAdjustMode("new");
  };

  const openRowAdjustment = (row: StockRow) => {
    adjustmentSavedRef.current = false;
    setAdjustmentRow(row);
    setSelectedRow(null);
    setAdjustMode("row");
  };

  const openDeleteLot = async (row: StockRow) => {
    setDeleteReason("");
    const historyKey = getLotHistoryKey(row.product_id, row.lot_number);
    if (
      historyLoadedKey !== historyKey &&
      !(await fetchHistory(row))
    ) {
      await AppSwal.fire({
        icon: "error",
        title: "โหลดประวัติไม่สำเร็จ",
        text: "ไม่สามารถตรวจสอบออเดอร์ที่ผูกกับล็อตนี้ได้",
      });
      return;
    }
    setSelectedRow(null);
    setDeletingRow(row);
  };

  const closeAdjustment = async () => {
    if (adjustmentSavedRef.current) {
      adjustmentSavedRef.current = false;
      return;
    }

    const row = adjustmentRow;
    setAdjustMode(null);
    setAdjustmentRow(null);
    if (!row) return;

    const lotNumber = row.lot_number.trim();
    const latestRow =
      stock.find(
        (stockRow) =>
          stockRow.product_id === row.product_id &&
          stockRow.lot_number.trim() === lotNumber,
      ) || null;
    if (
      decidePostAdjustAction({ latestRow, hadRow: true }) === "reopen_detail" &&
      latestRow
    ) {
      openRow(latestRow);
      return;
    }

    setSelectedRow(null);
    setTransactions([]);
    await AppSwal.fire({
      icon: "info",
      title: "ซ่อนล็อตจากรายการ",
      text: "ยอดคงเหลือเป็น 0 ล็อตนี้จะถูกซ่อนจากรายการ",
    });
    await fetchData(false);
  };

  const closeDeleteLot = () => {
    const row = deletingRow;
    setDeletingRow(null);
    setDeleteReason("");
    if (row) openRow(row);
  };

  const deleteLot = async () => {
    if (!deletingRow || !deleteReason.trim()) {
      await AppSwal.fire({ icon: "warning", title: "กรุณากรอกเหตุผล", text: "กรุณาระบุเหตุผลในการลบล็อต" });
      return;
    }
    setIsDeleting(true);
    try {
      const { error } = await supabase.rpc("delete_excess_label_lot", {
        p_stock_id: deletingRow.id,
        p_reason: deleteReason.trim(),
      });
      if (error) throw error;
      setDeletingRow(null);
      await fetchData(false);
      await AppSwal.fire({ icon: "success", title: "ลบล็อตสำเร็จ", text: "ล็อตถูกซ่อนจากรายการแล้ว" });
    } catch (error) {
      await AppSwal.fire({ icon: "error", title: "ลบล็อตไม่สำเร็จ", text: mapExcessLabelError(error) });
    } finally {
      setIsDeleting(false);
    }
  };

  const adjustStock = async (draft: ExcessLabelAdjustmentDraft) => {
    let adjustmentCommitted = false;
    try {
      if (
        !Number.isInteger(draft.changeQty) ||
        draft.changeQty === 0 ||
        (adjustMode === "new" && draft.changeQty < 0)
      ) {
        await AppSwal.fire({
          icon: "warning",
          title: "จำนวนไม่ถูกต้อง",
          text: "จำนวนต้องเป็นจำนวนเต็มบวก และผลลัพธ์ไม่ติดลบ",
        });
        return false;
      }

      const lotNumber = draft.lotNumber.trim();
      let latestBase = 0;
      if (adjustMode === "row") {
        const { data: latestStockRow, error: latestStockError } = await supabase
          .from("excess_label_stock")
          .select(
            "id,product_id,lot_number,production_date,expiry_date,quantity,updated_at,updated_by",
          )
          .eq("product_id", draft.productId)
          .eq("lot_number", lotNumber)
          .is("deleted_at", null)
          .maybeSingle();
        if (latestStockError) throw latestStockError;
        latestBase = latestStockRow
          ? (latestStockRow as StockRow).quantity
          : selectedRow?.quantity || 0;
      }
      if (
        adjustMode === "row" &&
        computeRemaining(latestBase, draft.changeQty) === null
      ) {
        await AppSwal.fire({
          icon: "warning",
          title: "ยอดคงเหลือไม่เพียงพอ",
          text: "ผลลัพธ์หลังปรับต้องไม่น้อยกว่า 0",
        });
        return false;
      }

      const { data, error } = await supabase.rpc("adjust_excess_label_stock", {
        p_product_id: draft.productId,
        p_lot_number: lotNumber,
        p_production_date: draft.productionDate,
        p_expiry_date: draft.expiryDate,
        p_change_qty: draft.changeQty,
        p_reason: draft.reason,
      });
      if (error) {
        await AppSwal.fire({
          icon: "error",
          title: "ปรับยอดไม่สำเร็จ",
          text: mapExcessLabelError(error),
        });
        return false;
      }

      if (typeof data !== "number" || !Number.isInteger(data)) {
        await AppSwal.fire({
          icon: "error",
          title: "ปรับยอดไม่สำเร็จ",
          text: "ระบบไม่ได้รับยอดคงเหลือใหม่จากฐานข้อมูล",
        });
        return false;
      }

      adjustmentCommitted = true;
      adjustmentSavedRef.current = true;
      await AppSwal.fire({
        icon: "success",
        title: "ปรับยอดสำเร็จ",
        text: `ล็อต ${lotNumber} · ผลิต ${formatDate(draft.productionDate)} · หมดอายุ ${formatDate(draft.expiryDate)} · ยอดคงเหลือใหม่ ${data} ชิ้น · เหตุผล: ${draft.reason}`,
        confirmButtonText: "รับทราบ",
        returnFocus: false,
      });

      const { data: latestData, error: latestError } = await supabase
        .from("excess_label_stock")
        .select(
          "id,product_id,lot_number,production_date,expiry_date,quantity,updated_at,updated_by,deleted_at",
        )
        .eq("product_id", draft.productId)
        .eq("lot_number", lotNumber)
        .maybeSingle();
      if (latestError) throw latestError;
      const latestRow = latestData as StockRow | null;
      const action = decidePostAdjustAction({
        latestRow,
        hadRow: adjustMode === "row",
      });

      if (action === "hide_zero_notice") {
        setAdjustMode(null);
        setAdjustmentRow(null);
        setDeletingRow(null);
        setDeleteReason("");
        setSelectedRow(null);
        setTransactions([]);
        setHistoryError("");
        await AppSwal.fire({
          icon: "info",
          title: "ซ่อนล็อตจากรายการ",
          text: "ยอดคงเหลือเป็น 0 ล็อตนี้จะถูกซ่อนจากรายการ",
        });
        await fetchData(false);
        return true;
      }

      if (!latestRow) throw new Error("Latest excess label stock row is missing");
      await fetchData(false);
      setAdjustMode(null);
      setAdjustmentRow(null);
      setSelectedRow(latestRow);
      await fetchHistory(latestRow);
      return true;
    } catch (error) {
      if (adjustmentCommitted) {
        setAdjustMode(null);
        setAdjustmentRow(null);
        setDeletingRow(null);
        setSelectedRow(null);
        setTransactions([]);
        setHistoryError("");
        await AppSwal.fire({
          icon: "error",
          title: "บันทึกสำเร็จ แต่โหลดข้อมูลล็อตล่าสุดไม่สำเร็จ",
          text: mapExcessLabelError(error),
        });
        await fetchData(false);
        return true;
      }
      await AppSwal.fire({
        icon: "error",
        title: "ปรับยอดไม่สำเร็จ",
        text: mapExcessLabelError(error),
      });
      return false;
    }
  };

  const transactionsWithBalance = useMemo(() => {
    return computeBalancesAfter(transactions);
  }, [transactions]);
  const linkedOrderCount = useMemo(() => {
    if (
      !deletingRow ||
      historyLoadedKey !==
        getLotHistoryKey(deletingRow.product_id, deletingRow.lot_number)
    ) {
      return 0;
    }
    return countLinkedOrders(transactions);
  }, [deletingRow, historyLoadedKey, transactions]);

  const latestManualTransaction = useMemo(
    () =>
      transactions
        .filter(
          (transaction) =>
            transaction.source === "manual",
        )
        .slice()
        .sort(
          (a, b) =>
            b.created_at.localeCompare(a.created_at) || b.id - a.id,
        )[0] || null,
    [transactions],
  );

  if (accessStatus === "checking" || (accessStatus === "allowed" && isInitialLoading)) {
    return (
      <div className="min-h-screen bg-[#F5F7F8] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="h-8 w-8 animate-spin text-[#0057B8]" />
          <div className="text-[13px] font-bold text-slate-500">กำลังโหลด...</div>
        </div>
      </div>
    );
  }

  if (accessStatus === "denied") {
    return (
      <div className="min-h-screen bg-[#F5F7F8] flex items-center justify-center p-4">
        <div className="max-w-sm rounded-2xl border border-[#D9E1E2] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#FCEAEC]">
            <Tags className="h-7 w-7 text-[#C8102E]" />
          </div>
          <h2 className="mb-2 text-lg font-bold text-[#00263A]">
            ไม่มีสิทธิ์เข้าถึง
          </h2>
          <p className="text-sm text-slate-500">
            หน้านี้สำหรับ Moderator และ Assistant Moderator เท่านั้น
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-[#F5F7F8]"
      style={{
        backgroundImage:
          "radial-gradient(ellipse at 0% 0%, rgba(59,102,199,0.07) 0%, transparent 60%), radial-gradient(ellipse at 100% 100%, rgba(107,56,202,0.05) 0%, transparent 60%)",
      }}
    >
      <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#D9E1E2] bg-white/90 px-4 py-3 backdrop-blur-sm">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF3FC]">
            <PackagePlus className="h-5 w-5 text-[#0057B8]" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-[16px] font-bold leading-tight tracking-wide text-[#00263A] md:text-[18px]">
              ฉลากเกิน
            </h1>
            <p className="hidden truncate text-[12px] text-slate-400 sm:block md:text-[13px]">
              จัดการยอดคงเหลือแยกตามล็อต
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refreshDataAndHistory()}
          disabled={isRefreshing}
          className="flex h-9 items-center gap-1 rounded-lg border border-[#D9E1E2] px-3 text-xs font-bold text-slate-600 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
          รีเฟรช
        </button>
      </div>

      <div className="mx-auto max-w-6xl p-3 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              className="w-full rounded-lg border border-[#D9E1E2] bg-white py-2.5 pl-9 pr-9 text-[13px] text-[#00263A] outline-none placeholder:text-slate-400 focus:border-[#0057B8] focus:ring-2 focus:ring-[#0057B8]/10"
              placeholder="ค้นหารหัสสินค้า ชื่อสินค้า หรือเลขล็อต"
            />
            {searchTerm && (
              <button
                type="button"
                aria-label="ล้างคำค้น"
                onClick={() => setSearchTerm("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <select
            value={sortBy}
            onChange={(event) =>
              setSortBy(event.target.value as "updated" | "expiry" | "product")
            }
            className="cursor-pointer rounded-lg border border-[#D9E1E2] bg-white px-3 py-2.5 text-[13px] text-[#00263A] outline-none focus:border-[#0057B8] focus:ring-2 focus:ring-[#0057B8]/10"
          >
            <option value="updated">อัปเดตล่าสุด</option>
            <option value="expiry">วันหมดอายุใกล้ก่อน</option>
            <option value="product">รหัสสินค้า</option>
          </select>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:justify-end">
            <button
  type="button"
  onClick={() => setShowHidden(true)}
  className="rounded-lg border border-[#D9E1E2] bg-white px-3 py-2.5 text-[13px] font-semibold text-slate-600"
>
  ล็อตที่ซ่อน
</button>
            <button
              type="button"
              onClick={() => setShowDepartmentSettings(true)}
              className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#0057B8]/40 bg-white px-3 py-2.5 text-[13px] font-semibold text-[#0057B8] transition-colors hover:bg-[#F5F9FF] active:scale-95 sm:w-auto"
            >
              <Settings2 className="h-4 w-4 shrink-0" />
              ตั้งค่าแผนก
            </button>
            <button
              type="button"
              onClick={openNewAdjustment}
              className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0057B8] px-3 py-2.5 text-[13px] font-semibold text-white shadow-md shadow-[#0057B8]/15 transition-all hover:bg-[#004A9F] active:scale-95 sm:w-auto"
            >
              <Plus className="h-4 w-4 shrink-0" />
              เพิ่มฉลากเกินล็อตใหม่
            </button>
          </div>
          <div className="w-full text-xs text-slate-500">
            แสดง {filteredStock.length} จาก {stock.length}
          </div>
        </div>

        {loadError && (
          <div className="mb-4 rounded-xl border border-[#C8102E]/30 bg-[#FCEAEC] px-4 py-3 text-sm text-[#C8102E]">
            โหลดข้อมูลไม่สำเร็จ: {loadError}
          </div>
        )}

        <div className="hidden overflow-hidden rounded-2xl border border-[#D9E1E2] bg-white shadow-sm md:block">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="border-b border-[#D9E1E2] bg-[#F5F7F8]/50 px-4 py-3 text-left text-[11px] font-bold uppercase text-[#0057B8]">รหัสสินค้า</th>
                  <th className="border-b border-[#D9E1E2] bg-[#F5F7F8]/50 px-4 py-3 text-left text-[11px] font-bold uppercase text-[#0057B8]">ชื่อสินค้า</th>
                  <th className="border-b border-[#D9E1E2] bg-[#F5F7F8]/50 px-4 py-3 text-left text-[11px] font-bold uppercase text-[#0057B8]">เลขล็อต</th>
                  <th className="border-b border-[#D9E1E2] bg-[#F5F7F8]/50 px-4 py-3 text-left text-[11px] font-bold uppercase text-[#0057B8]">วันผลิต</th>
                  <th className="border-b border-[#D9E1E2] bg-[#F5F7F8]/50 px-4 py-3 text-left text-[11px] font-bold uppercase text-[#0057B8]">วันหมดอายุ</th>
                  <th className="border-b border-[#D9E1E2] bg-[#F5F7F8]/50 px-4 py-3 text-right text-[11px] font-bold uppercase text-[#0057B8]">คงเหลือ</th>
                  <th className="border-b border-[#D9E1E2] bg-[#F5F7F8]/50 px-4 py-3 text-left text-[11px] font-bold uppercase text-[#0057B8]">อัปเดตล่าสุด</th>
                </tr>
              </thead>
              <tbody>
                {filteredStock.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => openRow(row)}
                    className="cursor-pointer border-b border-[#F0F3F4] transition-colors hover:bg-[#F5F7F8]"
                  >
                    <td className="px-4 py-3 font-bold">{row.product_id}</td>
                    <td className="px-4 py-3">
                      {productMap.get(row.product_id) || "-"}
                    </td>
                    <td className="px-4 py-3">{row.lot_number}</td>
                    <td className="px-4 py-3">{formatDate(row.production_date)}</td>
                    <td className="px-4 py-3">{formatDate(row.expiry_date)}</td>
                    <td className="px-4 py-3 text-right font-black">
                      {row.quantity}
                    </td>
                    <td className="px-4 py-3">
                      {formatDateTime(row.updated_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:hidden">
          {filteredStock.map((row) => (
            <button
              type="button"
              key={row.id}
              onClick={() => openRow(row)}
              className="rounded-2xl border border-[#D9E1E2] bg-white p-4 text-left"
            >
              <div className="flex justify-between gap-3">
                <div>
                  <div className="font-bold text-[#00263A]">{row.product_id}</div>
                  <div className="text-xs text-slate-500">
                    {productMap.get(row.product_id) || "-"}
                  </div>
                </div>
                <div className="text-right text-lg font-black text-[#0057B8]">
                  {row.quantity}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-400">ล็อต</span>
                  <div className="font-bold">{row.lot_number}</div>
                </div>
                <div>
                  <span className="text-slate-400">วันผลิต</span>
                  <div>{formatDate(row.production_date)}</div>
                </div>
                <div>
                  <span className="text-slate-400">วันหมดอายุ</span>
                  <div>{formatDate(row.expiry_date)}</div>
                </div>
                <div>
                  <span className="text-slate-400">อัปเดต</span>
                  <div>{formatDateTime(row.updated_at)}</div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {selectedRow && (
        <Modal id="excess-label-detail" size="lg" title="รายละเอียดล็อตฉลากเกิน" onClose={() => setSelectedRow(null)}>

            {selectedRow && (
              <div className="mb-4 rounded-xl border border-[#D9E1E2] p-3 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="font-bold">{selectedRow.product_id}</span>
                  <span className="text-lg font-black text-[#0057B8]">
                    {selectedRow.quantity}
                  </span>
                </div>
                <div className="mt-1 text-slate-500">
                  {productMap.get(selectedRow.product_id) || "-"}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-slate-400">เลขล็อต</dt>
                    <dd className="font-bold">{selectedRow.lot_number}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">วันผลิต</dt>
                    <dd>{formatDate(selectedRow.production_date)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">วันหมดอายุ</dt>
                    <dd>{formatDate(selectedRow.expiry_date)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">อัปเดตล่าสุด</dt>
                    <dd>{formatDateTime(selectedRow.updated_at)}</dd>
                  </div>
                </dl>
                <div className="mt-3 rounded-xl border border-[#D9E1E2] bg-slate-50 p-3">
                  <div className="text-xs font-bold text-slate-600">
                    รายการปรับล่าสุด
                  </div>
                  {latestManualTransaction ? (
                    <div className="mt-2 text-xs text-slate-600">
                      <div className="font-black text-[#00263A]">
                        จำนวน: {latestManualTransaction.change_qty > 0 ? "เพิ่ม" : "ลด"}{" "}
                        {Math.abs(latestManualTransaction.change_qty)} ชิ้น
                      </div>
                      <div className="mt-1 whitespace-pre-wrap break-words">
                        เหตุผล: {latestManualTransaction.reason ?? "-"}
                      </div>
                      <div className="mt-1">
                        ผู้ทำรายการ:{" "}
                        {latestManualTransaction.created_by
                          ? userMap.get(latestManualTransaction.created_by) ||
                            latestManualTransaction.created_by
                          : "-"}
                      </div>
                      <div className="mt-1">
                        {formatDateTime(latestManualTransaction.created_at)}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 text-xs text-slate-400">
                      ยังไม่มีการปรับยอดด้วยมือ
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openRowAdjustment(selectedRow)}
                  className="mt-3 w-full rounded-lg border border-[#0057B8] py-2.5 text-sm font-bold text-[#0057B8]"
                >
                  ปรับยอด
                </button>
                <button type="button" onClick={() => void openDeleteLot(selectedRow)} className="mt-2 w-full rounded-lg border border-[#C8102E] py-2.5 text-sm font-bold text-[#C8102E]">
                  ลบล็อต
                </button>
              </div>
            )}

            {selectedRow && (
              <div>
                <h3 className="mb-2 font-bold text-[#00263A]">ประวัติ</h3>
                {historyError && (
                  <div className="mb-2 rounded-lg border border-[#C8102E]/30 bg-[#FCEAEC] px-3 py-2 text-xs text-[#C8102E]">
                    โหลดประวัติไม่สำเร็จ: {historyError}
                  </div>
                )}
                {orderLoadError && (
                  <div className="mb-2 rounded-lg border border-[#F1C400]/40 bg-[#FFF8D6] px-3 py-2 text-xs text-[#A88700]">
                    {orderLoadError}; รายละเอียดงานจะแสดงเป็นไม่พบข้อมูลออเดอร์
                  </div>
                )}
                {historyLoading ? (
                  <div className="text-sm text-slate-400">กำลังโหลดประวัติ...</div>
                ) : (
                  <div className="space-y-2">
                    {transactionsWithBalance.map((transaction) => {
                      const description = describeTransaction(
                        transaction,
                        ordersById,
                      );
                      const isPositive = transaction.change_qty > 0;
                      return (
                        <div
                          key={transaction.id}
                          className={`rounded-lg border px-3 py-2 text-xs ${
                            transaction.reversed_at
                              ? "border-slate-200 bg-slate-50 text-slate-400 opacity-60"
                              : "border-[#D9E1E2]"
                          }`}
                        >
                          <div className="flex justify-between gap-2">
                            <span>
                              {formatExcessLabelDateTime(transaction.created_at)}
                            </span>
                            <span
                              className={`rounded-full px-2 py-1 font-black ${
                                isPositive
                                  ? "bg-[#E6F8F4] text-[#008C78]"
                                  : "bg-[#FCEAEC] text-[#C8102E]"
                              }`}
                            >
                              {isPositive ? "+" : "−"}
                              {Math.abs(transaction.change_qty)}
                            </span>
                          </div>
                          <div className="mt-1 whitespace-pre-wrap break-words font-bold">
                            {description.title}
                          </div>
                          <div className="mt-1 font-bold">
                            ยอดคงเหลือหลังรายการ: {transaction.remainingAfter} ชิ้น
                          </div>
                          {description.orderDetail && (
                            <div className="mt-2 rounded-md border border-slate-200 bg-[#F5F9FF] px-2 py-1.5">
                              {description.orderDetail.kind === "missing" ? (
                                description.orderDetail.message
                              ) : (
                                <>
                                  <div>
                                    {description.orderDetail.order.product_name || "-"} ·{" "}
                                    {description.orderDetail.order.lot_number || "-"} ·{" "}
                                    สั่ง {description.orderDetail.order.quantity ?? 0} ชิ้น ·{" "}
                                    วันที่สั่ง{" "}
                                    {formatExcessLabelDateTime(
                                      description.orderDetail.order.order_datetime || "",
                                    )}{" "}
                                    · {description.orderDetail.order.created_by || "-"} ·{" "}
                                    {description.orderDetail.order.created_by_department ||
                                      "-"}
                                  </div>
                                  <div className="mt-0.5 text-[10px] text-slate-400">
                                    #{description.orderDetail.order.id}
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                          <div>
                            ผู้ทำรายการ:{" "}
                            {transaction.created_by
                              ? userMap.get(transaction.created_by) ||
                                transaction.created_by
                              : "-"}
                          </div>
                          {transaction.reversed_at && (
                            <div>
                              ถูกยกเลิก/แก้ไขเมื่อ{" "}
                              {formatExcessLabelDateTime(transaction.reversed_at)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {transactions.length === 0 && !historyError && (
                      <div className="text-sm text-slate-400">ไม่มีประวัติ</div>
                    )}
                  </div>
                )}
              </div>
            )}
        </Modal>
      )}

      {adjustMode && (
        <ExcessLabelAdjustmentModal
          key="excess-label-adjustment-modal"
          mode={adjustMode}
          products={products}
          stock={stock}
          row={adjustMode === "row" ? adjustmentRow : null}
          onClose={() => void closeAdjustment()}
          onSubmit={adjustStock}
        />
      )}
{showHidden && (
  <HiddenLotsModal
    productMap={productMap}
    userMap={userMap}
    onClose={() => setShowHidden(false)}
    onRestored={() => void fetchData(false)} // เพิ่มบรรทัดนี้
  />
)}
      {showDepartmentSettings && (
        <ExcessLabelDepartmentSettings
          onClose={() => setShowDepartmentSettings(false)}
        />
      )}
      {deletingRow && (
        <Modal
          id="delete-excess-label-lot"
          size="md"
          title="ยืนยันการลบล็อต"
          onClose={closeDeleteLot}
        >
          <div className="flex max-h-[calc(90dvh-7rem)] flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pb-3 pr-1 text-sm text-slate-700">
              <div className="flex items-center gap-3 rounded-2xl bg-[#EAF3FC] p-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#DDEAFE] text-[#0057B8]">
                  <Trash2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-black text-[#0057B8]">ลบล็อตฉลากเกิน</h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    ตรวจข้อมูลและระบุเหตุผลก่อนยืนยัน
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-[#F1C400]/50 bg-[#FFF8D6] p-3">
                <div className="font-black text-slate-800">
                  {deletingRow.product_id} ·{" "}
                  {productMap.get(deletingRow.product_id) || "-"}
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  ล็อต {deletingRow.lot_number} · ผลิต{" "}
                  {formatDate(deletingRow.production_date)} · หมดอายุ{" "}
                  {formatDate(deletingRow.expiry_date)}
                </div>
                <div className="mt-2 font-black text-[#A88700]">
                  ยอดที่จะถูกตัดทิ้ง {deletingRow.quantity} ชิ้น
                </div>
              </div>

              {linkedOrderCount > 0 && (
                <div className="rounded-xl border border-[#F1C400]/40 bg-[#FFF8D6] px-3 py-2 text-xs text-[#A88700]">
                  ล็อตนี้ผูกกับออเดอร์ที่ตัดสต็อคแล้ว {linkedOrderCount} ออเดอร์
                  ถ้าลบ จะยกเลิก/แก้ไขการตัดสต็อคของออเดอร์เหล่านั้นไม่ได้
                </div>
              )}

              <label className="block text-xs font-bold text-slate-600">
                เหตุผล <span className="font-black text-[#C8102E]">*</span>
                <textarea
                  value={deleteReason}
                  onChange={(event) => setDeleteReason(event.target.value)}
                  className={`mt-1 w-full rounded-lg border p-3 text-sm outline-none transition-colors focus:ring-2 focus:ring-[#0057B8]/20 ${fieldStateClass(
                    {
                      required: true,
                      filled: Boolean(deleteReason.trim()),
                      invalid: false,
                      locked: false,
                    },
                  )}`}
                  rows={3}
                />
              </label>
            </div>

            <div className="sticky bottom-0 flex shrink-0 gap-3 border-t border-slate-200 bg-white pt-3">
              <button
                type="button"
                onClick={closeDeleteLot}
                className="flex-1 rounded-xl bg-slate-100 py-3 text-xs font-bold text-slate-600 transition hover:bg-slate-200"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void deleteLot()}
                className="flex-1 rounded-xl bg-[#C8102E] py-3 text-xs font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDeleting ? "กำลังลบ..." : "ยืนยันลบล็อต"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
