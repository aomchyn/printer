import type { User } from "@supabase/supabase-js";

type OnboardingProfile = {
  role?: string | null;
  name?: string | null;
  employee_id?: string | null;
  job_title?: string | null;
  department?: string | null;
};

/** Google user (role=user) ที่ยังกรอกข้อมูลไม่ครบ */
export function needsGoogleOnboarding(
  user: User,
  profile: OnboardingProfile,
): boolean {
  const isGoogle = user.app_metadata?.providers?.includes("google") ?? false;
  if (!isGoogle || profile.role !== "user") return false;

  return (
    !profile.name?.trim() ||
    !profile.employee_id?.trim() ||
    !profile.job_title?.trim() ||
    !profile.department
  );
}
