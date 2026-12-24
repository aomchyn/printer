"use client";

import { supabase } from "@/lib/supabase";
import { ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import HolidayManager from "../dashboard/HolidayManager";

export default function HolidaysPage() {
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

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

        setRole(data?.role || "user");
      } catch (err) {
        console.error("Failed to check access:", err);
        setRole("user");
      } finally {
        setLoading(false);
      }
    };

    void checkAccess();
  }, [router]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto p-6 text-center text-sm text-slate-400">
        กำลังตรวจสอบสิทธิ์การเข้าถึง...
      </div>
    );
  }

  const isAdmin = role === "moderator" || role === "assistant_moderator";

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto mt-16 p-6 bg-white rounded-3xl border border-slate-200 shadow-sm text-center">
        <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-[#FCEAEC] text-[#C8102E] flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-black text-[#00263A]">ไม่มีสิทธิ์เข้าถึง</h1>
        <p className="text-xs text-slate-500 mt-1">
          เฉพาะผู้ดูแลระบบ (Moderator / Assistant Moderator) เท่านั้นที่จัดการวันหยุดบริษัทได้
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-6">
      <HolidayManager />
    </div>
  );
}