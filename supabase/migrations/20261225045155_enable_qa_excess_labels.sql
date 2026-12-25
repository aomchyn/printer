BEGIN;

-- เปิดสิทธิ์ใช้ฉลากเกินให้แผนก QA (และคง PD ไว้เหมือนเดิม)
UPDATE public.departments
SET can_use_excess_labels = true,
    updated_at = now()
WHERE code IN ('PD', 'QA');

-- ตรวจสอบความเรียบร้อยของฟังก์ชันเช็คสิทธิ์แผนก
CREATE OR REPLACE FUNCTION public.excess_label_department_allowed(
  p_department_value text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    (
      SELECT d.can_use_excess_labels
      FROM public.departments d
      WHERE d.code = split_part(
        btrim(COALESCE(p_department_value, '')),
        ' ',
        1
      )
    ),
    false
  );
$function$;

REVOKE ALL
ON FUNCTION public.excess_label_department_allowed(text)
FROM PUBLIC, anon;
GRANT EXECUTE
ON FUNCTION public.excess_label_department_allowed(text)
TO authenticated;

COMMIT;