"use client";

import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Swal from "sweetalert2";
import MintKpiPanel from "../paper-report/MintKpiPanel";
import { exportKpiExcel } from "./exportKpiExcel";
import LabelKpiCard from "./LabelKpiCard";
import PaperWasteKpiCard from "./PaperWasteKpiCard";
import UrgentKpiCard from "./UrgentKpiCard";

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

export default function KpiPage() {
  const router = useRouter();
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth());
  const [year, setYear] = useState(now.getFullYear());
  const [firstYear, setFirstYear] = useState(now.getFullYear());
  const [allowed, setAllowed] = useState(false);

  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportKpiExcel(year);
    } catch {
      await Swal.fire({
        icon: "error",
        title: "ส่งออกไม่สำเร็จ",
        text: "กรุณาลองใหม่อีกครั้ง",
      });
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    const init = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return router.push("/login");

      const { data: user } = await supabase
        .from("users")
        .select("role")
        .eq("id", session.user.id)
        .single();
      if (
        !["moderator", "assistant_moderator", "operator"].includes(user?.role)
      ) {
        return router.replace("/printer/dashboard");
      }
      setAllowed(true);

      const { data: first } = await supabase
        .from("orders")
        .select("created_at")
        .order("created_at")
        .limit(1)
        .maybeSingle();
      if (first) setFirstYear(new Date(first.created_at).getFullYear());
    };
    void init();
  }, [router]);

  if (!allowed) return null;

  const years = Array.from(
    { length: now.getFullYear() - firstYear + 1 },
    (_, i) => now.getFullYear() - i,
  );
  const selectCls =
    "rounded-lg border border-[#D9E1E2] bg-white px-3 py-2.5 text-sm font-semibold text-[#101820]";

  return (
    <div className="space-y-6 text-[#101820]">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-black text-[#00263A]">KPI</h1>
        <div className="flex gap-2">
          <select
            aria-label="เดือน"
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className={`${selectCls} flex-1`}
          >
            {MONTHS.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="ปี"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className={selectCls}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="rounded-lg bg-[#0057B8] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {exporting ? "กำลังส่งออก..." : "Excel"}
          </button>
        </div>
      </header>

      <LabelKpiCard year={year} month={month} />
     <MintKpiPanel
  revision={0}
  selectedMonth={`${year}-${String(month + 1).padStart(2, "0")}`}
  readOnly
/>
      <UrgentKpiCard year={year} month={month} />
      <PaperWasteKpiCard year={year} month={month} />
    </div>
  );
}
