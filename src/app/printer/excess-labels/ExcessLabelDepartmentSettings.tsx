"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import Swal from "sweetalert2";
import Modal from "../components/Modal";
import { supabase } from "@/lib/supabase";
import { mapExcessLabelError } from "@/lib/excessLabel";
import {
  countEnabled,
  diffDepartmentAccess,
  type DepartmentAccess,
} from "@/lib/excessLabelDepartments";

const AppSwal = Swal.mixin({
  confirmButtonColor: "#0057B8",
  cancelButtonColor: "#64748B",
  confirmButtonText: "รับทราบ",
});

type DepartmentRow = DepartmentAccess & {
  name: string;
  value: string;
  is_active: boolean;
};

type SaveReport = {
  succeeded: string[];
  failed: Array<{ code: string; message: string }>;
  reloadFailed: boolean;
};

type Props = {
  onClose: () => void;
};

async function fetchDepartmentRows(): Promise<DepartmentRow[]> {
  const { data, error } = await supabase
    .from("departments")
    .select("code,name,value,is_active,can_use_excess_labels")
    .eq("is_active", true)
    .order("code", { ascending: true });
  if (error) throw error;
  return (data || []) as DepartmentRow[];
}

function toDepartmentAccessDraft(rows: DepartmentRow[]): DepartmentAccess[] {
  return rows.map(({ code, can_use_excess_labels }) => ({
    code,
    can_use_excess_labels,
  }));
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export default function ExcessLabelDepartmentSettings({ onClose }: Props) {
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [draft, setDraft] = useState<DepartmentAccess[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveReport, setSaveReport] = useState<SaveReport | null>(null);

  const loadDepartments = useCallback(async () => {
    try {
      const rows = await fetchDepartmentRows();
      setLoadError("");
      setDepartments(rows);
      setDraft(toDepartmentAccessDraft(rows));
      return true;
    } catch (error) {
      setLoadError(mapExcessLabelError(error));
      return false;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchDepartmentRows()
      .then((rows) => {
        if (!active) return;
        setLoadError("");
        setDepartments(rows);
        setDraft(toDepartmentAccessDraft(rows));
      })
      .catch((error: unknown) => {
        if (active) setLoadError(mapExcessLabelError(error));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const changes = useMemo(
    () => diffDepartmentAccess(departments, draft),
    [departments, draft],
  );
  const hasChanges = changes.enable.length > 0 || changes.disable.length > 0;
  const enabledCount = countEnabled(draft);

  const toggleDepartment = (code: string) => {
    setDraft((current) =>
      current.map((department) =>
        department.code === code
          ? {
              ...department,
              can_use_excess_labels: !department.can_use_excess_labels,
            }
          : department,
      ),
    );
    setSaveReport(null);
  };

  const requestClose = async () => {
    if (isSaving) return;
    if (!hasChanges) {
      onClose();
      return;
    }

    const result = await AppSwal.fire({
      icon: "question",
      title: "ละทิ้งการเปลี่ยนแปลงหรือไม่?",
      text: "การตั้งค่าที่แก้ไขยังไม่ได้บันทึก",
      showCancelButton: true,
      confirmButtonText: "ละทิ้งการเปลี่ยนแปลง",
      cancelButtonText: "กลับไปแก้ไข",
      returnFocus: false,
    });
    if (result.isConfirmed) onClose();
  };

  const save = async () => {
    if (!hasChanges || isSaving) return;

    const departmentName = (code: string) => {
      const department = departments.find((item) => item.code === code);
      return department ? `${department.code} ${department.name}` : code;
    };
    const listNames = (codes: string[]) =>
      codes.length > 0
        ? codes.map((code) => escapeHtml(departmentName(code))).join(", ")
        : "ไม่มี";
    const orderedChanges = [
      ...changes.enable.map((code) => ({ code, enabled: true })),
      ...changes.disable.map((code) => ({ code, enabled: false })),
    ].sort((left, right) =>
      left.code < right.code ? -1 : left.code > right.code ? 1 : 0,
    );
    const noDepartmentEnabled = enabledCount === 0;

    const confirmation = await AppSwal.fire({
      icon: noDepartmentEnabled ? "warning" : "question",
      title: "ยืนยันบันทึกการตั้งค่า?",
      html: `
        <div style="text-align:left;font-size:13px;">
          <div><b>เปิดสิทธิ์:</b> ${listNames(changes.enable)}</div>
          <div style="margin-top:6px;"><b>ปิดสิทธิ์:</b> ${listNames(changes.disable)}</div>
          ${
            noDepartmentEnabled
              ? '<div style="margin-top:10px;border:1px solid #F1C400;border-radius:8px;background:#FFF8D6;padding:8px;color:#A88700;font-weight:700;">จะไม่มีแผนกใดตัดฉลากเกินได้</div>'
              : ""
          }
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: "บันทึก",
      cancelButtonText: "ยกเลิก",
      returnFocus: false,
    });
    if (!confirmation.isConfirmed) return;

    setIsSaving(true);
    setSaveReport(null);
    const succeeded: string[] = [];
    const failed: SaveReport["failed"] = [];

    try {
      for (const change of orderedChanges) {
        try {
          const { error } = await supabase.rpc(
            "set_department_excess_label_access",
            {
              p_code: change.code,
              p_enabled: change.enabled,
            },
          );
          if (error) throw error;
          succeeded.push(change.code);
        } catch (error) {
          failed.push({
            code: change.code,
            message: mapExcessLabelError(error),
          });
        }
      }

      setIsLoading(true);
      setLoadError("");
      const reloaded = await loadDepartments();
      if (failed.length > 0 || !reloaded) {
        setSaveReport({
          succeeded,
          failed,
          reloadFailed: !reloaded,
        });
        return;
      }

      await AppSwal.fire({
        icon: "success",
        title: "บันทึกการตั้งค่าแล้ว",
        text: `บันทึกสิทธิ์สำเร็จ ${succeeded.length} แผนก`,
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      id="excess-label-department-settings"
      size="xl"
      title="ตั้งค่าแผนกที่ใช้ฉลากเกิน"
      onClose={() => void requestClose()}
    >
      <div className="-mx-5 -my-4 flex max-h-[calc(90dvh-5rem)] flex-col sm:-mx-6">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          <div className="rounded-xl border border-[#0057B8]/20 bg-[#EAF3FC] px-3 py-3 text-xs leading-relaxed text-[#0057B8] sm:text-sm">
            แผนกที่เปิดสิทธิ์เท่านั้นที่ตัดฉลากเกินได้ตอนบันทึกผลผลิต
            แผนกอื่นตัดกระดาษเต็มจำนวน
            (ฉลากเกินที่เหลือจากการผลิตยังเก็บเข้าคลังตามปกติ)
            ยกเลิก/แก้ไขรายการเดิมไม่ได้รับผลกระทบ
          </div>

          {loadError && (
            <div
              role="alert"
              className="rounded-xl border border-[#C8102E]/30 bg-[#FCEAEC] p-3 text-sm text-[#C8102E]"
            >
              <p>โหลดรายการแผนกไม่สำเร็จ: {loadError}</p>
              <button
                type="button"
                        onClick={() => {
                          setIsLoading(true);
                          void loadDepartments();
                        }}
                disabled={isLoading || isSaving}
                className="mt-2 inline-flex items-center gap-2 rounded-lg border border-[#C8102E]/40 bg-white px-3 py-2 font-bold text-[#C8102E] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
                />
                ลองใหม่
              </button>
            </div>
          )}

          {isLoading ? (
            <div
              aria-live="polite"
              className="space-y-3"
              aria-label="กำลังโหลดรายการแผนก"
            >
              <p className="text-sm font-bold text-slate-500">
                กำลังโหลดรายการแผนก...
              </p>
              {Array.from({ length: 3 }, (_, index) => (
                <div
                  key={index}
                  className="h-[68px] animate-pulse rounded-xl border border-slate-200 bg-slate-50"
                />
              ))}
            </div>
          ) : !loadError ? (
            <>
              <div className="space-y-2">
                {departments.map((department) => {
                  const draftDepartment = draft.find(
                    (item) => item.code === department.code,
                  );
                  const enabled =
                    draftDepartment?.can_use_excess_labels ?? false;
                  const changed =
                    enabled !== department.can_use_excess_labels;

                  return (
                    <div
                      key={department.code}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                        changed
                          ? "border-[#F1C400]/60 bg-[#FFF8D6]/30"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="shrink-0 rounded-full bg-[#DDEAFE] px-2.5 py-1 text-xs font-black text-[#0057B8]">
                          {department.code}
                        </span>
                        <span className="truncate text-sm font-bold text-slate-700">
                          {department.name}
                        </span>
                        {changed && (
                          <span className="shrink-0 rounded-full bg-[#FFF8D6] px-2 py-0.5 text-[10px] font-bold text-[#A88700]">
                            แก้ไข
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`hidden text-xs font-bold sm:inline ${
                            enabled ? "text-[#008C78]" : "text-slate-500"
                          }`}
                        >
                          {enabled ? "ใช้ฉลากเกินได้" : "ไม่ใช้"}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`${department.code} ${department.name}: ${
                            enabled ? "ใช้ฉลากเกินได้" : "ไม่ใช้"
                          }`}
                          disabled={isSaving}
                          onClick={() => toggleDepartment(department.code)}
                          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#0057B8]/40 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                            enabled ? "bg-[#00B398]" : "bg-slate-300"
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                              enabled ? "translate-x-6" : "translate-x-1"
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {departments.length === 0 && (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
                    ไม่มีแผนกที่เปิดใช้งาน
                  </p>
                )}
              </div>

              <p className="text-center text-xs font-bold text-slate-600">
                เปิดสิทธิ์ {enabledCount} จาก {departments.length} แผนก
              </p>
            </>
          ) : null}

          {saveReport && (
            <div
              role="status"
              className={`rounded-xl border p-3 text-sm ${
                saveReport.failed.length > 0 || saveReport.reloadFailed
                  ? "border-[#C8102E]/30 bg-[#FCEAEC] text-[#C8102E]"
                  : "border-[#00B398]/30 bg-[#E6F8F4] text-[#008C78]"
              }`}
            >
              <p className="font-black">
                {saveReport.reloadFailed
                  ? "บันทึกแล้ว แต่โหลดรายการล่าสุดไม่สำเร็จ"
                  : saveReport.failed.length > 0
                    ? "บันทึกบางแผนกไม่สำเร็จ"
                    : "บันทึกสิทธิ์แล้ว"}
              </p>
              <p className="mt-1">
                สำเร็จ:{" "}
                {saveReport.succeeded.length > 0
                  ? saveReport.succeeded.join(", ")
                  : "ไม่มี"}
              </p>
              <p className="mt-1">
                ไม่สำเร็จ:{" "}
                {saveReport.failed.length > 0
                  ? saveReport.failed
                      .map(({ code, message }) => `${code} — ${message}`)
                      .join("; ")
                  : saveReport.reloadFailed
                    ? "โหลดข้อมูลจากฐานข้อมูลไม่สำเร็จ"
                    : "ไม่มี"}
              </p>
            </div>
          )}
        </div>

        <div className="sticky bottom-0 flex shrink-0 flex-col-reverse gap-2 border-t border-slate-200 bg-white px-5 py-3 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={() => void requestClose()}
            disabled={isSaving}
            className="rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50 sm:min-w-24"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!hasChanges || isLoading || isSaving || Boolean(loadError)}
            className="rounded-lg bg-[#0057B8] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#004A9F] disabled:cursor-not-allowed disabled:opacity-50 sm:min-w-24"
          >
            {isSaving ? "กำลังบันทึก..." : "บันทึก"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
