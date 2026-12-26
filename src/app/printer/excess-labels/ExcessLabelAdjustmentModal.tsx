"use client";

import {
  resolveExpiryForExcessLot,
  type ResolveExpiryForExcessLotResult,
} from "@/lib/excessLabelExpiry";
import DateField from "../components/DateField";
import {
  buildSignedChange,
  computeRemaining,
  parseQuantityInput,
} from "@/lib/excessLabelQuantity";
import { fieldStateClass } from "@/lib/excessLabelUi";
import { FRONT_LOT, isFrontLabel } from "@/lib/frontLabel";
import { parseCalendarDate } from "@/lib/productDate";
import { formatProductDate } from "@/lib/productPrinting";
import { PackageCheck, PackagePlus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Swal from "sweetalert2";
import Modal from "../components/Modal";

const AppSwal = Swal.mixin({
  confirmButtonColor: "#0057B8",
  cancelButtonColor: "#64748B",
  confirmButtonText: "รับทราบ",
});

export type ExcessLabelProduct = {
  id: string;
  name: string;
  exp: string | null;
  expiry_offset_days: number | null;
};

export type ExcessLabelStockBucket = {
  product_id: string;
  lot_number: string;
  production_date: string;
  expiry_date: string;
  quantity: number;
};

export type ExcessLabelAdjustmentDraft = {
  productId: string;
  lotNumber: string;
  productionDate: string;
  expiryDate: string;
  changeQty: number;
  reason: string;
};

type Props = {
  mode: "new" | "row";
  products: ExcessLabelProduct[];
  stock: ExcessLabelStockBucket[];
  row: ExcessLabelStockBucket | null;
  onClose: () => void;
  onSubmit: (draft: ExcessLabelAdjustmentDraft) => Promise<boolean>;
};

type AdjustmentForm = {
  productId: string;
  lotNumber: string;
  productionDate: string;
  manualExpiryDate: string;
  manualExpiry: boolean;
  quantity: string;
  reason: string;
};

type TouchedFields = {
  product: boolean;
  lot: boolean;
  productionDate: boolean;
  expiryDate: boolean;
  quantity: boolean;
  reason: boolean;
};

function formatDate(value: string) {
  if (!value) return "";
  try {
    return formatProductDate(value, {
      pattern: "DD/MM/YYYY",
      calendar: "gregorian",
    });
  } catch {
    return value;
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function ProductCombobox({
  products,
  value,
  onChange,
  placeholder,
  label,
  fieldClassName,
  onBlur,
}: {
  products: ExcessLabelProduct[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: React.ReactNode;
  fieldClassName: string;
  onBlur?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [isComposing, setIsComposing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const selected = products.find((product) => product.id === value);
  const normalized = term.trim().toLocaleLowerCase("th");
  const matches = products
    .filter((product) =>
      `${product.id} ${product.name}`
        .toLocaleLowerCase("th")
        .includes(normalized),
    )
    .slice(0, 20);

  useEffect(() => {
    optionRefs.current[activeIndex]?.scrollIntoView({
      block: "nearest",
    });
  }, [activeIndex, open]);

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label className="mb-1 block text-xs font-bold text-slate-600">
          {label}
        </label>
      )}
      <div className="flex gap-2">
        <input
          id="excess-label-product-input"
          value={
            open
              ? term
              : selected
                ? `${selected.id} - ${selected.name}`
                : term
          }
          onChange={(event) => {
            setTerm(event.target.value);
            setActiveIndex(0);
            setOpen(true);
            if (!event.target.value) onChange("");
          }}
          onFocus={() => {
            setOpen(true);
            setTerm("");
          }}
          onBlur={onBlur}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
            if (event.key === "ArrowDown" && matches.length > 0) {
              event.preventDefault();
              setActiveIndex((index) => Math.min(index + 1, matches.length - 1));
            }
            if (event.key === "ArrowUp" && matches.length > 0) {
              event.preventDefault();
              setActiveIndex((index) => Math.max(index - 1, 0));
            }
            if (event.key === "Enter" && !isComposing && matches.length > 0) {
              event.preventDefault();
              onChange(matches[activeIndex]?.id || matches[0].id);
              setTerm("");
              setOpen(false);
            }
          }}
          onCompositionStart={() => setIsComposing(true)}
          onCompositionEnd={() => setIsComposing(false)}
          placeholder={placeholder}
          className={`w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors focus:ring-2 focus:ring-[#0057B8]/20 ${fieldClassName}`}
        />
        {value && (
          <button
            type="button"
            aria-label="ล้างสินค้า"
            onClick={() => {
              onChange("");
              setTerm("");
            }}
            className="rounded-lg border border-slate-300 px-3 text-slate-500"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {open && (
        <div
          role="listbox"
          className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-lg"
        >
          {matches.length === 0 ? (
            <div className="px-3 py-3 text-sm text-slate-400">ไม่พบสินค้า</div>
          ) : (
            matches.map((product, index) => (
              <button
                type="button"
                key={product.id}
                role="option"
                aria-selected={activeIndex === index}
                ref={(element) => {
                  optionRefs.current[index] = element;
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange(product.id);
                  setTerm("");
                  setOpen(false);
                }}
                className={`block w-full border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 ${
                  activeIndex === index
                    ? "bg-[#DDEAFE] text-slate-800"
                    : "hover:bg-[#F5F9FF]"
                }`}
              >
                <span className="font-bold">{product.id}</span>
                <span className="ml-2 text-slate-500">{product.name}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function ExcessLabelAdjustmentModal({
  mode,
  products,
  stock,
  row,
  onClose,
  onSubmit,
}: Props) {
  const [form, setForm] = useState<AdjustmentForm>(() => ({
    productId: mode === "row" ? row?.product_id || "" : "",
    lotNumber: mode === "row" ? row?.lot_number || "" : "",
    productionDate: mode === "row" ? row?.production_date || "" : "",
    manualExpiryDate: mode === "row" ? row?.expiry_date || "" : "",
    manualExpiry: false,
    quantity: "",
    reason: "",
  }));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [direction, setDirection] = useState<"add" | "reduce">("add");
  const [quantityWarning, setQuantityWarning] = useState("");
  const [touched, setTouched] = useState<TouchedFields>({
    product: false,
    lot: false,
    productionDate: false,
    expiryDate: false,
    quantity: false,
    reason: false,
  });
  const fieldRefs = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({});

  const selectedProduct = products.find(
    (product) => product.id === form.productId,
  );
  const isFrontNew = mode === "new" && isFrontLabel(selectedProduct?.name);
  const productValidation = useMemo(() => {
    if (!selectedProduct) return null;
    return resolveExpiryForExcessLot({
      productionDate: form.productionDate || "2000-01-01",
      exp: selectedProduct.exp,
      expiryOffsetDays: selectedProduct.expiry_offset_days,
    });
  }, [form.productionDate, selectedProduct]);

  const autoExpiry = useMemo<ResolveExpiryForExcessLotResult | null>(() => {
    if (mode !== "new" || !selectedProduct || !form.productionDate) return null;
    return resolveExpiryForExcessLot({
      productionDate: form.productionDate,
      exp: selectedProduct.exp,
      expiryOffsetDays: selectedProduct.expiry_offset_days,
    });
  }, [form.productionDate, mode, selectedProduct]);

  const calculatedExpiryDate =
    mode === "row"
      ? row?.expiry_date || ""
      : form.manualExpiry
        ? form.manualExpiryDate
        : autoExpiry?.status === "ok"
          ? autoExpiry.expiryDate
          : "";

  const parsedQuantity = parseQuantityInput(form.quantity);
  const quantity = parsedQuantity.value;
  const signedChange =
    mode === "new"
      ? buildSignedChange("add", quantity)
      : buildSignedChange(direction, quantity);
 const trimmedLot = isFrontNew ? FRONT_LOT : form.lotNumber.trim();
  const existingBucket = useMemo(() => {
    if (!form.productId || !trimmedLot) return null;
    return (
      stock.find(
        (bucket) =>
          bucket.product_id === form.productId &&
          bucket.lot_number.trim() === trimmedLot,
      ) || null
    );
  }, [form.productId, stock, trimmedLot]);
  const productionDate =
    existingBucket?.production_date || form.productionDate;
  const expiryDate = existingBucket?.expiry_date || calculatedExpiryDate;

  const baseQuantity =
    mode === "row"
      ? existingBucket?.quantity ?? row?.quantity ?? 0
      : existingBucket?.quantity || 0;
  const remainingQuantity = computeRemaining(baseQuantity, signedChange);

  const offsetLabel =
    selectedProduct?.expiry_offset_days === 0
      ? "ไม่ปรับวัน"
      : selectedProduct?.expiry_offset_days === -1
        ? "ปรับ −1 วัน"
        : "ข้อมูลไม่ถูกต้อง";
  const expiryRuleDescription =
    autoExpiry?.status === "ok"
      ? `คำนวณอัตโนมัติ: วันผลิต + ${autoExpiry.months} เดือน${
          autoExpiry.offsetDays === -1 ? " (ปรับ −1 วัน)" : ""
        }`
      : "";

  const expiryIsValid = (value: string) => {
    try {
      parseCalendarDate(value);
      return true;
    } catch {
      return false;
    }
  };

  const errors = useMemo(() => {
    const next: Record<string, string> = {};
    if (!form.productId) next.product = "กรุณาเลือกสินค้า";
    if (!trimmedLot) next.lot = "กรุณากรอกเลขล็อต";
    if (!productionDate || !expiryIsValid(productionDate)) {
      next.productionDate = "กรุณากรอกวันผลิตที่ถูกต้อง";
    }
    if (!expiryDate || !expiryIsValid(expiryDate)) {
      next.expiryDate = "กรุณากรอกวันหมดอายุที่ถูกต้อง";
    } else if (
      expiryIsValid(productionDate) &&
      expiryDate < productionDate
    ) {
      next.expiryDate = "วันหมดอายุต้องไม่ก่อนวันผลิต";
    }
    if (!quantity || quantity < 1) {
      next.quantity = "กรุณากรอกจำนวนที่มากกว่า 0";
    } else if (remainingQuantity === null) {
      next.quantity =
        mode === "row"
          ? "จำนวนที่ลดต้องไม่เกินยอดคงเหลือ"
          : "ยอดคงเหลือเกินจำนวนสูงสุดที่ระบบรองรับ";
    }
    if (!form.reason.trim()) next.reason = "กรุณากรอกเหตุผล";
    return next;
  }, [
    expiryDate,
    form.productId,
    form.reason,
    mode,
    quantity,
    productionDate,
    remainingQuantity,
    trimmedLot,
  ]);
  const canSubmit = !isSubmitting;

  const adjustmentType =
    mode === "row" || existingBucket
      ? `เพิ่ม/ลดในล็อตที่มีอยู่ (ยอดเดิม ${baseQuantity} ชิ้น)`
      : "สร้างล็อตใหม่";
  const quantitySummary =
    quantity !== null && quantity > 0
      ? `${mode === "row" && direction === "reduce" ? "ลด" : "เพิ่ม"} ${quantity} ชิ้น`
      : "-";
  const summaryRows = [
    [
      "สินค้า",
      selectedProduct
        ? `${selectedProduct.id} - ${selectedProduct.name}`
        : "-",
    ],
    [
      "อายุสินค้า",
      selectedProduct?.exp?.trim()
        ? `${selectedProduct.exp.trim()} เดือน · ${offsetLabel}`
        : "-",
    ],
    ["เลขล็อต", trimmedLot || "-"],
    ["วันผลิต", productionDate ? formatDate(productionDate) : "-"],
    [
      "วันหมดอายุ",
      expiryDate
        ? `${formatDate(expiryDate)} (${
            mode === "row"
              ? "ล็อกจากล็อตเดิม"
              : existingBucket
                ? "ใช้วันที่ตามล็อตเดิม"
              : form.manualExpiry
                ? "กรอกเอง"
                : "อัตโนมัติ"
          })`
        : "-",
    ],
    ["จำนวนที่เพิ่ม/ลด", quantitySummary],
    ["ประเภทรายการ", adjustmentType],
    [
      "ยอดคงเหลือหลังบันทึก",
      remainingQuantity === null ? "-" : `${remainingQuantity} ชิ้น`,
    ],
    ["เหตุผล", form.reason.trim() || "-"],
  ] as const;
  const hasUnsavedChanges =
    mode === "new"
      ? Boolean(
          form.productId ||
            form.lotNumber ||
            form.productionDate ||
            form.manualExpiryDate ||
            form.manualExpiry ||
            form.quantity ||
            form.reason,
        )
      : Boolean(form.quantity || form.reason);

  const setField = <K extends keyof AdjustmentForm>(
    key: K,
    value: AdjustmentForm[K],
  ) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const requestClose = async () => {
    if (isSubmitting) return;
    if (!hasUnsavedChanges) {
      onClose();
      return;
    }
    const result = await AppSwal.fire({
      icon: "question",
      title: "ละทิ้งข้อมูลที่กรอกหรือไม่?",
      text: "ข้อมูลที่กรอกยังไม่ได้บันทึก",
      showCancelButton: true,
      confirmButtonText: "ละทิ้งข้อมูล",
      cancelButtonText: "กลับไปแก้ไข",
      confirmButtonColor: "#0057B8",
      cancelButtonColor: "#64748B",
      returnFocus: false,
    });
    if (result.isConfirmed) onClose();
  };

  const save = async () => {
    if (isSubmitting) return;
    setTouched({
      product: true,
      lot: true,
      productionDate: true,
      expiryDate: true,
      quantity: true,
      reason: true,
    });
    if (Object.keys(errors).length > 0) {
      const first = [
        "product",
        "lot",
        "productionDate",
        "expiryDate",
        "quantity",
        "reason",
      ].find((key) => errors[key]);
      if (first) {
        const field =
          first === "product"
            ? document.querySelector<HTMLInputElement>(
                "#excess-label-product-input",
              )
            : fieldRefs.current[first];
        field?.scrollIntoView({ block: "center" });
        field?.focus();
      }
      return;
    }
    setIsSubmitting(true);
    try {
      const summaryHtml = summaryRows
        .map(
          ([label, value], index) => `
            <div style="display:grid;grid-template-columns:minmax(100px,0.4fr) minmax(0,0.6fr);gap:8px;padding:7px;border-bottom:1px solid #DDEAFE;${index % 2 === 0 ? "background:#F5F9FF;" : "background:#FFFFFF;"}">
              <span style="color:#64748b">${escapeHtml(label)}</span>
              <b style="color:${value === "-" ? "#94a3b8" : "#334155"}">${escapeHtml(value)}</b>
            </div>`,
        )
        .join("");
      const confirmation = await AppSwal.fire({
        icon: "question",
        title: "ยืนยันบันทึกการปรับยอด?",
        html: `<div style="text-align:left;font-size:13px"><div style="padding:6px 0 8px;color:#0057B8"><b>ข้อมูลที่กรอก</b></div><div style="border:1px solid #DDEAFE;background:#F5F9FF;border-radius:10px;overflow:hidden">${summaryHtml}</div></div>`,
        showCancelButton: true,
        confirmButtonText: "✓ ยืนยันบันทึก",
        cancelButtonText: "กลับไปแก้ไข",
        confirmButtonColor: "#0057B8",
        cancelButtonColor: "#64748B",
        returnFocus: false,
      });
      if (!confirmation.isConfirmed) return;

      const saved = await onSubmit({
        productId: form.productId,
        lotNumber: trimmedLot,
        productionDate,
        expiryDate,
        changeQty: signedChange!,
        reason: form.reason.trim(),
      });
      if (saved) onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      id="excess-label-adjustment-modal"
      title={mode === "new" ? "เพิ่มฉลากเกินล็อตใหม่" : "ปรับยอดล็อตฉลากเกิน"}
      onClose={() => void requestClose()}
      size="xl"
    >
      <div className="flex max-h-[calc(90dvh-7rem)] flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pb-3 pr-1">
          <div className="flex items-center gap-3 rounded-2xl bg-[#EAF3FC] p-3 sm:p-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#DDEAFE] text-[#0057B8]">
              {mode === "new" ? (
                <PackagePlus className="h-5 w-5" aria-hidden="true" />
              ) : (
                <PackageCheck className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div>
              <h2 className="text-sm font-black text-[#0057B8]">
                ข้อมูลที่ใช้บันทึก
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {mode === "new"
                  ? "กรอกข้อมูลล็อตและจำนวนฉลากที่ต้องการเพิ่ม"
                  : "ตรวจข้อมูลล็อตเดิม แล้วระบุจำนวนและเหตุผล"}
              </p>
            </div>
          </div>

          <div
            aria-label="คำอธิบายสถานะช่องกรอก"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600"
          >
            <span>
              <span className="font-black text-[#C8102E]">*</span> ต้องกรอก
            </span>
            <span className="rounded-full bg-[#E6F8F4] px-2 py-1 font-bold text-[#008C78]">
              ค่าอัตโนมัติ
            </span>
            <span className="rounded-full border border-[#00B398] bg-white px-2 py-1 font-bold text-[#008C78]">
              กรอกถูกต้องแล้ว
            </span>
          </div>

          {mode === "new" && (
            <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#0057B8]">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#DDEAFE] text-xs font-black text-[#0057B8]">
                  1
                </span>
                เลือกสินค้า
              </h3>
              <ProductCombobox
                products={products}
                value={form.productId}
                onChange={(productId) =>
                  setForm((current) => ({
                    ...current,
                    productId,
                    manualExpiry: false,
                    manualExpiryDate: "",
                  }))
                }
                placeholder="พิมพ์รหัสหรือชื่อสินค้า"
                label={
                  <span>
                    สินค้า <span className="font-black text-[#C8102E]">*</span>
                  </span>
                }
                fieldClassName={fieldStateClass({
                  required: true,
                  filled: Boolean(form.productId),
                  invalid: Boolean(touched.product && errors.product),
                  locked: false,
                })}
                onBlur={() =>
                  setTouched((current) => ({ ...current, product: true }))
                }
              />
              {touched.product && errors.product && (
                <p className="mt-1 text-xs text-[#C8102E]">{errors.product}</p>
              )}
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#0057B8]">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#DDEAFE] text-xs font-black text-[#0057B8]">
                {mode === "new" ? "2" : "1"}
              </span>
              {mode === "new"
                ? "ข้อมูลล็อต"
                : "ข้อมูลล็อต (ล็อกจากล็อตเดิม)"}
            </h3>
            {mode === "row" && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F5F9FF] p-3 text-sm">
                <span className="text-slate-500">สินค้า</span>
                <span className="text-right font-bold text-slate-700">
                  {form.productId} - {selectedProduct?.name || "-"}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 flex min-h-5 items-center justify-between gap-2 text-xs font-bold text-slate-600">
                  <span>
                    เลขล็อต{" "}
                    {mode === "new" && (
                      <span className="font-black text-[#C8102E]">*</span>
                    )}
                  </span>
                  {mode === "row" && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      ล็อกจากล็อตเดิม
                    </span>
                  )}
                </label>
                <input
                  ref={(element) => {
                    fieldRefs.current.lot = element;
                  }}
               value={isFrontNew ? FRONT_LOT : form.lotNumber}
                  readOnly={mode === "row" || isFrontNew}
                  onChange={(event) => setField("lotNumber", event.target.value)}
                  onBlur={() =>
                    setTouched((current) => ({ ...current, lot: true }))
                  }
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors focus:ring-2 focus:ring-[#0057B8]/20 ${fieldStateClass(
                    {
                      required: mode === "new",
                      filled: Boolean(trimmedLot),
                      invalid: Boolean(touched.lot && errors.lot),
                      locked: mode === "row" || isFrontNew,
                    },
                  )}`}
                  placeholder="เลขล็อต"
                />
                {isFrontNew && (
  <p className="mt-1 text-xs text-slate-500">ฉลาก Front ไม่ต้องคีย์ล็อต</p>
)}
                {touched.lot && errors.lot && (
                  <p className="mt-1 text-xs text-[#C8102E]">{errors.lot}</p>
                )}
              </div>
              <div>
                <label className="mb-1 flex min-h-5 items-center justify-between gap-2 text-xs font-bold text-slate-600">
                  <span>
                    วันผลิต{" "}
                    {mode === "new" && (
                      <span className="font-black text-[#C8102E]">*</span>
                    )}
                  </span>
                  {mode === "row" && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      ล็อกจากล็อตเดิม
                    </span>
                  )}
                </label>
                <DateField
                  ref={(element) => {
                    fieldRefs.current.productionDate = element;
                  }}
                  value={form.productionDate}
                  readOnly={mode === "row"}
                  onChange={(productionDate) =>
                    setForm((current) => ({
                      ...current,
                      productionDate,
                      manualExpiry: false,
                      manualExpiryDate: "",
                    }))
                  }
                  onBlur={() =>
                    setTouched((current) => ({
                      ...current,
                      productionDate: true,
                    }))
                  }
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors focus:ring-2 focus:ring-[#0057B8]/20 ${fieldStateClass(
                    {
                      required: mode === "new",
                      filled: Boolean(form.productionDate),
                      invalid: Boolean(
                        touched.productionDate && errors.productionDate,
                      ),
                      locked: mode === "row",
                    },
                  )}`}
                />
                {touched.productionDate && errors.productionDate && (
                  <p className="mt-1 text-xs text-[#C8102E]">
                    {errors.productionDate}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-3">
              <label className="mb-1 flex min-h-5 items-center justify-between gap-2 text-xs font-bold text-slate-600">
                <span>วันหมดอายุ</span>
                {(mode === "row" || !form.manualExpiry) && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                    {mode === "row" ? "ล็อกจากล็อตเดิม" : "อัตโนมัติ"}
                  </span>
                )}
              </label>
              {mode === "row" ? (
              <input
                  ref={(element) => {
                    fieldRefs.current.expiryDate = element;
                  }}
                  value={formatDate(expiryDate)}
                  readOnly
                  className={"w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors " + fieldStateClass({
                    required: false,
                    filled: Boolean(expiryDate),
                    invalid: Boolean(touched.expiryDate && errors.expiryDate),
                    locked: true,
                  })}
                />
              ) : form.manualExpiry ? (
                <DateField
                  ref={(element) => {
                    fieldRefs.current.expiryDate = element;
                  }}
                  value={form.manualExpiryDate}
                  onChange={(value) =>
                    setField("manualExpiryDate", value)
                  }
                  onBlur={() =>
                    setTouched((current) => ({
                      ...current,
                      expiryDate: true,
                    }))
                  }
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors focus:ring-2 focus:ring-[#0057B8]/20 ${fieldStateClass(
                    {
                      required: true,
                      filled: Boolean(form.manualExpiryDate),
                      invalid: Boolean(touched.expiryDate && errors.expiryDate),
                      locked: false,
                    },
                  )}`}
                />
              ) : (
                <input
                  ref={(element) => {
                    fieldRefs.current.expiryDate = element;
                  }}
                  value={expiryDate ? formatDate(expiryDate) : ""}
                  readOnly
                  placeholder={
                    !selectedProduct || !form.productionDate
                      ? "จะคำนวณเมื่อเลือกสินค้าและวันผลิต"
                      : "ไม่สามารถคำนวณวันหมดอายุได้"
                  }
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm outline-none ${fieldStateClass(
                    {
                      required: false,
                      filled: Boolean(expiryDate),
                      invalid: Boolean(touched.expiryDate && errors.expiryDate),
                      locked: true,
                    },
                  )}`}
                />
              )}
              {mode === "new" && expiryRuleDescription && !form.manualExpiry && (
                <p className="mt-1 text-xs text-slate-500">
                  {expiryRuleDescription}
                </p>
              )}
              {mode === "new" &&
                selectedProduct &&
                productValidation?.status === "invalid_product" && (
                  <div className="mt-2 rounded-lg border border-[#F1C400]/40 bg-[#FFF8D6] px-3 py-2 text-xs text-[#A88700]">
                    สินค้านี้ตั้งอายุไม่ครบหรือไม่ถูกต้อง ({productValidation.reason})
                    กรุณาแก้ข้อมูลที่หน้า Product จึงจะคำนวณวันหมดอายุอัตโนมัติได้
                  </div>
                )}
              {mode === "new" &&
                selectedProduct &&
                productValidation?.status === "invalid_product" &&
                !form.manualExpiry && (
                  <button
                    type="button"
                    onClick={() => setField("manualExpiry", true)}
                    className="mt-2 text-xs font-bold text-[#0057B8] underline"
                  >
                    กรอกวันหมดอายุเอง
                  </button>
                )}
              {mode === "new" && form.manualExpiry && (
                <>
                  <div className="mt-2 rounded-lg border border-[#F1C400]/40 bg-[#FFF8D6] px-3 py-2 text-xs text-[#A88700]">
                    ล็อตนี้จะถูกหักโดยออเดอร์ได้ก็ต่อเมื่อวันหมดอายุตรงกับที่ออเดอร์คำนวณได้
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        manualExpiry: false,
                        manualExpiryDate: "",
                      }))
                    }
                    className="mt-2 text-xs font-bold text-[#0057B8] underline"
                  >
                    กลับไปใช้ค่าอัตโนมัติ
                  </button>
                </>
              )}
              {touched.expiryDate && errors.expiryDate && (
                <p className="mt-1 text-xs text-[#C8102E]">
                  {errors.expiryDate}
                </p>
              )}
            </div>
          </section>

          {mode === "new" && existingBucket && (
            <div className="rounded-xl border border-[#0057B8]/30 bg-[#EAF3FC] px-3 py-2 text-xs text-[#0057B8]">
              ล็อตนี้มีอยู่แล้ว (ผลิต {formatDate(existingBucket.production_date)}{" "}
              หมดอายุ {formatDate(existingBucket.expiry_date)}) ยอดจะถูกเพิ่มเข้าล็อตเดิมและใช้วันที่ตามล็อตเดิม
            </div>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#0057B8]">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#DDEAFE] text-xs font-black text-[#0057B8]">
                {mode === "new" ? "3" : "2"}
              </span>
              จำนวนและเหตุผล
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">
                  จำนวน{" "}
                  <span className="font-black text-[#C8102E]">*</span>{" "}
                  {mode === "new"
                    ? "(เพิ่มเป็นจำนวนบวก)"
                    : "(จำนวนเต็มบวก)"}
                </label>
                {mode === "row" && (
                  <div
                    className="mb-2 flex gap-2"
                    aria-label="เลือกประเภทการปรับยอด"
                  >
                    <button
                      type="button"
                      onClick={() => setDirection("add")}
                      className={`flex-1 rounded-lg border py-2 text-xs font-bold ${
                        direction === "add"
                          ? "border-[#0057B8] bg-[#DDEAFE] text-[#0057B8]"
                          : "border-slate-300 text-slate-600"
                      }`}
                    >
                      เพิ่ม
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirection("reduce")}
                      className={`flex-1 rounded-lg border py-2 text-xs font-bold ${
                        direction === "reduce"
                          ? "border-[#0057B8] bg-[#DDEAFE] text-[#0057B8]"
                          : "border-slate-300 text-slate-600"
                      }`}
                    >
                      ลด
                    </button>
                  </div>
                )}
                <input
                  ref={(element) => {
                    fieldRefs.current.quantity = element;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.quantity}
                  onChange={(event) => {
                    const raw = event.target.value;
                    const result = parseQuantityInput(raw);
                    if (!result.accepted) {
                      setQuantityWarning("กรอกได้เฉพาะจำนวนเต็มบวก");
                      return;
                    }
                    setQuantityWarning("");
                    setField("quantity", result.sanitized);
                  }}
                  onPaste={(event) => {
                    event.preventDefault();
                    const raw = event.clipboardData.getData("text");
                    const result = parseQuantityInput(raw);
                    if (!result.accepted) {
                      setQuantityWarning("กรอกได้เฉพาะจำนวนเต็มบวก");
                      return;
                    }
                    setQuantityWarning("");
                    setField("quantity", result.sanitized);
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "-" ||
                      event.key === "+" ||
                      event.key === "e" ||
                      event.key === "E" ||
                      event.key === "." ||
                      event.key === "," ||
                      event.key === " "
                    ) {
                      event.preventDefault();
                      setQuantityWarning("กรอกได้เฉพาะจำนวนเต็มบวก");
                    }
                  }}
                  onBlur={() =>
                    setTouched((current) => ({ ...current, quantity: true }))
                  }
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors focus:ring-2 focus:ring-[#0057B8]/20 ${fieldStateClass(
                    {
                      required: true,
                      filled: Boolean(form.quantity),
                      invalid: Boolean(
                        touched.quantity &&
                          (quantityWarning || errors.quantity),
                      ),
                      locked: false,
                    },
                  )}`}
                  placeholder="เช่น 10"
                />
                {quantityWarning && (
                  <p className="mt-1 text-xs text-[#C8102E]">
                    {quantityWarning}
                  </p>
                )}
                {touched.quantity && !quantityWarning && errors.quantity && (
                  <p className="mt-1 text-xs text-[#C8102E]">{errors.quantity}</p>
                )}
                {mode === "row" && (
                  <div className="mt-2 space-y-1 text-xs text-slate-500">
                    <p>
                      ยอดคงเหลือปัจจุบัน {baseQuantity} ชิ้น (ลดได้สูงสุด{" "}
                      {baseQuantity} ชิ้น)
                    </p>
                    {direction === "reduce" && baseQuantity > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setField("quantity", String(baseQuantity));
                          setQuantityWarning("");
                        }}
                        className="font-bold text-[#0057B8]"
                      >
                        ลดทั้งหมด
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">
                  เหตุผล <span className="font-black text-[#C8102E]">*</span>
                </label>
                <textarea
                  ref={(element) => {
                    fieldRefs.current.reason = element;
                  }}
                  value={form.reason}
                  onChange={(event) => setField("reason", event.target.value)}
                  onBlur={() =>
                    setTouched((current) => ({ ...current, reason: true }))
                  }
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors focus:ring-2 focus:ring-[#0057B8]/20 ${fieldStateClass(
                    {
                      required: true,
                      filled: Boolean(form.reason.trim()),
                      invalid: Boolean(touched.reason && errors.reason),
                      locked: false,
                    },
                  )}`}
                  rows={2}
                  placeholder="ระบุเหตุผลการปรับยอด"
                />
                {touched.reason && errors.reason && (
                  <p className="mt-1 text-xs text-[#C8102E]">{errors.reason}</p>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-3 text-[12.5px] shadow-sm sm:p-4">
            <h3 className="mb-2 font-bold text-[#0057B8]">ข้อมูลที่กรอก</h3>
            <dl>
              {summaryRows.map(([label, value]) => (
                <div
                  key={label}
                  className="grid grid-cols-[minmax(100px,0.4fr)_minmax(0,0.6fr)] items-baseline gap-3 border-b border-slate-200/70 py-2 last:border-b-0"
                >
                  <dt className="text-slate-500">{label}</dt>
                  <dd
                    className={`break-words text-right font-bold ${
                      value === "-" ? "text-slate-400" : "text-slate-700"
                    }`}
                  >
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <div className="sticky bottom-0 flex shrink-0 gap-3 border-t border-slate-200 bg-white pt-3">
          <button
            type="button"
            onClick={() => void requestClose()}
            disabled={isSubmitting}
            className="flex-1 rounded-xl bg-slate-100 py-3 text-xs font-bold text-slate-600 transition hover:bg-slate-200 disabled:opacity-50"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!canSubmit}
            className="flex-1 rounded-xl bg-[#0057B8] py-3 text-xs font-bold text-white shadow-md transition hover:bg-[#0057B8]/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? "กำลังบันทึก..." : "บันทึก"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
