"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Swal from "sweetalert2";
import { supabase } from "@/lib/supabase";
import { useDepartments } from "@/lib/useDepartments";

const QA = "__qa__";
const RED = "#b42318";
const GREEN = "#067647";

// ช่องบังคับกรอก: ว่าง = แดง, กรอกแล้ว = เขียว
const fieldStyle = (filled: boolean): React.CSSProperties => ({
  ...styles.input,
  border: `2px solid ${filled ? GREEN : RED}`,
  background: filled ? "#ecfdf3" : "#fef3f2",
});

// รหัสพนักงาน: ตัวเลขเท่านั้น
const onlyDigits = (value: string) => value.replace(/[^0-9]/g, "");
// ตำแหน่งงาน: ตัวอักษรไทย/อังกฤษ (รวมสระ วรรณยุกต์) และเว้นวรรค
const onlyLetters = (value: string) => value.replace(/[^\p{L}\p{M} ]/gu, "");
const isDigits = (value: string) =>
  value.trim() !== "" && onlyDigits(value.trim()) === value.trim();
const isLetters = (value: string) =>
  value.trim() !== "" && onlyLetters(value.trim()) === value.trim();

const showAlert = (icon: "warning" | "error", title: string, text: string) =>
  Swal.fire({
    icon,
    title,
    text,
    confirmButtonText: "ตกลง",
    confirmButtonColor: "#3157d5",
  });

export default function SelectDepartmentPage() {
  const router = useRouter();
  const {
    departments,
    loading: departmentsLoading,
    error: departmentsError,
  } = useDepartments();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pendingQa, setPendingQa] = useState(false);
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [currentDepartment, setCurrentDepartment] = useState("");
  const [selected, setSelected] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const hasDepartment = currentDepartment !== "";
  const normalDepartments = departments.filter(
    (department) => !department.is_system,
  );

  useEffect(() => {
    let active = true;

    const load = async () => {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        router.replace("/login");
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("users")
        .select("role, name, employee_id, job_title, department")
        .eq("id", user.id)
        .single();

      if (profileError || !profile) {
        setMessage("ไม่พบข้อมูลผู้ใช้");
        setLoading(false);
        return;
      }

      if (profile.role !== "user") {
        router.replace("/printer/dashboard");
        return;
      }

      if (!active) return;

      setName(profile.name ?? "");
      setEmployeeId(profile.employee_id ?? "");
      setJobTitle(profile.job_title ?? "");
      setCurrentDepartment(profile.department ?? "");

      // ข้อมูลครบแล้ว ไม่ต้องกรอกซ้ำ
      if (
        profile.department &&
        profile.name?.trim() &&
        profile.employee_id?.trim() &&
        profile.job_title?.trim()
      ) {
        router.replace("/printer/dashboard");
        return;
      }

      const { data: request, error: requestError } = await supabase
        .from("qa_department_requests")
        .select(
          "id, status, requested_name, requested_employee_id, requested_job_title",
        )
        .eq("user_id", user.id)
        .eq("status", "pending")
        .maybeSingle();

      if (!active) return;

      if (!requestError && request) {
        setPendingQa(true);
        // บันทึกครบแล้ว ให้ดูได้อย่างเดียว
        if (request.requested_name && request.requested_employee_id) {
          setName(request.requested_name);
          setEmployeeId(request.requested_employee_id);
          setJobTitle(request.requested_job_title ?? "");
          setSaved(true);
        }
      }

      setLoading(false);
    };

    load();

    return () => {
      active = false;
    };
  }, [router]);

  const saveProfile = async () => {
    if (!name.trim() || !employeeId.trim() || !jobTitle.trim()) {
      void showAlert("warning", "ข้อมูลไม่ครบ", "กรุณากรอกชื่อ รหัสพนักงาน และตำแหน่งงาน");
      return false;
    }

    setSaving(true);
    setMessage("");

    const { error } = await supabase.rpc("complete_google_profile", {
      p_name: name.trim(),
      p_employee_id: employeeId.trim(),
      p_job_title: jobTitle.trim(),
    });

    if (error) {
      await showSaveError(error.message);
      return false;
    }

    return true;
  };

  const showSaveError = async (text: string) => {
    setSaving(false);
    await showAlert("error", "บันทึกข้อมูลไม่สำเร็จ", text);
    setReviewing(false);
  };

  const needsChoice = !hasDepartment && !pendingQa;

  const departmentLabel = () => {
    if (selected === QA) return "QA ประกันคุณภาพ (รออนุมัติจาก Moderator)";
    if (pendingQa) return "QA ประกันคุณภาพ (รออนุมัติ)";

    const value = currentDepartment || selected;
    const found = departments.find((d) => d.value === value);
    return found ? `[${found.code}] ${found.name}` : value;
  };

  const review = () => {
    const items = [
      !name.trim() && "ชื่อที่ใช้บนเว็บไซต์",
      !isDigits(employeeId) && "รหัสพนักงาน (ตัวเลขเท่านั้น)",
      !isLetters(jobTitle) && "ตำแหน่งงาน (ตัวอักษรเท่านั้น)",
      needsChoice && !selected && "แผนก",
    ].filter((item): item is string => Boolean(item));

    setMissing(items);
    setMessage("");

    if (items.length === 0) {
      setReviewing(true);
      return;
    }

    void showAlert("warning", "ข้อมูลยังไม่ครบ", `กรุณากรอก/เลือก: ${items.join(", ")}`);
  };

  // QA: เก็บข้อมูลไว้ในคำขอ ยังไม่บันทึกลงข้อมูลผู้ใช้
  const requestQa = async () => {
    setSaving(true);
    setMessage("");

    const { error } = await supabase.rpc("request_google_qa_department", {
      p_name: name.trim(),
      p_employee_id: employeeId.trim(),
      p_job_title: jobTitle.trim(),
    });

    if (error) {
      await showSaveError(error.message);
      return;
    }

    setSaving(false);

    setPendingQa(true);
    setSaved(true);
  };

  const confirm = async () => {
    if (!hasDepartment && (pendingQa || selected === QA)) {
      await requestQa();
      return;
    }

    if (!(await saveProfile())) return;

    if (needsChoice) {
      const { error } = await supabase.rpc("choose_google_department", {
        p_department: selected,
      });

      if (error) {
        await showSaveError(error.message);
        return;
      }
    }

    router.replace("/printer/dashboard");
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/login");
  };

  if (loading) {
    return (
      <main style={styles.page}>
        <div style={styles.card}>
          <p>กำลังตรวจสอบข้อมูล...</p>
        </div>
      </main>
    );
  }

  if (saved) {
    return (
      <main style={styles.page}>
        <section style={styles.card}>
          <h1 style={styles.title}>ข้อมูลผู้ใช้งาน</h1>
          <div role="status" style={styles.success}>
            <strong>✓ ส่งคำขอแล้ว</strong>
            <p style={styles.pendingText}>
              กรุณารอ Moderator อนุมัติ เมื่ออนุมัติแล้วให้รีเฟรชหน้านี้
            </p>
          </div>
          <dl style={styles.summary}>
            <dt>ชื่อที่ใช้บนเว็บไซต์</dt>
            <dd style={styles.value}>{name.trim()}</dd>
            <dt>รหัสพนักงาน</dt>
            <dd style={styles.value}>{employeeId.trim()}</dd>
            <dt>ตำแหน่งงาน</dt>
            <dd style={styles.value}>{jobTitle.trim() || "-"}</dd>
            <dt>แผนก</dt>
            <dd style={styles.value}>QA ประกันคุณภาพ (รออนุมัติ)</dd>
          </dl>
          <button type="button" onClick={signOut} style={styles.logout}>
            ออกจากระบบ
          </button>
        </section>
      </main>
    );
  }

  return (
    <main style={styles.page}>
      <section style={styles.card}>
        <div>
          <h1 style={styles.title}>ข้อมูลผู้ใช้งาน</h1>
          <p style={styles.subtitle}>
            {hasDepartment
              ? "กรุณากรอกชื่อ รหัสพนักงาน และตำแหน่งงานก่อนเริ่มใช้งานระบบ"
              : "กรอกชื่อ รหัสพนักงาน และตำแหน่งงาน แล้วเลือกหน่วยงาน"}
          </p>
        </div>

        <div role="alert" style={missing.length ? styles.alertError : styles.alert}>
          {missing.length
            ? `ยังกรอกข้อมูลไม่ครบ: ${missing.join(", ")}`
            : needsChoice
              ? "ต้องกรอกชื่อผู้ใช้ รหัสพนักงาน ตำแหน่งงาน และเลือกแผนก"
              : "ต้องกรอกชื่อผู้ใช้ รหัสพนักงาน และตำแหน่งงาน"}
        </div>

        {reviewing ? (
          <div style={styles.list}>
            <strong>ตรวจสอบข้อมูลก่อนยืนยัน</strong>
            <dl style={styles.summary}>
              <dt>ชื่อที่ใช้บนเว็บไซต์</dt>
              <dd style={styles.value}>{name.trim()}</dd>
              <dt>รหัสพนักงาน</dt>
              <dd style={styles.value}>{employeeId.trim()}</dd>
              <dt>ตำแหน่งงาน</dt>
              <dd style={styles.value}>{jobTitle.trim() || "-"}</dd>
              <dt>แผนก</dt>
              <dd style={styles.value}>{departmentLabel()}</dd>
            </dl>
            <button type="button" disabled={saving} onClick={confirm} style={styles.primary}>
              {saving ? "กำลังบันทึก..." : "ยืนยันข้อมูล"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setReviewing(false);
                setMessage("");
              }}
              style={styles.button}
            >
              กลับไปแก้ไข
            </button>
          </div>
        ) : (
          <>
        <label style={styles.label}>
          <span>
            ชื่อที่ใช้บนเว็บไซต์ <span style={styles.star}>*</span>
          </span>
          <input
            value={name}
            aria-invalid={!name.trim()}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            autoComplete="name"
            required
            style={fieldStyle(name.trim() !== "")}
          />
        </label>

        <label style={styles.label}>
          <span>
            รหัสพนักงาน <span style={styles.star}>*</span>
          </span>
          <input
            value={employeeId}
            aria-invalid={!isDigits(employeeId)}
            onChange={(e) => setEmployeeId(onlyDigits(e.target.value))}
            inputMode="numeric"
            placeholder="ตัวเลขเท่านั้น"
            maxLength={30}
            autoComplete="off"
            required
            style={fieldStyle(isDigits(employeeId))}
          />
        </label>

        <label style={styles.label}>
          <span>
            ตำแหน่งงาน <span style={styles.star}>*</span>
          </span>
          <input
            value={jobTitle}
            aria-invalid={!isLetters(jobTitle)}
            onChange={(e) => setJobTitle(onlyLetters(e.target.value))}
            placeholder="ตัวอักษรเท่านั้น"
            maxLength={100}
            autoComplete="organization-title"
            required
            style={fieldStyle(isLetters(jobTitle))}
          />
        </label>

        {pendingQa && (
          <div style={styles.pendingBox}>
            <strong>คำขอ QA อยู่ระหว่างรออนุมัติ</strong>
            <p style={styles.pendingText}>
              Moderator ต้องอนุมัติก่อนจึงจะได้รับสิทธิหน่วยงาน QA
            </p>
          </div>
        )}

        {needsChoice && (
          <div style={styles.list}>
            <strong style={{ color: selected ? GREEN : RED }}>
              เลือกแผนก * {selected ? "(เลือกแล้ว)" : "(ยังไม่ได้เลือก)"}
            </strong>
            {departmentsError ? (
              <p style={styles.error}>
                ไม่สามารถโหลดรายการหน่วยงานได้ กรุณาลองใหม่อีกครั้ง
              </p>
            ) : departmentsLoading ? (
              <p>กำลังโหลดรายการหน่วยงาน...</p>
            ) : (
              <>
                {normalDepartments.map((department) => (
                  <button
                    key={department.id}
                    type="button"
                    aria-pressed={selected === department.value}
                    onClick={() => setSelected(department.value)}
                    style={selected === department.value ? styles.selected : styles.button}
                  >
                    {selected === department.value && "✓ "}
                    [{department.code}] {department.name}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={selected === QA}
                  onClick={() => setSelected(QA)}
                  style={selected === QA ? styles.selected : styles.button}
                >
                  {selected === QA && "✓ "}QA ประกันคุณภาพ
                  <span style={styles.qaNote}>
                    ต้องได้รับการอนุมัติจาก Moderator
                  </span>
                </button>
              </>
            )}
          </div>
        )}

            <button type="button" onClick={review} style={{ ...styles.primary, marginTop: "20px" }}>
              ตรวจสอบข้อมูล
            </button>
          </>
        )}

        {message && (
          <p style={styles.error}>
            {message}
          </p>
        )}

        <button
          type="button"
          onClick={signOut}
          style={styles.logout}
        >
          ออกจากระบบ
        </button>
      </section>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    display: "grid",
    placeItems: "center",
    padding: "24px",
    background: "#f4f6fa",
    fontFamily: "Kanit, sans-serif",
  },

  card: {
    width: "100%",
    maxWidth: "520px",
    padding: "32px",
    borderRadius: "22px",
    background: "#ffffff",
    boxShadow: "0 20px 60px rgba(0,0,0,0.10)",
  },

  title: {
    margin: 0,
    fontSize: "1.7rem",
  },

  subtitle: {
    marginTop: "8px",
    marginBottom: "28px",
    color: "#667085",
  },

  label: {
    display: "grid",
    gap: "6px",
    marginBottom: "16px",
  },

  input: {
    width: "100%",
    boxSizing: "border-box",
    minHeight: "48px",
    padding: "10px 14px",
    border: "1px solid #d0d5dd",
    borderRadius: "12px",
    fontSize: "1rem",
    fontFamily: "inherit",
  },

  list: {
    display: "grid",
    gap: "12px",
  },

  button: {
    width: "100%",
    minHeight: "54px",
    padding: "12px 16px",
    border: "1px solid #d0d5dd",
    borderRadius: "12px",
    background: "#fff",
    fontSize: "1rem",
    fontFamily: "inherit",
    cursor: "pointer",
  },

  selected: {
    width: "100%",
    minHeight: "54px",
    padding: "12px 16px",
    border: "2px solid #067647",
    borderRadius: "12px",
    background: "#ecfdf3",
    fontSize: "1rem",
    fontWeight: 600,
    fontFamily: "inherit",
    cursor: "pointer",
  },

  primary: {
    width: "100%",
    minHeight: "54px",
    border: 0,
    borderRadius: "12px",
    background: "#3157d5",
    color: "#fff",
    fontSize: "1rem",
    fontFamily: "inherit",
    cursor: "pointer",
  },

  alert: {
    padding: "12px 16px",
    marginBottom: "20px",
    borderRadius: "12px",
    background: "#fff7e6",
    border: "1px solid #ffd591",
  },

  alertError: {
    padding: "12px 16px",
    marginBottom: "20px",
    borderRadius: "12px",
    background: "#fef3f2",
    border: "1px solid #b42318",
    color: "#b42318",
  },

  success: {
    margin: "20px 0",
    padding: "16px",
    borderRadius: "12px",
    background: "#ecfdf3",
    border: "1px solid #067647",
    color: "#067647",
  },

  summary: {
    margin: 0,
  },

  value: {
    margin: "0 0 12px",
    fontWeight: 600,
  },

  star: {
    color: "#b42318",
  },

  qaNote: {
    display: "block",
    fontSize: "0.75rem",
    color: "#667085",
  },

  pendingBox: {
    padding: "20px",
    borderRadius: "14px",
    background: "#fff7e6",
    border: "1px solid #ffd591",
  },

  pendingText: {
    marginBottom: 0,
    color: "#667085",
  },

  error: {
    marginTop: "16px",
    color: "#b42318",
  },

  logout: {
    width: "100%",
    marginTop: "24px",
    border: 0,
    background: "transparent",
    color: "#667085",
    cursor: "pointer",
    fontFamily: "inherit",
  },
};