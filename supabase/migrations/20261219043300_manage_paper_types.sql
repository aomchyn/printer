-- =========================================
-- Paper Types Management RPC
-- =========================================

-- 1. จำกัดสิทธิ์การเข้าถึงตาราง
ALTER TABLE public.paper_types ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.paper_types FROM anon, authenticated;
GRANT SELECT ON TABLE public.paper_types TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can view paper types"
ON public.paper_types;

DROP POLICY IF EXISTS "paper_types_select_authenticated"
ON public.paper_types;

CREATE POLICY "paper_types_select_authenticated"
ON public.paper_types
FOR SELECT
TO authenticated
USING (true);


-- =========================================
-- 2. เพิ่มประเภทกระดาษ
-- =========================================

CREATE OR REPLACE FUNCTION public.add_paper_type(p_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_name text := NULLIF(TRIM(p_name), '');
BEGIN
    IF NOT public.is_user_manager() THEN
        RAISE EXCEPTION 'Permission denied';
    END IF;

    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Paper type name cannot be empty';
    END IF;

    INSERT INTO public.paper_types (name)
    VALUES (v_name);

EXCEPTION
    WHEN unique_violation THEN
        RAISE EXCEPTION 'Paper type already exists';
END;
$$;


-- =========================================
-- 3. เปลี่ยนชื่อประเภทกระดาษ
-- =========================================

CREATE OR REPLACE FUNCTION public.rename_paper_type(
    p_old_name text,
    p_new_name text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_old_name text := NULLIF(TRIM(p_old_name), '');
    v_new_name text := NULLIF(TRIM(p_new_name), '');
BEGIN
    IF NOT public.is_user_manager() THEN
        RAISE EXCEPTION 'Permission denied';
    END IF;

    IF v_old_name IS NULL OR v_new_name IS NULL THEN
        RAISE EXCEPTION 'Paper type name cannot be empty';
    END IF;

    IF LOWER(v_old_name) = LOWER(v_new_name) THEN
        RAISE EXCEPTION 'New name is the same as the old name';
    END IF;

    -- ป้องกันการเปลี่ยนชื่อพร้อมกันหลายรายการ
    PERFORM pg_catalog.pg_advisory_xact_lock(73421, 1);

    -- ตรวจสอบว่าชื่อเดิมมีอยู่จริง
    PERFORM 1
    FROM public.paper_types
    WHERE LOWER(name) = LOWER(v_old_name)
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Paper type not found';
    END IF;

    -- ตรวจสอบชื่อใหม่ซ้ำ
    IF EXISTS (
        SELECT 1
        FROM public.paper_types
        WHERE LOWER(name) = LOWER(v_new_name)
    ) THEN
        RAISE EXCEPTION 'New paper type name already exists';
    END IF;

    -- เปลี่ยนชื่อในประวัติทั้งหมด
    UPDATE public.paper_transactions
    SET paper_type = v_new_name
    WHERE paper_type = (
        SELECT name
        FROM public.paper_types
        WHERE LOWER(name) = LOWER(v_old_name)
    );

    -- เปลี่ยนชื่อในตารางประเภทกระดาษ
    UPDATE public.paper_types
    SET name = v_new_name
    WHERE LOWER(name) = LOWER(v_old_name);

END;
$$;


-- =========================================
-- 4. ลบประเภทกระดาษ
-- =========================================

CREATE OR REPLACE FUNCTION public.delete_paper_type(p_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_name text := NULLIF(TRIM(p_name), '');
BEGIN
    IF NOT public.is_user_manager() THEN
        RAISE EXCEPTION 'Permission denied';
    END IF;

    IF v_name IS NULL THEN
        RAISE EXCEPTION 'Paper type name cannot be empty';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(73421, 1);

    PERFORM 1
    FROM public.paper_types
    WHERE LOWER(name) = LOWER(v_name)
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Paper type not found';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.paper_transactions
        WHERE paper_type = (
            SELECT name
            FROM public.paper_types
            WHERE LOWER(name) = LOWER(v_name)
        )
    ) THEN
        RAISE EXCEPTION 'Cannot delete paper type because it has transaction history';
    END IF;

    DELETE FROM public.paper_types
    WHERE LOWER(name) = LOWER(v_name);

END;
$$;


-- =========================================
-- 5. กำหนดสิทธิ์เรียก RPC
-- =========================================

REVOKE ALL ON FUNCTION public.add_paper_type(text)
FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.rename_paper_type(text, text)
FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.delete_paper_type(text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.add_paper_type(text)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.rename_paper_type(text, text)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.delete_paper_type(text)
TO authenticated;