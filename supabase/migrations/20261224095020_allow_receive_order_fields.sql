-- 1. อัปเดต Trigger Function ให้รองรับคอลัมน์รับ/ยกเลิกรับฉลากและฟิลด์ KPI ที่เกี่ยวข้อง
CREATE OR REPLACE FUNCTION public.protect_orders_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_is_manager boolean := false;
    v_name text;
    v_employee_id text;
    v_editor text;
    v_cancelling boolean := false;
    v_restoring boolean := false;
BEGIN
    IF NEW.product_id IS DISTINCT FROM OLD.product_id THEN
        IF public.is_trusted_fgcode_rename_context(OLD.product_id, NEW.product_id)
           AND (to_jsonb(NEW) - 'product_id') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'product_id') THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Order product cannot be changed';
    END IF;

    IF TG_OP = 'UPDATE' AND (
        NEW.expiry_offset_days_used IS DISTINCT FROM OLD.expiry_offset_days_used
        OR NEW.printing_config_used IS DISTINCT FROM OLD.printing_config_used
    ) THEN
        RAISE EXCEPTION 'Order product configuration snapshots cannot be changed';
    END IF;

    IF NEW.product_exp IS DISTINCT FROM OLD.product_exp THEN
        RAISE EXCEPTION 'Order product shelf-life snapshot cannot be changed';
    END IF;

    IF current_setting('app.order_internal_write', true) = 'on' THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND (
            NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
            OR NEW.printed_by_user_id IS DISTINCT FROM OLD.printed_by_user_id
            OR NEW.updated_by_user_id IS DISTINCT FROM OLD.updated_by_user_id
            OR NEW.verified_by_user_id IS DISTINCT FROM OLD.verified_by_user_id
       )
       AND (to_jsonb(NEW) - ARRAY['created_by_user_id','printed_by_user_id','updated_by_user_id','verified_by_user_id'])
           = (to_jsonb(OLD) - ARRAY['created_by_user_id','printed_by_user_id','updated_by_user_id','verified_by_user_id'])
       AND (NEW.created_by_user_id IS NOT DISTINCT FROM OLD.created_by_user_id OR (OLD.created_by_user_id IS NOT NULL AND NEW.created_by_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = OLD.created_by_user_id)))
       AND (NEW.printed_by_user_id IS NOT DISTINCT FROM OLD.printed_by_user_id OR (OLD.printed_by_user_id IS NOT NULL AND NEW.printed_by_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = OLD.printed_by_user_id)))
       AND (NEW.updated_by_user_id IS NOT DISTINCT FROM OLD.updated_by_user_id OR (OLD.updated_by_user_id IS NOT NULL AND NEW.updated_by_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = OLD.updated_by_user_id)))
       AND (NEW.verified_by_user_id IS NOT DISTINCT FROM OLD.verified_by_user_id OR (OLD.verified_by_user_id IS NOT NULL AND NEW.verified_by_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = OLD.verified_by_user_id)))
    THEN
        RETURN NEW;
    END IF;

    IF auth.role() <> 'authenticated' THEN RETURN NEW; END IF;
    v_is_manager := public.is_user_manager();
    SELECT u.name, u.employee_id INTO v_name, v_employee_id FROM public.users u WHERE u.id = auth.uid();
    IF NOT FOUND THEN RAISE EXCEPTION 'User profile not found'; END IF;
    v_editor := CASE WHEN v_employee_id IS NOT NULL AND btrim(v_employee_id) <> '' THEN v_name || ' (' || v_employee_id || ')' ELSE v_name END;

    -- อนุญาตให้ QA / ผู้ใช้ที่ login แล้วกดรับ/ยกเลิกรับฉลากได้ (เฉพาะเมื่อเปลี่ยนแค่คอลัมน์รับฉลากและ KPI ที่เกี่ยวข้อง)
    IF (NEW.is_received IS DISTINCT FROM OLD.is_received
        OR NEW.received_at IS DISTINCT FROM OLD.received_at
        OR NEW.received_by IS DISTINCT FROM OLD.received_by
        OR NEW.received_by_user_id IS DISTINCT FROM OLD.received_by_user_id)
       AND (to_jsonb(NEW) - ARRAY[
            'is_received','received_at','received_by','received_by_user_id',
            'kpi_late_reason','kpi_late_note','kpi_excluded','kpi_reason_updated_at','kpi_reason_updated_by',
            'updated_at','updated_by','updated_by_user_id'
       ])
           IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY[
            'is_received','received_at','received_by','received_by_user_id',
            'kpi_late_reason','kpi_late_note','kpi_excluded','kpi_reason_updated_at','kpi_reason_updated_by',
            'updated_at','updated_by','updated_by_user_id'
       ])
    THEN
        IF COALESCE(OLD.is_cancelled, false) = true THEN RAISE EXCEPTION 'Cancelled order cannot be received'; END IF;
        IF COALESCE(OLD.is_deleted, false) = true THEN RAISE EXCEPTION 'Deleted order cannot be received'; END IF;
        NEW.updated_at := now(); NEW.updated_by := v_editor; NEW.updated_by_user_id := auth.uid();
        RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'Order ID cannot be changed'; END IF;
    IF NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id THEN RAISE EXCEPTION 'Order creator cannot be changed'; END IF;
    IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN RAISE EXCEPTION 'Order creator cannot be changed'; END IF;
    IF NEW.created_by_department IS DISTINCT FROM OLD.created_by_department THEN RAISE EXCEPTION 'Order creator department cannot be changed'; END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN RAISE EXCEPTION 'created_at cannot be changed'; END IF;

    v_cancelling := COALESCE(NEW.is_cancelled, false) AND NOT COALESCE(OLD.is_cancelled, false);
    v_restoring := NOT COALESCE(NEW.is_cancelled, false) AND COALESCE(OLD.is_cancelled, false);

    IF NOT v_is_manager THEN
        IF OLD.created_by_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'You can only update your own order'; END IF;
        IF OLD.is_verified = true THEN RAISE EXCEPTION 'Verified order cannot be edited'; END IF;
        IF COALESCE(OLD.is_cancelled, false) = true THEN RAISE EXCEPTION 'Cancelled order cannot be edited'; END IF;
        IF COALESCE(OLD.is_deleted, false) = true THEN RAISE EXCEPTION 'Deleted order cannot be edited'; END IF;
        IF (to_jsonb(NEW) - ARRAY['order_type','is_urgent','required_at','lot_number','quantity','production_date','expiry_date','notes','is_cancelled','is_printed','updated_at','updated_by','edit_summary'])
           IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['order_type','is_urgent','required_at','lot_number','quantity','production_date','expiry_date','notes','is_cancelled','is_printed','updated_at','updated_by','edit_summary']) THEN
            RAISE EXCEPTION 'You are not allowed to change protected order fields';
        END IF;
        IF NEW.is_cancelled IS DISTINCT FROM OLD.is_cancelled AND NOT v_cancelling THEN RAISE EXCEPTION 'Only Moderator can restore an order'; END IF;
        IF NEW.is_printed IS DISTINCT FROM OLD.is_printed AND NOT v_cancelling THEN RAISE EXCEPTION 'Print status can only be changed by Moderator'; END IF;
        NEW.updated_at := now(); NEW.updated_by := v_editor; NEW.updated_by_user_id := auth.uid();
    END IF;

    IF v_cancelling THEN
        IF OLD.is_verified = true THEN RAISE EXCEPTION 'Verified order must be unverified before cancellation'; END IF;
        NEW.is_verified := false; NEW.verified_by := NULL; NEW.verified_by_user_id := NULL; NEW.verified_at := NULL;
        NEW.is_printed := false; NEW.printed_by := NULL; NEW.printed_by_user_id := NULL; NEW.printed_at := NULL;
        NEW.is_no_file := false; NEW.no_file_at := NULL;
    END IF;
    IF v_restoring THEN
        IF NOT v_is_manager THEN RAISE EXCEPTION 'Only Moderator can restore orders'; END IF;
        NEW.is_verified := false; NEW.verified_by := NULL; NEW.verified_by_user_id := NULL; NEW.verified_at := NULL;
        NEW.is_printed := false; NEW.printed_by := NULL; NEW.printed_by_user_id := NULL; NEW.printed_at := NULL;
        NEW.is_no_file := false; NEW.no_file_at := NULL;
    END IF;
    IF NEW.is_verified IS DISTINCT FROM OLD.is_verified THEN
        IF NOT v_is_manager THEN RAISE EXCEPTION 'Only Moderator can verify orders'; END IF;
        IF NEW.is_verified = true THEN
            IF COALESCE(OLD.is_cancelled, false) = true THEN RAISE EXCEPTION 'Cancelled order cannot be verified'; END IF;
            NEW.verified_by := v_editor; NEW.verified_by_user_id := auth.uid(); NEW.verified_at := now();
        ELSE
            IF OLD.verified_by_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Only the original verifier can unverify this order'; END IF;
            NEW.verified_by := NULL; NEW.verified_by_user_id := NULL; NEW.verified_at := NULL;
        END IF;
    ELSIF NEW.verified_by IS DISTINCT FROM OLD.verified_by OR NEW.verified_by_user_id IS DISTINCT FROM OLD.verified_by_user_id OR NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
        RAISE EXCEPTION 'Verification metadata cannot be changed directly';
    END IF;
    IF NEW.is_printed IS DISTINCT FROM OLD.is_printed THEN
        IF v_cancelling THEN
            NEW.is_printed := false; NEW.printed_by := NULL; NEW.printed_by_user_id := NULL; NEW.printed_at := NULL;
        ELSE
            IF NOT v_is_manager THEN RAISE EXCEPTION 'Only Moderator can change print status'; END IF;
            IF COALESCE(NEW.is_printed, false) = true THEN
                IF OLD.is_verified = true OR COALESCE(OLD.is_cancelled, false) = true THEN RAISE EXCEPTION 'This order cannot be marked as printed'; END IF;
                NEW.printed_by := v_editor; NEW.printed_by_user_id := auth.uid(); NEW.printed_at := now();
            ELSE
                IF OLD.printed_by_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Only the original printer can undo printing'; END IF;
                NEW.printed_by := NULL; NEW.printed_by_user_id := NULL; NEW.printed_at := NULL;
            END IF;
        END IF;
    ELSIF NEW.printed_by IS DISTINCT FROM OLD.printed_by OR NEW.printed_by_user_id IS DISTINCT FROM OLD.printed_by_user_id OR NEW.printed_at IS DISTINCT FROM OLD.printed_at THEN
        RAISE EXCEPTION 'Print metadata cannot be changed directly';
    END IF;
    IF NEW.is_no_file IS DISTINCT FROM OLD.is_no_file THEN
        IF NOT v_is_manager AND NOT v_cancelling THEN RAISE EXCEPTION 'Only Moderator can change no-file status'; END IF;
        IF COALESCE(NEW.is_no_file, false) = true THEN NEW.no_file_at := now(); ELSE NEW.no_file_at := NULL; END IF;
    ELSIF NEW.no_file_at IS DISTINCT FROM OLD.no_file_at THEN
        RAISE EXCEPTION 'no_file_at cannot be changed directly';
    END IF;
    IF NEW.is_deleted IS DISTINCT FROM OLD.is_deleted THEN
        IF NOT v_is_manager THEN RAISE EXCEPTION 'Only Moderator can delete orders'; END IF;
        IF COALESCE(NEW.is_deleted, false) = true THEN
            NEW.deleted_by := v_editor; NEW.deleted_at := now();
        ELSE
            NEW.deleted_by := NULL; NEW.deleted_at := NULL;
        END IF;
    ELSIF NEW.deleted_by IS DISTINCT FROM OLD.deleted_by OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
        RAISE EXCEPTION 'Delete metadata cannot be changed directly';
    END IF;
    RETURN NEW;
END;
$function$;

-- 2. อัปเดต RLS Policy บน public.orders ให้ authenticated อัปเดตแถวที่ยังไม่ถูกยกเลิก/ลบได้
DROP POLICY IF EXISTS orders_update_authenticated ON public.orders;

CREATE POLICY orders_update_authenticated
ON public.orders
FOR UPDATE
TO authenticated
USING (
  is_user_manager()
  OR (
    COALESCE(is_cancelled, false) = false
    AND COALESCE(is_deleted, false) = false
  )
)
WITH CHECK (
  is_user_manager()
  OR (
    COALESCE(is_cancelled, false) = false
    AND COALESCE(is_deleted, false) = false
  )
);