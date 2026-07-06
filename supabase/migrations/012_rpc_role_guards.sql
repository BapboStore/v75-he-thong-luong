-- =====================================================================
-- Migration 012 — Vá phân quyền RPC + audit users + khoá chấm công (phiên 21A)
-- =====================================================================
-- Bối cảnh: rà soát toàn bộ mã nguồn phát hiện 4 vấn đề tầng DB:
--
--   1. recalc_tnvk_for_top_grade() là SECURITY DEFINER nhưng GRANT cho
--      `authenticated` → user thường có thể GHI ĐÈ tnvk_percent của mọi NV
--      bậc cuối. Đây là function chỉ dành cho cron/hệ thống.
--
--   2. check_upcoming_promotions() SECURITY DEFINER + GRANT authenticated,
--      không kiểm tra role → user thường đọc được họ tên/CCCD/ngày nâng bậc
--      của toàn bộ NV, vượt qua RLS `emp_select`.
--
--   3. get_salary_trend() SECURITY DEFINER + GRANT authenticated, không
--      kiểm tra role → user thường đọc được tổng quỹ lương/thuế toàn công ty.
--
--   4. Migration 006 đã DROP trg_audit_users → sửa role/is_active/
--      must_change_password qua trang Users KHÔNG để lại vết audit.
--
--   (Bổ sung) Chấm công đã 'locked' chỉ được chặn sửa ở UI, không có ràng
--   buộc DB như bảng lương. Thêm trigger chặn sửa giá trị khi đã chốt.
--
-- Nguyên tắc guard: chặn khi caller là user ĐÃ ĐĂNG NHẬP nhưng KHÔNG phải
-- admin_luong/admin_he_thong. Vẫn cho phép:
--   - admin_luong / admin_he_thong (auth.uid() có + is_admin_luong()=true)
--   - cron / service_role (auth.uid() IS NULL trong ngữ cảnh hệ thống)
-- anon không gọi được vì GRANT chỉ cấp cho `authenticated`.
--
-- Idempotent: CREATE OR REPLACE + REVOKE/GRANT + DROP TRIGGER IF EXISTS.
-- =====================================================================

-- =====================================================================
-- 1. recalc_tnvk_for_top_grade — CHỈ cho cron/service_role gọi
--    (cron wrapper run_monthly_tnvk_promotion_job là SECURITY DEFINER
--     owner=postgres nên vẫn gọi được sau khi revoke authenticated)
-- =====================================================================
-- Bọc trong kiểm tra tồn tại: trên một số môi trường migration 008 có thể
-- chưa được áp (hàm chưa tồn tại) → tránh làm hỏng toàn bộ migration.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'recalc_tnvk_for_top_grade'
  ) THEN
    REVOKE EXECUTE ON FUNCTION public.recalc_tnvk_for_top_grade() FROM authenticated, PUBLIC;
    GRANT  EXECUTE ON FUNCTION public.recalc_tnvk_for_top_grade() TO service_role;
  ELSE
    RAISE NOTICE 'recalc_tnvk_for_top_grade khong ton tai (migration 008 chua ap) — bo qua REVOKE/GRANT.';
  END IF;
END $$;

-- =====================================================================
-- 2. check_upcoming_promotions — thêm guard role (giữ GRANT authenticated
--    để admin + cron/email edge function vẫn gọi được)
-- =====================================================================
CREATE OR REPLACE FUNCTION public.check_upcoming_promotions(
  p_days_ahead INTEGER DEFAULT 30
)
RETURNS TABLE(
  employee_id          UUID,
  cccd                 VARCHAR,
  ho_ten               VARCHAR,
  ngach_code           VARCHAR,
  bac                  INTEGER,
  ngay_huong_bac       DATE,
  next_promotion_date  DATE,
  days_remaining       INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Chặn user thường gọi trực tiếp (bỏ qua RLS employees). Cho phép admin
  -- và ngữ cảnh hệ thống (cron/service_role: auth.uid() IS NULL).
  IF auth.uid() IS NOT NULL AND NOT public.is_admin_luong() THEN
    RAISE EXCEPTION 'Không có quyền truy cập danh sách nâng bậc.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    e.id,
    e.cccd,
    e.ho_ten,
    e.ngach_code,
    e.bac,
    e.ngay_huong_bac,
    (e.ngay_huong_bac + (sg.chu_ky_nang_bac_nam || ' years')::INTERVAL)::DATE
      AS next_promotion_date,
    ((e.ngay_huong_bac + (sg.chu_ky_nang_bac_nam || ' years')::INTERVAL)::DATE
     - CURRENT_DATE)::INTEGER AS days_remaining
  FROM public.employees e
  JOIN public.salary_grades sg
    ON sg.ngach_code = e.ngach_code AND sg.bac = e.bac
  WHERE e.status = 'dang_lam_viec'
    AND sg.is_bac_cuoi = FALSE
    AND e.ngay_huong_bac IS NOT NULL
    AND (e.ngay_huong_bac + (sg.chu_ky_nang_bac_nam || ' years')::INTERVAL)::DATE
        BETWEEN CURRENT_DATE
            AND (CURRENT_DATE + (p_days_ahead || ' days')::INTERVAL)
  ORDER BY days_remaining ASC, e.cccd ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_upcoming_promotions(INTEGER) TO authenticated, service_role;

-- =====================================================================
-- 3. get_salary_trend — chuyển sang plpgsql để thêm guard role
-- =====================================================================
CREATE OR REPLACE FUNCTION public.get_salary_trend(p_months INT DEFAULT 12)
RETURNS TABLE (
  month_year     TEXT,
  tong_qui_luong NUMERIC,
  tong_thuc_linh NUMERIC,
  tong_thue_tncn NUMERIC,
  tong_trich_nld NUMERIC,
  so_nv          BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin_luong() THEN
    RAISE EXCEPTION 'Không có quyền xem báo cáo tổng hợp lương.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    sr.month_year,
    SUM(COALESCE(sr.tong_chiu_thue, 0) + COALESCE(sr.tong_khong_ct, 0)) AS tong_qui_luong,
    SUM(COALESCE(sr.thuc_linh, 0))                                       AS tong_thuc_linh,
    SUM(COALESCE(sr.thue_tncn, 0))                                       AS tong_thue_tncn,
    SUM(COALESCE(sr.trich_nld, 0))                                       AS tong_trich_nld,
    COUNT(*)                                                             AS so_nv
  FROM public.salary_records sr
  WHERE sr.month_year >= TO_CHAR(
    DATE_TRUNC('month', NOW()) - ((p_months - 1) * INTERVAL '1 month'),
    'YYYY-MM'
  )
  GROUP BY sr.month_year
  ORDER BY sr.month_year ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_salary_trend(INT) TO authenticated, service_role;

-- =====================================================================
-- 4. Khôi phục audit cho UPDATE trên users — CHỈ các cột nghiệp vụ,
--    bỏ qua churn đăng nhập (last_login_at/failed_attempts/locked_until/
--    lockout_count) để không spam log như migration 006 đã lo ngại.
--    Không thêm audit INSERT/DELETE vì tạo/xoá user đã đi qua Edge
--    Function và tự ghi audit thủ công (tránh log 2 lần).
-- =====================================================================
DROP TRIGGER IF EXISTS trg_audit_users_upd ON public.users;
CREATE TRIGGER trg_audit_users_upd
  AFTER UPDATE ON public.users
  FOR EACH ROW
  WHEN (
       OLD.role                 IS DISTINCT FROM NEW.role
    OR OLD.is_active            IS DISTINCT FROM NEW.is_active
    OR OLD.must_change_password IS DISTINCT FROM NEW.must_change_password
    OR OLD.employee_id          IS DISTINCT FROM NEW.employee_id
    OR OLD.department_id         IS DISTINCT FROM NEW.department_id
  )
  EXECUTE FUNCTION public.audit_row();

-- =====================================================================
-- 5. Trigger chặn sửa GIÁ TRỊ chấm công khi đã 'locked'
--    Cho phép mở chốt (đổi status locked -> draft/pending) miễn là các
--    cột dữ liệu không đổi. So sánh bằng jsonb diff (table-agnostic),
--    loại trừ các cột trạng thái/thời gian/workflow.
--    DELETE không bị chặn (tính năng "Xoá cả tháng" vẫn hoạt động).
-- =====================================================================
CREATE OR REPLACE FUNCTION public.protect_locked_attendance()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  excl TEXT[] := ARRAY[
    'status','updated_at','locked_at','locked_by',
    'submitted_at','submitted_by','is_matched'
  ];
BEGIN
  IF OLD.status = 'locked' THEN
    IF (to_jsonb(NEW) - excl) IS DISTINCT FROM (to_jsonb(OLD) - excl) THEN
      RAISE EXCEPTION 'Bảng chấm công đã chốt — phải mở chốt trước khi sửa giá trị.'
        USING ERRCODE = '23505';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN
    SELECT unnest(ARRAY[
      'attendance_office',
      'attendance_driver',
      'attendance_security',
      'attendance_technician'
    ])
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_protect_locked_%I ON public.%I;', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_protect_locked_%I
         BEFORE UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.protect_locked_attendance();',
      t, t
    );
  END LOOP;
END $$;

-- =====================================================================
-- VERIFY nhanh:
--   -- 1) user thường gọi phải bị chặn (đăng nhập role 'user' rồi):
--   SELECT * FROM public.get_salary_trend(6);            -- kỳ vọng: lỗi 42501
--   SELECT * FROM public.check_upcoming_promotions(30);  -- kỳ vọng: lỗi 42501
--   -- 2) admin_luong/admin_he_thong gọi vẫn chạy bình thường.
--   -- 3) recalc: user thường không còn EXECUTE:
--   SELECT has_function_privilege('authenticated',
--     'public.recalc_tnvk_for_top_grade()', 'EXECUTE');  -- kỳ vọng: false
--   -- 4) Sửa role user qua trang Users → có dòng update.users trong /logs.
--   -- 5) Sửa giá trị 1 dòng chấm công đã 'locked' qua API → bị chặn.
-- =====================================================================
