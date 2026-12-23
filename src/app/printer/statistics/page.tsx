"use client";

import { loadPaperUsage, type PaperUsageRow } from "@/lib/paperUsage";
import { getStatisticsOrderNote } from "@/lib/statisticsExcel";
import { calculateStatisticsMetrics } from "@/lib/statisticsMetrics";
import { supabase } from "@/lib/supabase";
import ExcelJS from "exceljs";
import { Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Swal from "sweetalert2";
import PaperWasteKpiCard from "./PaperWasteKpiCard";
import PeakTimeExplorer from "./PeakTimeExplorer";
import StatisticsSkeleton from "./skeleton-loading-statistics";
import UrgentKpiCard from "./UrgentKpiCard";

export interface OrderInterface {
  id: number;
  order_date: string;
  order_time: string;
  order_datetime: string;
  lot_number: string;
  product_id: string;
  product_name: string;
  product_exp: string;
  production_date: string;
  expiry_date: string;
  quantity: number;
  notes?: string | null;
  created_by: string;
  created_by_department?: string;
  order_type?: string;
  is_verified: boolean;
  is_cancelled?: boolean;
  edit_summary?: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
  created_at: string;
}

const sumValues = (o: Record<string, number>) =>
  Object.values(o).reduce((s, v) => s + v, 0);

export default function StatisticsPage() {
  const [orders, setOrders] = useState<OrderInterface[]>([]);
  const [paperUsage, setPaperUsage] = useState<PaperUsageRow[]>([]);
  const [paperUsageError, setPaperUsageError] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<number>(
    new Date().getMonth(),
  );
  const [selectedYear, setSelectedYear] = useState<number>(
    new Date().getFullYear(),
  );
  const [isLoading, setIsLoading] = useState(false);
  const [availableDates, setAvailableDates] = useState<
    { year: number; month: number }[]
  >([]);

  const router = useRouter();

  useEffect(() => {
    const checkAuth = async () => {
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
      if (data?.role === "user") {
        Swal.fire({
          icon: "error",
          title: "ไม่มีสิทธิ์เข้าถึง",
          text: "บทบาทของคุณไม่สามารถเข้าถึงหน้าสถิติย้อนหลังได้ เด้งกลับไปยังหน้าต่างหลัก",
          timer: 3000,
          showConfirmButton: false,
        });
        router.push("/printer/dashboard");
      }
    };
    checkAuth();

    const loadAvailableDates = async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("created_at");
      if (data && !error) {
        const dates = data.map((d) => new Date(d.created_at));
        const uniqueDates = new Set(
          dates.map((d) => `${d.getFullYear()}-${d.getMonth()}`),
        );
        const parsed = Array.from(uniqueDates).map((str) => {
          const [year, month] = str.split("-");
          return { year: parseInt(year), month: parseInt(month) };
        });

        parsed.sort((a, b) => {
          if (a.year !== b.year) return b.year - a.year;
          return b.month - a.month;
        });

        setAvailableDates(parsed);

        if (parsed.length > 0) {
          const currentSelected = parsed.find(
            (d) =>
              d.year === new Date().getFullYear() &&
              d.month === new Date().getMonth(),
          );
          if (!currentSelected) {
            setSelectedYear(parsed[0].year);
            setSelectedMonth(parsed[0].month);
          }
        }
      }
    };
    loadAvailableDates();
  }, [router]);

  useEffect(() => {
    if (availableDates.length > 0) {
      const validMonths = availableDates
        .filter((d) => d.year === selectedYear)
        .map((d) => d.month);
      if (validMonths.length > 0 && !validMonths.includes(selectedMonth)) {
        setSelectedMonth(Math.max(...validMonths));
      }
    }
  }, [selectedYear, availableDates, selectedMonth]);

  const loadHistoricalOrders = async () => {
    setIsLoading(true);
    try {
      const startOfMonth = new Date(selectedYear, selectedMonth, 1);
      const endOfMonth = new Date(
        selectedYear,
        selectedMonth + 1,
        0,
        23,
        59,
        59,
        999,
      );

      const startIso = startOfMonth.toISOString();
      const endIso = endOfMonth.toISOString();

      const [ordersRes, paper] = await Promise.all([
        supabase
          .from("orders")
          .select("*")
          .gte("created_at", startIso)
          .lte("created_at", endIso)
          .order("created_at", { ascending: false }),
        loadPaperUsage(startIso, endIso),
      ]);

      if (ordersRes.error) throw ordersRes.error;
      if (ordersRes.data) setOrders(ordersRes.data as OrderInterface[]);

      setPaperUsage(paper.rows);
      setPaperUsageError(paper.error);
    } catch (error) {
      console.error("Error loading historical orders:", error);
      Swal.fire({
        icon: "error",
        title: "โหลดข้อมูลไม่สำเร็จ",
        text: "กรุณาลองใหม่อีกครั้ง",
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadHistoricalOrders();
  }, [selectedMonth, selectedYear]);

  const paperMatrix = useMemo(() => {
    const byDept: Record<string, Record<string, number>> = {};
    const colTotals: Record<string, number> = {};

    paperUsage.forEach((r) => {
      const used = Number(r.good_a3 || 0) + Number(r.waste_a3 || 0);
      if (used <= 0) return;
      if (!byDept[r.department]) byDept[r.department] = {};
      byDept[r.department][r.paper_type] =
        (byDept[r.department][r.paper_type] || 0) + used;
      colTotals[r.paper_type] = (colTotals[r.paper_type] || 0) + used;
    });

    const types = Object.keys(colTotals).sort();
    const depts = Object.keys(byDept).sort(
      (a, b) => sumValues(byDept[b]) - sumValues(byDept[a]),
    );

    return {
      types,
      depts,
      byDept,
      colTotals,
      grandTotal: sumValues(colTotals),
    };
  }, [paperUsage]);

  const paperDeptChartData = useMemo(
    () =>
      paperMatrix.depts.map((dept) => ({
        name: dept,
        total: sumValues(paperMatrix.byDept[dept]),
      })),
    [paperMatrix],
  );

  const paperTypeChartData = useMemo(
    () =>
      paperMatrix.types
        .map((t) => ({ name: t, total: paperMatrix.colTotals[t] ?? 0 }))
        .sort((x, y) => y.total - x.total),
    [paperMatrix],
  );

  const paperWasteMatrix = useMemo(() => {
    const byDept: Record<
      string,
      { good: number; waste: number; total: number }
    > = {};

    paperUsage.forEach((r) => {
      const good = Number(r.good_a3 || 0);
      const waste = Number(r.waste_a3 || 0);
      const total = good + waste;
      if (total <= 0) return;

      if (!byDept[r.department]) {
        byDept[r.department] = { good: 0, waste: 0, total: 0 };
      }
      byDept[r.department].good += good;
      byDept[r.department].waste += waste;
      byDept[r.department].total += total;
    });

    const rows = Object.entries(byDept)
      .map(([name, v]) => ({
        name,
        good: v.good,
        waste: v.waste,
        total: v.total,
        wasteRate: v.total > 0 ? (v.waste / v.total) * 100 : 0,
      }))
      .sort((a, b) => b.waste - a.waste);

    const totalGood = rows.reduce((s, r) => s + r.good, 0);
    const totalWaste = rows.reduce((s, r) => s + r.waste, 0);
    const grandTotal = totalGood + totalWaste;

    return {
      rows,
      totalGood,
      totalWaste,
      grandTotal,
      totalWasteRate: grandTotal > 0 ? (totalWaste / grandTotal) * 100 : 0,
    };
  }, [paperUsage]);

  const getChartData = () => {
    const departmentOrders: { [key: string]: number } = {};

    orders.forEach((order) => {
      const dept = order.created_by_department
        ? order.created_by_department.split(" ")[0]
        : "ไม่ระบุ";
      departmentOrders[dept] = (departmentOrders[dept] || 0) + 1;
    });

    return Object.entries(departmentOrders)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  };

  const getQuantityChartData = () => {
    const departmentQty: { [key: string]: number } = {};

    orders.forEach((order) => {
      const dept = order.created_by_department
        ? order.created_by_department.split(" ")[0]
        : "ไม่ระบุ";
      departmentQty[dept] = (departmentQty[dept] || 0) + (order.quantity || 0);
    });

    return Object.entries(departmentQty)
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total);
  };

  const quantityChartData = getQuantityChartData();
  const {
    totalQuantity,
    activeOrderCount,
    hourlyOrderData,
    dailyOrderData,
    peakDayData,
    averageOrdersPerDay,
    averageOrdersPerActiveHour,
    busiestDay,
    busiestHour,
    totalCancelled,
    cancellationRate,
  } = calculateStatisticsMetrics(orders);

  const getCancelChartData = () => {
    const cancelledOrders = orders.filter((o) => o.is_cancelled);

    const deptCancel: { [key: string]: number } = {};
    cancelledOrders.forEach((order) => {
      const dept = order.created_by_department
        ? order.created_by_department.split(" ")[0]
        : "ไม่ระบุ";
      deptCancel[dept] = (deptCancel[dept] || 0) + 1;
    });

    return Object.entries(deptCancel)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  };

  const cancelChartData = getCancelChartData();
  const cancelRate = cancellationRate.toFixed(1);

  const chartData = getChartData();
  const COLORS = [
    "#0057B8",
    "#00B398",
    "#F1C400",
    "#C8102E",
    "#00AEC7",
    "#00AEC7",
    "#FF6A13",
  ];

  const ALL_MONTHS = [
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

  const availableYears = Array.from(new Set(availableDates.map((d) => d.year)));
  const years =
    availableYears.length > 0 ? availableYears : [new Date().getFullYear()];

  const availableMonths = availableDates
    .filter((d) => d.year === selectedYear)
    .map((d) => d.month);
  const months =
    availableMonths.length > 0 ? availableMonths : [new Date().getMonth()];
  const selectedMonthName =
    ALL_MONTHS[selectedMonth] || ALL_MONTHS[new Date().getMonth()];

  const exportExcel = async () => {
    if (orders.length === 0) return;

    const deptQty: { [key: string]: number } = {};
    orders.forEach((order) => {
      const dept = order.created_by_department || "ไม่ระบุหน่วยงาน";
      deptQty[dept] = (deptQty[dept] || 0) + (order.quantity || 0);
    });
    const quantityChartData = Object.entries(deptQty)
      .map(([name, total]) => ({ name, value: total }))
      .sort((a, b) => b.value - a.value);

    const totalQuantity = orders.reduce((sum, o) => sum + (o.quantity || 0), 0);
    const monthNamesEn = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const wb = new ExcelJS.Workbook();

    const ws1 = wb.addWorksheet("รายการคำสั่งพิมพ์");
    ws1.columns = [
      { header: "ลำดับ", key: "no", width: 6 },
      { header: "วันที่สั่ง", key: "date", width: 14 },
      { header: "เวลาสั่ง", key: "time", width: 10 },
      { header: "ประเภทคำสั่ง", key: "order_type", width: 16 },
      { header: "เลขลอต", key: "lot", width: 16 },
      { header: "รหัสสินค้า", key: "product_id", width: 14 },
      { header: "ชื่อสินค้า", key: "product_name", width: 30 },
      { header: "จำนวน", key: "quantity", width: 8 },
      { header: "วันที่ผลิต", key: "mfg", width: 14 },
      { header: "วันหมดอายุ", key: "exp", width: 14 },
      { header: "อายุผลิตภัณฑ์", key: "shelf_life", width: 14 },
      { header: "ผู้สั่ง", key: "created_by", width: 20 },
      { header: "หน่วยงาน", key: "dept", width: 16 },
      { header: "หมายเหตุ", key: "notes", width: 40 },
      { header: "สถานะ", key: "status", width: 16 },
      { header: "ผู้ตรวจสอบ", key: "verified_by", width: 20 },
      { header: "เวลาตรวจสอบ", key: "verified_at", width: 20 },
    ];
    ws1.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF3B82F6" },
      };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = {
        top: { style: "thin" },
        bottom: { style: "thin" },
        left: { style: "thin" },
        right: { style: "thin" },
      };
    });
    orders.forEach((order, index) => {
      const row = ws1.addRow({
        no: index + 1,
        date: new Date(order.created_at).toLocaleDateString("th-TH", {
          timeZone: "Asia/Bangkok",
        }),
        time: new Date(order.created_at).toLocaleTimeString("th-TH", {
          timeZone: "Asia/Bangkok",
          hour: "2-digit",
          minute: "2-digit",
        }),
        order_type: order.order_type || "ไม่ระบุ",
        lot: order.lot_number,
        product_id: order.product_id,
        product_name: order.product_name,
        quantity: order.quantity,
        mfg: order.production_date,
        exp: order.expiry_date,
        shelf_life: order.product_exp,
        created_by: order.created_by,
        dept: order.created_by_department || "ไม่ระบุ",
        notes: getStatisticsOrderNote(order),
        status: order.is_verified ? "ตรวจสอบแล้ว" : "รอดำเนินการ",
        verified_by: order.verified_by || "-",
        verified_at: order.verified_at
          ? new Date(order.verified_at).toLocaleString("th-TH", {
              timeZone: "Asia/Bangkok",
            })
          : "-",
      });
      row.getCell("notes").alignment = { vertical: "top", wrapText: true };
    });

    const ws2 = wb.addWorksheet("สรุปตามหน่วยงาน");
    ws2.columns = [
      { header: "ลำดับ", key: "no", width: 6 },
      { header: "หน่วยงาน", key: "dept", width: 24 },
      { header: "จำนวนคำสั่ง", key: "count", width: 14 },
      { header: "สัดส่วน (%)", key: "percent", width: 14 },
    ];
    ws2.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF8B5CF6" },
      };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = {
        top: { style: "thin" },
        bottom: { style: "thin" },
        left: { style: "thin" },
        right: { style: "thin" },
      };
    });
    chartData.forEach((item, index) => {
      ws2.addRow({
        no: index + 1,
        dept: item.name,
        count: item.count,
        percent: ((item.count / orders.length) * 100).toFixed(2) + "%",
      });
    });

    const wsTimingDaily = wb.addWorksheet("สรุปตามวันและช่วงเวลา");
    wsTimingDaily.columns = [
      { header: "วันที่", key: "date", width: 16 },
      { header: "คำสั่งที่ใช้งาน", key: "orders", width: 18 },
      { header: "ชิ้นงานรวม", key: "quantity", width: 16 },
      { header: "ช่วงเวลาที่พีค", key: "peakHour", width: 18 },
      { header: "คำสั่งช่วงพีค", key: "peakOrders", width: 18 },
    ];
    wsTimingDaily.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF0891B2" },
      };
      cell.alignment = { horizontal: "center", vertical: "middle" };
    });
    dailyOrderData.forEach((row) => wsTimingDaily.addRow(row));

    const wsTimingHourly = wb.addWorksheet("สรุปรายชั่วโมง");
    wsTimingHourly.columns = [
      { header: "ช่วงเวลา", key: "label", width: 16 },
      { header: "คำสั่งที่ใช้งาน", key: "orders", width: 18 },
      { header: "ชิ้นงานรวม", key: "quantity", width: 16 },
    ];
    wsTimingHourly.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF7C3AED" },
      };
      cell.alignment = { horizontal: "center", vertical: "middle" };
    });
    hourlyOrderData.forEach((row) =>
      wsTimingHourly.addRow({
        label: row.label,
        orders: row.orders,
        quantity: row.quantity,
      }),
    );

    if (paperMatrix.depts.length > 0) {
      const wsPaper = wb.addWorksheet("กระดาษรายแผนก");
      wsPaper.columns = [
        { header: "แผนก", key: "dept", width: 20 },
        ...paperMatrix.types.map((t, i) => ({
          header: t,
          key: `t${i}`,
          width: 26,
        })),
        { header: "รวม (ใบ A3)", key: "total", width: 16 },
      ];
      wsPaper.getRow(1).eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF00B398" },
        };
        cell.alignment = {
          horizontal: "center",
          vertical: "middle",
          wrapText: true,
        };
        cell.border = {
          top: { style: "thin" },
          bottom: { style: "thin" },
          left: { style: "thin" },
          right: { style: "thin" },
        };
      });

      paperMatrix.depts.forEach((dept) => {
        const row: Record<string, string | number> = {
          dept,
          total: sumValues(paperMatrix.byDept[dept]),
        };

        paperMatrix.types.forEach((t, i) => {
          const v = paperMatrix.byDept[dept][t];
          if (v) row[`t${i}`] = v;
        });
        wsPaper.addRow(row);
      });

      const totalRowData: Record<string, string | number> = {
        dept: "รวมทั้งหมด",
        total: paperMatrix.grandTotal,
      };
      paperMatrix.types.forEach((t, i) => {
        totalRowData[`t${i}`] = paperMatrix.colTotals[t] ?? 0;
      });
      wsPaper.addRow(totalRowData).font = { bold: true };
    }

    if (paperWasteMatrix.rows.length > 0) {
      const wsWaste = wb.addWorksheet("กระดาษเสียรายแผนก");
      wsWaste.columns = [
        { header: "แผนก", key: "name", width: 22 },
        { header: "กระดาษดี (ใบ A3)", key: "good", width: 18 },
        { header: "กระดาษเสีย (ใบ A3)", key: "waste", width: 18 },
        { header: "รวมทั้งหมด (ใบ A3)", key: "total", width: 18 },
        { header: "อัตราการเสีย (%)", key: "wasteRate", width: 16 },
      ];
      wsWaste.getRow(1).eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFC8102E" },
        };
        cell.alignment = { horizontal: "center", vertical: "middle" };
      });

      paperWasteMatrix.rows.forEach((r) => {
        wsWaste.addRow({
          name: r.name,
          good: r.good,
          waste: r.waste,
          total: r.total,
          wasteRate: `${r.wasteRate.toFixed(1)}%`,
        });
      });

      wsWaste.addRow({
        name: "รวมทั้งหมด",
        good: paperWasteMatrix.totalGood,
        waste: paperWasteMatrix.totalWaste,
        total: paperWasteMatrix.grandTotal,
        wasteRate: `${paperWasteMatrix.totalWasteRate.toFixed(1)}%`,
      }).font = { bold: true };
    }

    const drawBarChart = (
      title: string,
      subtitle: string,
      data: { name: string; value: number }[],
      totalValue: number,
    ): string => {
      const CANVAS_W = 960,
        CANVAS_H = 520;
      const PAD = { top: 90, right: 40, bottom: 130, left: 90 };
      const chartW = CANVAS_W - PAD.left - PAD.right;
      const chartH = CANVAS_H - PAD.top - PAD.bottom;

      const canvas = document.createElement("canvas");
      canvas.width = CANVAS_W;
      canvas.height = CANVAS_H;
      const ctx = canvas.getContext("2d");

      if (!ctx) return "";

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      ctx.fillStyle = "#101820";
      ctx.font = "bold 20px Arial";
      ctx.textAlign = "center";
      ctx.fillText(title, CANVAS_W / 2, 44);

      ctx.fillStyle = "#5F6B70";
      ctx.font = "13px Arial";
      ctx.fillText(subtitle, CANVAS_W / 2, 66);

      const maxVal = Math.max(...data.map((d) => d.value), 1);
      const COLORS_HEX = [
        "#0057B8",
        "#00B398",
        "#F1C400",
        "#C8102E",
        "#00AEC7",
        "#00AEC7",
        "#C8102E",
        "#FF6A13",
      ];
      const barSlotW = data.length > 0 ? chartW / data.length : chartW;
      const barW = Math.min(60, barSlotW * 0.55);

      for (let i = 0; i <= 5; i++) {
        const y = PAD.top + chartH - (i / 5) * chartH;
        const val = Math.round((i / 5) * maxVal);
        ctx.strokeStyle = "#D9E1E2";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(PAD.left, y);
        ctx.lineTo(PAD.left + chartW, y);
        ctx.stroke();
        ctx.fillStyle = "#5F6B70";
        ctx.font = "12px Arial";
        ctx.textAlign = "right";
        ctx.fillText(val.toLocaleString(), PAD.left - 10, y + 4);
      }

      const drawRoundedRect = (
        x: number,
        y: number,
        w: number,
        h: number,
        r: number,
      ) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x, y + h);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
      };

      data.forEach((item, i) => {
        const barH = Math.max((item.value / maxVal) * chartH, 4);
        const x = PAD.left + i * barSlotW + (barSlotW - barW) / 2;
        const y = PAD.top + chartH - barH;
        const color = COLORS_HEX[i % COLORS_HEX.length];

        ctx.fillStyle = color;
        drawRoundedRect(x, y, barW, barH, 4);
        ctx.fill();

        const pct =
          totalValue > 0
            ? ((item.value / totalValue) * 100).toFixed(1) + "%"
            : "0%";
        ctx.fillStyle = "#5F6B70";
        ctx.font = "11px Arial";
        ctx.textAlign = "center";
        ctx.fillText(pct, x + barW / 2, y - 22);

        ctx.fillStyle = "#101820";
        ctx.font = "bold 13px Arial";
        ctx.fillText(item.value.toLocaleString(), x + barW / 2, y - 8);

        ctx.save();
        ctx.translate(x + barW / 2, PAD.top + chartH + 12);
        ctx.rotate(-Math.PI / 4.5);
        ctx.fillStyle = "#5F6B70";
        ctx.font = "12px Arial";
        ctx.textAlign = "right";
        ctx.fillText(item.name, 0, 0);
        ctx.restore();
      });

      ctx.strokeStyle = "#8A9498";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(PAD.left, PAD.top);
      ctx.lineTo(PAD.left, PAD.top + chartH);
      ctx.lineTo(PAD.left + chartW, PAD.top + chartH);
      ctx.stroke();

      return canvas.toDataURL("image/png").split(",")[1];
    };

    const ws3 = wb.addWorksheet("กราฟจำนวนคำสั่ง");
    const img3 = drawBarChart(
      `สัดส่วนจำนวนคำสั่งแต่ละหน่วยงาน — ${selectedMonthName} ${selectedYear}`,
      `คำสั่งรวม: ${orders.length} รายการ | ${chartData.length} หน่วยงาน`,
      chartData.map((d) => ({ name: d.name, value: d.count })),
      orders.length,
    );

    const imgId3 = wb.addImage({ base64: img3, extension: "png" });
    ws3.addImage(imgId3, {
      tl: { col: 0, row: 0 },
      ext: { width: 960, height: 520 },
    });

    const ws4 = wb.addWorksheet("กราฟจำนวนชิ้นงาน");
    const img4 = drawBarChart(
      `สัดส่วนจำนวนชิ้นงานแต่ละหน่วยงาน — ${selectedMonthName} ${selectedYear}`,
      `ชิ้นงานรวม: ${totalQuantity.toLocaleString()} ชิ้น | ${quantityChartData.length} หน่วยงาน`,
      quantityChartData,
      totalQuantity,
    );

    const cancelledOrders = orders.filter((o) => o.is_cancelled);
    const ws5 = wb.addWorksheet("คำสั่งที่ยกเลิก");
    ws5.columns = [
      { header: "ลำดับ", key: "no", width: 6 },
      { header: "วันที่สั่ง", key: "date", width: 14 },
      { header: "เวลาสั่ง", key: "time", width: 10 },
      { header: "ประเภทคำสั่ง", key: "order_type", width: 16 },
      { header: "เลขลอต", key: "lot", width: 16 },
      { header: "รหัสสินค้า", key: "product_id", width: 14 },
      { header: "ชื่อสินค้า", key: "product_name", width: 30 },
      { header: "จำนวน", key: "quantity", width: 8 },
      { header: "วันที่ผลิต", key: "mfg", width: 14 },
      { header: "วันหมดอายุ", key: "exp", width: 14 },
      { header: "ผู้สั่ง", key: "created_by", width: 20 },
      { header: "หน่วยงาน", key: "dept", width: 16 },
      { header: "หมายเหตุ", key: "notes", width: 40 },
      { header: "เหตุผลการยกเลิก", key: "cancel_note", width: 40 },
      { header: "ผู้ยกเลิก", key: "cancelled_by", width: 20 },
      { header: "เวลาที่ยกเลิก", key: "cancelled_at", width: 20 },
    ];

    ws5.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFEF4444" },
      };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = {
        top: { style: "thin" },
        bottom: { style: "thin" },
        left: { style: "thin" },
        right: { style: "thin" },
      };
    });

    cancelledOrders.forEach((order, index) => {
      const cancelNote = order.edit_summary?.startsWith("ยกเลิกเพราะ:")
        ? order.edit_summary.replace("ยกเลิกเพราะ:", "").trim()
        : order.edit_summary || "-";

      const row = ws5.addRow({
        no: index + 1,
        date: new Date(order.created_at).toLocaleDateString("th-TH", {
          timeZone: "Asia/Bangkok",
        }),
        time: new Date(order.created_at).toLocaleTimeString("th-TH", {
          timeZone: "Asia/Bangkok",
          hour: "2-digit",
          minute: "2-digit",
        }),
        order_type: order.order_type || "ไม่ระบุ",
        lot: order.lot_number,
        product_id: order.product_id,
        product_name: order.product_name,
        quantity: order.quantity,
        mfg: order.production_date,
        exp: order.expiry_date,
        created_by: order.created_by,
        dept: order.created_by_department || "ไม่ระบุ",
        notes: getStatisticsOrderNote(order),
        cancel_note: cancelNote,
        cancelled_by: order.updated_by || "-",
        cancelled_at: order.updated_at
          ? new Date(order.updated_at).toLocaleString("th-TH", {
              timeZone: "Asia/Bangkok",
            })
          : "-",
      });

      row.eachCell((cell) => {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFFFF1F2" },
        };
        cell.border = {
          top: { style: "thin", color: { argb: "FFFECACA" } },
          bottom: { style: "thin", color: { argb: "FFFECACA" } },
          left: { style: "thin", color: { argb: "FFFECACA" } },
          right: { style: "thin", color: { argb: "FFFECACA" } },
        };
      });
      row.getCell("notes").alignment = { vertical: "top", wrapText: true };
    });

    ws5.addRow([]);
    const summaryRow = ws5.addRow({
      no: "",
      date: `รวมทั้งหมด: ${cancelledOrders.length} รายการ`,
    });
    summaryRow.getCell("date").font = {
      bold: true,
      color: { argb: "FFEF4444" },
    };
    const imgId4 = wb.addImage({ base64: img4, extension: "png" });
    ws4.addImage(imgId4, {
      tl: { col: 0, row: 0 },
      ext: { width: 960, height: 520 },
    });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `printer-statistics-${monthNamesEn[selectedMonth]}-${selectedYear}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);

    Swal.fire({
      icon: "success",
      title: "Export สำเร็จ",
      text: "ดาวน์โหลดไฟล์ Excel เรียบร้อยแล้ว",
      timer: 2000,
      showConfirmButton: false,
    });
  };

  const darkTooltipStyle = {
    backgroundColor: "#FFFFFF",
    border: "1px solid rgba(0,38,58,0.12)",
    borderRadius: "10px",
    color: "#101820",
    boxShadow: "0 8px 32px rgba(0,38,58,0.12)",
  };

  const axisTickStyle = { fill: "#5F6B70", fontSize: 12 };

  return (
    <div className="text-[#101820] min-h-full">
      {/* ── Main card ───────────────────────────────────────────────── */}
      <div className="bg-white backdrop-blur-xl rounded-2xl shadow-2xl p-6 md:p-8 mb-8 border border-[#D9E1E2] relative overflow-hidden">
        {/* Background glow orbs — decorative only */}
        <div className="pointer-events-none absolute -top-20 -right-20 w-64 h-64 bg-[#EAF3FC] rounded-full blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-16 w-48 h-48 bg-[#E5F8FB] rounded-full blur-3xl" />

        {/* ── Header row ───────────────────────────────────────────── */}
        <div className="flex flex-col gap-5 mb-8 relative">
          {/* Title block */}
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 bg-white border border-[#D9E1E2] rounded-xl flex items-center justify-center shadow-inner shrink-0 mt-0.5">
              <span className="text-lg">📈</span>
            </div>
            <div>
              <h1 className="text-xl md:text-3xl font-black text-[#101820] tracking-tight leading-tight">
                ประวัติสถิติย้อนหลัง
              </h1>
              <p className="text-[#5F6B70] text-xs md:text-sm font-medium mt-0.5">
                ดูข้อมูลสรุปยอดการสั่งพิมพ์ฉลากย้อนหลังแบบรายเดือน
              </p>
            </div>
          </div>

          {/* Month / Year / Export controls — full-width stacked on mobile */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center bg-white border border-[#D9E1E2] rounded-xl p-3">
            {/* Selects row */}
            <div className="flex gap-2 flex-1">
              <div className="relative flex-1">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="w-full appearance-none bg-white border border-[#D9E1E2] text-[#101820] text-sm rounded-lg px-3 py-2.5 font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#0057B8]/20 focus:border-[#0057B8] transition-all"
                >
                  {months.map((m) => (
                    <option
                      key={m}
                      value={m}
                      className="bg-white text-[#00263A]"
                    >
                      {ALL_MONTHS[m]}
                    </option>
                  ))}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center">
                  <svg
                    className="w-3.5 h-3.5 text-[#8A9498]"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </div>
              </div>
              <div className="relative w-24 shrink-0">
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="w-full appearance-none bg-white border border-[#D9E1E2] text-[#101820] text-sm rounded-lg px-3 py-2.5 font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#0057B8]/20 focus:border-[#0057B8] transition-all"
                >
                  {years.map((y) => (
                    <option
                      key={y}
                      value={y}
                      className="bg-white text-[#00263A]"
                    >
                      {y}
                    </option>
                  ))}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center">
                  <svg
                    className="w-3.5 h-3.5 text-[#8A9498]"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </div>
              </div>
            </div>

            {/* Export button — full width on mobile */}
            <button
              onClick={exportExcel}
              disabled={orders.length === 0}
              className={`flex justify-center items-center gap-2 px-5 py-2.5 rounded-lg font-bold text-sm transition-all duration-200 w-full sm:w-auto shrink-0
                               ${
                                 orders.length === 0
                                   ? "bg-[#F0F3F4] text-[#8A9498] cursor-not-allowed border border-[#D9E1E2]"
                                   : "bg-[#00B398] hover:bg-[#008C78] text-white border border-emerald-400/30 shadow-lg shadow-emerald-900/30 active:scale-95"
                               }`}
            >
              <Download size={15} />
              <span>Export Excel</span>
            </button>
          </div>
        </div>

        {/* ── Loading spinner ──────────────────────────────────────── */}
        {isLoading ? (
          <StatisticsSkeleton />
        ) : (
          <div id="statistics-content" className="w-full">
            {/* ── KPI Cards ────────────────────────────────────────── */}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-8">
              {/* Card: Total orders */}
              <div className="relative bg-white border border-[#D9E1E2] rounded-2xl p-4 md:p-5 overflow-hidden group hover:bg-[#F0F3F4] transition-all duration-300">
                <div className="absolute -right-3 -top-3 w-20 h-20 bg-[#EAF3FC] rounded-full blur-xl group-hover:scale-125 transition-transform duration-500" />
                <p className="text-[10px] md:text-[11px] font-bold text-[#5F6B70] uppercase tracking-widest mb-2 relative z-10 leading-snug">
                  คำสั่งทั้งหมด
                </p>
                <p className="text-4xl md:text-5xl font-black text-[#0057B8] relative z-10 tabular-nums">
                  {orders.length}
                </p>
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-blue-500/40 to-transparent" />
              </div>

              {/* Card: Departments */}
              <div className="relative bg-white border border-[#D9E1E2] rounded-2xl p-4 md:p-5 overflow-hidden group hover:bg-[#F0F3F4] transition-all duration-300">
                <div className="absolute -right-3 -top-3 w-20 h-20 bg-[#E6F8F4] rounded-full blur-xl group-hover:scale-125 transition-transform duration-500" />
                <p className="text-[10px] md:text-[11px] font-bold text-emerald-300/70 uppercase tracking-widest mb-2 relative z-10 leading-snug">
                  จำนวนหน่วยงาน
                </p>
                <p className="text-4xl md:text-5xl font-black text-emerald-300 relative z-10 tabular-nums">
                  {chartData.length}
                </p>
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-emerald-500/40 to-transparent" />
              </div>

              {/* Card: Top department — full width on 2-col mobile */}
              <div className="relative bg-white border border-[#D9E1E2] rounded-2xl p-4 md:p-5 overflow-hidden group hover:bg-[#F0F3F4] transition-all duration-300 col-span-2 md:col-span-1">
                <div className="absolute -right-3 -top-3 w-20 h-20 bg-[#FFF8D6] rounded-full blur-xl group-hover:scale-125 transition-transform duration-500" />
                <p className="text-[10px] md:text-[11px] font-bold text-[#A88700]/70 uppercase tracking-widest mb-2 relative z-10 leading-snug">
                  หน่วยงานสั่งพิมพ์มากที่สุด
                </p>
                <p className="text-2xl md:text-2xl font-black text-[#A88700] truncate relative z-10 leading-tight">
                  {chartData.length > 0 ? chartData[0]?.name : "—"}
                </p>
                <p className="text-xs font-medium text-[#A88700]/60 mt-1 relative z-10">
                  {chartData.length > 0
                    ? `${chartData[0]?.count || 0} คำสั่ง`
                    : "ไม่มีข้อมูล"}
                </p>
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-amber-500/40 to-transparent" />
              </div>

              {/* Card: Total pieces */}
              <div className="relative bg-white border border-[#D9E1E2] rounded-2xl p-4 md:p-5 overflow-hidden group hover:bg-[#F0F3F4] transition-all duration-300 col-span-2 md:col-span-1">
                <div className="absolute -right-3 -top-3 w-20 h-20 bg-[#EAF3FC] rounded-full blur-xl group-hover:scale-125 transition-transform duration-500" />
                <p className="text-[10px] md:text-[11px] font-bold text-[#0057B8]/70 uppercase tracking-widest mb-2 relative z-10 leading-snug">
                  ชิ้นงานรวมทั้งหมด
                </p>
                <p className="text-4xl md:text-5xl font-black text-[#0057B8] relative z-10 tabular-nums">
                  {totalQuantity.toLocaleString()}
                </p>
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-violet-500/40 to-transparent" />
              </div>

              {/* Card: Cancelled */}
              <div className="relative bg-white border border-[#D9E1E2] rounded-2xl p-4 md:p-5 overflow-hidden group hover:bg-[#F0F3F4] transition-all duration-300 col-span-2 md:col-span-1">
                <div className="absolute -right-3 -top-3 w-20 h-20 bg-[#FCEAEC] rounded-full blur-xl group-hover:scale-125 transition-transform duration-500" />
                <p className="text-[10px] md:text-[11px] font-bold text-[#C8102E]/70 uppercase tracking-widest mb-2 relative z-10 leading-snug">
                  คำสั่งพิมพ์ที่ยกเลิก
                </p>
                <p className="text-4xl md:text-5xl font-black text-[#C8102E] relative z-10 tabular-nums">
                  {totalCancelled}
                </p>
                <p className="text-xs font-medium text-[#C8102E]/60 mt-1 relative z-10">
                  คิดเป็น {cancelRate}% ของทั้งหมด
                </p>
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-rose-500/40 to-transparent" />
              </div>
            </div>

            {/* ── Order timing summary ───────────────────────────── */}
            <section className="mb-8 space-y-6">
              <div className="flex items-center gap-3">
                <span className="h-6 w-2 rounded-full bg-cyan-400" />
                <div>
                  <h2 className="text-base font-black text-[#00263A]">
                    ช่วงเวลาการสั่งพิมพ์
                  </h2>
                  <p className="text-xs text-[#5F6B70]">
                    ไม่นับคำสั่งที่ยกเลิก · เวลาไทย (Asia/Bangkok)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-2xl border border-[#00AEC7]/20 bg-[#E5F8FB] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[#5F6B70]">
                    เฉลี่ยต่อวัน
                  </p>
                  <p className="mt-2 text-3xl font-black tabular-nums text-[#00AEC7]">
                    {averageOrdersPerDay.toFixed(1)}
                  </p>
                  <p className="text-xs text-[#5F6B70]">
                    คำสั่ง/วันที่มีข้อมูล
                  </p>
                </div>
                <div className="rounded-2xl border border-[#0057B8]/20 bg-[#EAF3FC] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[#5F6B70]">
                    เฉลี่ยต่อชั่วโมง
                  </p>
                  <p className="mt-2 text-3xl font-black tabular-nums text-[#0057B8]">
                    {averageOrdersPerActiveHour.toFixed(1)}
                  </p>
                  <p className="text-xs text-[#5F6B70]">
                    เฉพาะชั่วโมงที่มีคำสั่ง
                  </p>
                </div>
                <div className="rounded-2xl border border-[#F1C400]/30 bg-[#FFF8D6] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[#6E5B00]">
                    วันที่สั่งมากที่สุด
                  </p>
                  <p className="mt-2 truncate text-xl font-black text-[#A88700]">
                    {busiestDay?.date || "—"}
                  </p>
                  <p className="text-xs text-[#6E5B00]">
                    {busiestDay ? `${busiestDay.orders} คำสั่ง` : "ไม่มีข้อมูล"}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#0057B8]/20 bg-[#EAF3FC] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[#5F6B70]">
                    ช่วงเวลาที่พีค
                  </p>
                  <p className="mt-2 text-xl font-black text-[#0057B8]">
                    {busiestHour?.label || "—"}
                  </p>
                  <p className="text-xs text-[#5F6B70]">
                    {busiestHour?.orders || 0} คำสั่ง
                  </p>
                </div>
              </div>

              {activeOrderCount > 0 && (
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                  <div className="rounded-2xl border border-[#D9E1E2] bg-white p-4 sm:p-6">
                    <h3 className="mb-5 text-sm font-black text-[#00263A]">
                      จำนวนคำสั่งแยกตามวัน
                    </h3>
                    <ResponsiveContainer width="100%" height={280}>
                      <BarChart data={dailyOrderData} margin={{ bottom: 8 }}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#D9E1E2"
                        />
                        <XAxis
                          dataKey="date"
                          axisLine={false}
                          tickLine={false}
                          tick={axisTickStyle}
                          interval="preserveStartEnd"
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          tick={axisTickStyle}
                          allowDecimals={false}
                        />
                        <Tooltip
                          cursor={{ fill: "#EAF3FC" }}
                          contentStyle={darkTooltipStyle}
                          formatter={(value, name) => [
                            Number(value).toLocaleString(),
                            name === "orders" ? "คำสั่ง" : "ชิ้นงาน",
                          ]}
                        />
                        <Bar
                          dataKey="orders"
                          name="คำสั่ง"
                          fill="#00AEC7"
                          radius={[6, 6, 0, 0]}
                          barSize={28}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="rounded-2xl border border-[#D9E1E2] bg-white p-4 sm:p-6">
                    <h3 className="mb-5 text-sm font-black text-[#00263A]">
                      จำนวนคำสั่งแยกตามช่วงเวลา
                    </h3>
                    <ResponsiveContainer width="100%" height={280}>
                      <BarChart data={hourlyOrderData}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#D9E1E2"
                        />
                        <XAxis
                          dataKey="label"
                          axisLine={false}
                          tickLine={false}
                          tick={axisTickStyle}
                          interval="preserveStartEnd"
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          tick={axisTickStyle}
                          allowDecimals={false}
                        />
                        <Tooltip
                          cursor={{ fill: "#EAF3FC" }}
                          contentStyle={darkTooltipStyle}
                          formatter={(value) => [
                            Number(value).toLocaleString(),
                            "คำสั่ง",
                          ]}
                        />
                        <Bar
                          dataKey="orders"
                          name="คำสั่ง"
                          fill="#00AEC7"
                          radius={[5, 5, 0, 0]}
                          barSize={18}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <PeakTimeExplorer days={peakDayData} />
            </section>

            <UrgentKpiCard year={selectedYear} month={selectedMonth} />
            <PaperWasteKpiCard year={selectedYear} month={selectedMonth} />

            {/* ── Section label helper ─────────────────────────────── */}
            {/* Reusable inline component for section headings */}

            {/* ── Chart section: Order counts ─────────────────────── */}
            {chartData.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                {/* Bar chart */}
                <div className="bg-white border border-[#D9E1E2] rounded-2xl p-6">
                  <h3 className="text-sm font-black text-[#00263A] mb-5 flex items-center gap-2 uppercase tracking-wider">
                    <span className="w-2 h-5 bg-blue-400 rounded-full inline-block shrink-0" />
                    จำนวนคำสั่งพิมพ์แบ่งตามหน่วยงาน
                    <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                      ({selectedMonthName} {selectedYear})
                    </span>
                  </h3>
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={chartData}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#D9E1E2"
                      />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                      />
                      <Tooltip
                        cursor={{ fill: "#EAF3FC" }}
                        contentStyle={darkTooltipStyle}
                      />
                      <Bar
                        dataKey="count"
                        fill="#0057B8"
                        radius={[6, 6, 0, 0]}
                        barSize={40}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Pie chart */}
                <div className="bg-white border border-[#D9E1E2] rounded-2xl p-6">
                  <h3 className="text-sm font-black text-[#00263A] mb-5 flex items-center gap-2 uppercase tracking-wider">
                    <span className="w-2 h-5 bg-[#0057B8] rounded-full inline-block shrink-0" />
                    สัดส่วนการสั่งพิมพ์ตามหน่วยงาน
                    <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                      ({selectedMonthName} {selectedYear})
                    </span>
                  </h3>
                  <ResponsiveContainer width="100%" height={300}>
                    <PieChart>
                      <Pie
                        data={chartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={90}
                        paddingAngle={4}
                        dataKey="count"
                      >
                        {chartData.map((entry, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={COLORS[index % COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={darkTooltipStyle} />
                      <Legend
                        iconType="circle"
                        wrapperStyle={{ color: "#5F6B70", fontSize: 12 }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : (
              /* Empty state */
              <div className="bg-white border border-[#D9E1E2] border-dashed rounded-2xl p-16 text-center mb-6">
                <div className="text-5xl mb-4 opacity-20">📁</div>
                <h2 className="text-lg font-semibold text-[#8A9498]">
                  ไม่มีข้อมูลคำสั่งพิมพ์ฉลากในเดือน {selectedMonthName}{" "}
                  {selectedYear}
                </h2>
              </div>
            )}

            {/* ── Chart section: Piece quantities ─────────────────── */}
            {quantityChartData.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                <div className="bg-white border border-[#D9E1E2] rounded-2xl p-6">
                  <h3 className="text-sm font-black text-[#00263A] mb-5 flex items-center gap-2 uppercase tracking-wider">
                    <span className="w-2 h-5 bg-[#0057B8] rounded-full inline-block shrink-0" />
                    จำนวนชิ้นงานที่สั่งตามหน่วยงาน
                    <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                      ({selectedMonthName} {selectedYear})
                    </span>
                  </h3>
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={quantityChartData}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#D9E1E2"
                      />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                      />
                      <Tooltip
                        cursor={{ fill: "#EAF3FC" }}
                        contentStyle={darkTooltipStyle}
                        formatter={(value) => [
                          Number(value).toLocaleString(),
                          "จำนวนชิ้นงาน",
                        ]}
                      />
                      <Bar
                        dataKey="total"
                        fill="#00AEC7"
                        radius={[6, 6, 0, 0]}
                        barSize={40}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="bg-white border border-[#D9E1E2] rounded-2xl p-6">
                  <h3 className="text-sm font-black text-[#00263A] mb-5 flex items-center gap-2 uppercase tracking-wider">
                    <span className="w-2 h-5 bg-cyan-400 rounded-full inline-block shrink-0" />
                    สัดส่วนชิ้นงานที่สั่งตามหน่วยงาน
                    <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                      ({selectedMonthName} {selectedYear})
                    </span>
                  </h3>
                  <ResponsiveContainer width="100%" height={300}>
                    <PieChart>
                      <Pie
                        data={quantityChartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={90}
                        paddingAngle={4}
                        dataKey="total"
                      >
                        {quantityChartData.map((_, index) => (
                          <Cell
                            key={`qty-cell-${index}`}
                            fill={COLORS[index % COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={darkTooltipStyle}
                        formatter={(value) => [
                          Number(value).toLocaleString(),
                          "ชิ้นงาน",
                        ]}
                      />
                      <Legend
                        iconType="circle"
                        wrapperStyle={{ color: "#5F6B70", fontSize: 12 }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* ── [NEW] แจ้งเตือนเมื่อดึงยอดกระดาษไม่สำเร็จ ───────────── */}
            {paperUsageError && (
              <div className="mb-6 rounded-2xl border border-[#F1C400]/40 bg-[#FFF8D6] p-4 text-sm text-[#6E5B00]">
                <p className="font-bold">โหลดข้อมูลการใช้กระดาษไม่สำเร็จ</p>
                <p className="mt-1 break-words text-xs">{paperUsageError}</p>
              </div>
            )}

            {!paperUsageError && paperMatrix.depts.length === 0 && (
              <div className="mb-6 rounded-2xl border border-dashed border-[#D9E1E2] bg-white p-6 text-center text-sm text-[#8A9498]">
                ไม่พบข้อมูลการใช้กระดาษในเดือน {selectedMonthName}{" "}
                {selectedYear}
              </div>
            )}

            {/* ── [CHANGED] Chart section: Paper usage (single-color bars) ───── */}
            {paperMatrix.depts.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                {/* แยกตามแผนก */}
                <div className="bg-white border border-[#D9E1E2] rounded-2xl p-6">
                  <h3 className="text-sm font-black text-[#00263A] mb-1 flex items-center gap-2 uppercase tracking-wider">
                    <span className="w-2 h-5 bg-[#00B398] rounded-full inline-block shrink-0" />
                    การใช้กระดาษ A3 แยกตามแผนก
                    <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                      ({selectedMonthName} {selectedYear})
                    </span>
                  </h3>
                  <p className="mb-4 text-xs text-[#5F6B70]">
                    หน่วย: ใบ A3 (รวมกระดาษดีและกระดาษเสีย)
                  </p>
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={paperDeptChartData} margin={{ top: 20 }}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#D9E1E2"
                      />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                        allowDecimals={false}
                      />
                      <Tooltip
                        cursor={{ fill: "#EAF3FC" }}
                        contentStyle={darkTooltipStyle}
                        formatter={(value) => [
                          `${Number(value).toLocaleString()} ใบ`,
                          "กระดาษ A3",
                        ]}
                      />
                      <Bar
                        dataKey="total"
                        fill="#00B398"
                        radius={[6, 6, 0, 0]}
                        barSize={40}
                      >
                        <LabelList
                          dataKey="total"
                          position="top"
                          formatter={(v: unknown) => Number(v).toLocaleString()}
                          style={{
                            fill: "#101820",
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* แยกตามประเภทกระดาษ */}
                <div className="bg-white border border-[#D9E1E2] rounded-2xl p-6">
                  <h3 className="text-sm font-black text-[#00263A] mb-1 flex items-center gap-2 uppercase tracking-wider">
                    <span className="w-2 h-5 bg-[#0057B8] rounded-full inline-block shrink-0" />
                    การใช้กระดาษ A3 แยกตามประเภทกระดาษ
                    <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                      ({selectedMonthName} {selectedYear})
                    </span>
                  </h3>
                  <p className="mb-4 text-xs text-[#5F6B70]">
                    หน่วย: ใบ A3 (รวมกระดาษดีและกระดาษเสีย)
                  </p>
                  <ResponsiveContainer
                    width="100%"
                    height={Math.max(300, paperTypeChartData.length * 44 + 40)}
                  >
                    <BarChart
                      data={paperTypeChartData}
                      layout="vertical"
                      margin={{ right: 40 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        horizontal={false}
                        stroke="#D9E1E2"
                      />
                      <XAxis
                        type="number"
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                        allowDecimals={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={150}
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                      />
                      <Tooltip
                        cursor={{ fill: "#EAF3FC" }}
                        contentStyle={darkTooltipStyle}
                        formatter={(value) => [
                          `${Number(value).toLocaleString()} ใบ`,
                          "กระดาษ A3",
                        ]}
                      />
                      <Bar
                        dataKey="total"
                        fill="#0057B8"
                        radius={[0, 6, 6, 0]}
                        barSize={28}
                      >
                        <LabelList
                          dataKey="total"
                          position="right"
                          formatter={(v: unknown) => Number(v).toLocaleString()}
                          style={{
                            fill: "#101820",
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* ── Paper usage table: department × paper type ─────────── */}
            {paperMatrix.depts.length > 0 && (
              <div className="mb-6 rounded-2xl border border-[#D9E1E2] bg-white p-4 sm:p-6">
                <h3 className="text-sm font-black text-[#00263A] mb-1 flex items-center gap-2 uppercase tracking-wider">
                  <span className="w-2 h-5 bg-[#00B398] rounded-full inline-block shrink-0" />
                  การใช้กระดาษ A3 แยกตามแผนกและประเภทกระดาษ
                  <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                    ({selectedMonthName} {selectedYear})
                  </span>
                </h3>
                <p className="mb-4 text-xs text-[#5F6B70]">
                  หน่วย: ใบ A3 (รวมกระดาษดีและกระดาษเสีย)
                </p>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[#D9E1E2] bg-[#F5F7F8] text-left text-[#5F6B70]">
                        <th className="p-3 text-xs font-bold">แผนก</th>
                        {paperMatrix.types.map((t) => (
                          <th
                            key={t}
                            className="p-3 text-right text-xs font-bold whitespace-nowrap"
                          >
                            {t}
                          </th>
                        ))}
                        <th className="p-3 text-right text-xs font-bold whitespace-nowrap">
                          รวม (ใบ)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paperMatrix.depts.map((dept) => (
                        <tr
                          key={dept}
                          className="border-b border-[#F0F3F4] hover:bg-[#F5F7F8]/50 transition-colors"
                        >
                          <td className="p-3 font-bold text-[#101820]">
                            {dept}
                          </td>
                          {paperMatrix.types.map((t) => (
                            <td
                              key={t}
                              className="p-3 text-right tabular-nums text-[#5F6B70]"
                            >
                              {/* [CHANGED] ไม่มียอดแสดง - แทน 0 */}
                              {paperMatrix.byDept[dept][t]
                                ? paperMatrix.byDept[dept][t].toLocaleString()
                                : "-"}
                            </td>
                          ))}
                          <td className="p-3 text-right font-black tabular-nums text-[#0057B8]">
                            {sumValues(
                              paperMatrix.byDept[dept],
                            ).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t-2 border-[#D9E1E2] bg-[#F5F7F8]">
                        <td className="p-3 font-black text-[#00263A]">
                          รวมทั้งหมด
                        </td>
                        {paperMatrix.types.map((t) => (
                          <td
                            key={t}
                            className="p-3 text-right font-bold tabular-nums text-[#00263A]"
                          >
                            {(paperMatrix.colTotals[t] ?? 0).toLocaleString()}
                          </td>
                        ))}
                        <td className="p-3 text-right font-black tabular-nums text-[#00B398]">
                          {paperMatrix.grandTotal.toLocaleString()}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ── [NEW] ยอดกระดาษเสียแยกตามแผนก (แยกตามเดือนที่เลือก) ────────── */}
            {paperWasteMatrix.rows.length > 0 && (
              <div className="mb-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* กราฟแท่งกระดาษเสียแยกตามแผนก */}
                <div className="bg-white border border-rose-500/15 rounded-2xl p-6">
                  <h3 className="text-sm font-black text-[#00263A] mb-1 flex items-center gap-2 uppercase tracking-wider">
                    <span className="w-2 h-5 bg-[#C8102E] rounded-full inline-block shrink-0" />
                    ยอดกระดาษเสีย (A3) แยกตามแผนก
                    <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                      ({selectedMonthName} {selectedYear})
                    </span>
                  </h3>
                  <p className="mb-4 text-xs text-[#5F6B70]">
                    รวมกระดาษเสียทั้งเดือน:{" "}
                    <span className="font-bold text-[#C8102E]">
                      {paperWasteMatrix.totalWaste.toLocaleString()} ใบ
                    </span>{" "}
                    ({paperWasteMatrix.totalWasteRate.toFixed(1)}%
                    ของที่ใช้ทั้งหมด)
                  </p>
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={paperWasteMatrix.rows} margin={{ top: 20 }}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#D9E1E2"
                      />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={axisTickStyle}
                        allowDecimals={false}
                      />
                      <Tooltip
                        cursor={{ fill: "#FCEAEC" }}
                        contentStyle={darkTooltipStyle}
                        formatter={(value) => [
                          `${Number(value).toLocaleString()} ใบ`,
                          "กระดาษเสีย",
                        ]}
                      />
                      <Bar
                        dataKey="waste"
                        name="กระดาษเสีย"
                        fill="#C8102E"
                        radius={[6, 6, 0, 0]}
                        barSize={40}
                      >
                        <LabelList
                          dataKey="waste"
                          position="top"
                          formatter={(v: unknown) => Number(v).toLocaleString()}
                          style={{
                            fill: "#C8102E",
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* ตารางสรุป ดี / เสีย / % เสีย รายแผนก */}
                <div className="bg-white border border-rose-500/15 rounded-2xl p-6">
                  <h3 className="text-sm font-black text-[#00263A] mb-1 flex items-center gap-2 uppercase tracking-wider">
                    <span className="w-2 h-5 bg-[#FF6A13] rounded-full inline-block shrink-0" />
                    สรุปกระดาษดี vs กระดาษเสีย รายแผนก
                    <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                      ({selectedMonthName} {selectedYear})
                    </span>
                  </h3>
                  <p className="mb-4 text-xs text-[#5F6B70]">หน่วย: ใบ A3</p>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[#D9E1E2] bg-[#F5F7F8] text-[#5F6B70]">
                          <th className="p-3 text-left text-xs font-bold">
                            แผนก
                          </th>
                          <th className="p-3 text-right text-xs font-bold">
                            ดี
                          </th>
                          <th className="p-3 text-right text-xs font-bold text-[#C8102E]">
                            เสีย
                          </th>
                          <th className="p-3 text-right text-xs font-bold">
                            รวม
                          </th>
                          <th className="p-3 text-right text-xs font-bold">
                            % เสีย
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {paperWasteMatrix.rows.map((r) => (
                          <tr
                            key={r.name}
                            className="border-b border-[#F0F3F4] hover:bg-[#F5F7F8]/50 transition-colors"
                          >
                            <td className="p-3 font-bold text-[#101820]">
                              {r.name}
                            </td>
                            <td className="p-3 text-right tabular-nums text-[#00B398] font-medium">
                              {r.good.toLocaleString()}
                            </td>
                            <td className="p-3 text-right tabular-nums text-[#C8102E] font-bold">
                              {r.waste.toLocaleString()}
                            </td>
                            <td className="p-3 text-right tabular-nums text-[#5F6B70]">
                              {r.total.toLocaleString()}
                            </td>
                            <td className="p-3 text-right tabular-nums text-[#5F6B70]">
                              {r.wasteRate.toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t-2 border-[#D9E1E2] bg-[#F5F7F8]">
                          <td className="p-3 font-black text-[#00263A]">
                            รวมทั้งหมด
                          </td>
                          <td className="p-3 text-right font-bold tabular-nums text-[#00B398]">
                            {paperWasteMatrix.totalGood.toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-black tabular-nums text-[#C8102E]">
                            {paperWasteMatrix.totalWaste.toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-bold tabular-nums text-[#00263A]">
                            {paperWasteMatrix.grandTotal.toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-black tabular-nums text-[#C8102E]">
                            {paperWasteMatrix.totalWasteRate.toFixed(1)}%
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ── Chart section: Cancellations ─────────────────────── */}
            {cancelChartData.length > 0 && (
              <div className="mt-2">
                <div className="flex items-center gap-3 mb-5">
                  <span className="w-2 h-6 bg-rose-500 rounded-full inline-block" />
                  <h2 className="text-base font-black text-[#00263A] uppercase tracking-wider">
                    สถิติการยกเลิกคำสั่งพิมพ์แยกตามหน่วยงาน
                  </h2>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-white border border-rose-500/15 rounded-2xl p-6">
                    <h3 className="text-sm font-black text-[#00263A] mb-5 flex items-center gap-2 uppercase tracking-wider">
                      <span className="w-2 h-5 bg-rose-400 rounded-full inline-block shrink-0" />
                      จำนวนที่ยกเลิกต่อหน่วยงาน
                      <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                        ({selectedMonthName} {selectedYear})
                      </span>
                    </h3>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={cancelChartData}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#D9E1E2"
                        />
                        <XAxis
                          dataKey="name"
                          axisLine={false}
                          tickLine={false}
                          tick={axisTickStyle}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          tick={axisTickStyle}
                          allowDecimals={false}
                        />
                        <Tooltip
                          cursor={{ fill: "#EAF3FC" }}
                          contentStyle={darkTooltipStyle}
                          formatter={(value) => [String(value), "คำสั่งยกเลิก"]}
                        />
                        <Bar
                          dataKey="count"
                          fill="#C8102E"
                          radius={[6, 6, 0, 0]}
                          barSize={40}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="bg-white border border-rose-500/15 rounded-2xl p-6">
                    <h3 className="text-sm font-black text-[#00263A] mb-5 flex items-center gap-2 uppercase tracking-wider">
                      <span className="w-2 h-5 bg-orange-400 rounded-full inline-block shrink-0" />
                      สัดส่วนการยกเลิกต่อหน่วยงาน
                      <span className="text-[#5F6B70] font-medium normal-case tracking-normal text-xs ml-1">
                        ({selectedMonthName} {selectedYear})
                      </span>
                    </h3>
                    <ResponsiveContainer width="100%" height={300}>
                      <PieChart>
                        <Pie
                          data={cancelChartData}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={90}
                          paddingAngle={4}
                          dataKey="count"
                          label={({ name, percent }) =>
                            `${name} ${((percent ?? 0) * 100).toFixed(0)}%`
                          }
                          labelLine={false}
                        >
                          {cancelChartData.map((_, index) => (
                            <Cell
                              key={`cancel-cell-${index}`}
                              fill={
                                [
                                  "#C8102E",
                                  "#FF6A13",
                                  "#F1C400",
                                  "#C8102E",
                                  "#9B0B23",
                                  "#9B0B23",
                                ][index % 6]
                              }
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={darkTooltipStyle}
                          formatter={(value) => [String(value), "คำสั่งยกเลิก"]}
                        />
                        <Legend
                          iconType="circle"
                          wrapperStyle={{ color: "#5F6B70", fontSize: 12 }}
                        />
                      </PieChart>
                    </ResponsiveContainer>

                    {/* Mini breakdown table */}
                    <div className="mt-4 border-t border-[#D9E1E2] pt-4 space-y-2.5">
                      {cancelChartData.map((item, index) => (
                        <div
                          key={index}
                          className="flex items-center justify-between text-sm"
                        >
                          <span className="text-[#5F6B70] font-medium">
                            {item.name}
                          </span>
                          <div className="flex items-center gap-3">
                            <div className="w-24 bg-[#F0F3F4] rounded-full h-1.5">
                              <div
                                className="bg-rose-400 h-1.5 rounded-full transition-all duration-500"
                                style={{
                                  width: `${(item.count / totalCancelled) * 100}%`,
                                }}
                              />
                            </div>
                            <span className="text-[#C8102E] font-black w-5 text-right tabular-nums">
                              {item.count}
                            </span>
                            <span className="text-[#8A9498] text-xs w-10 text-right tabular-nums">
                              {((item.count / totalCancelled) * 100).toFixed(0)}
                              %
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
