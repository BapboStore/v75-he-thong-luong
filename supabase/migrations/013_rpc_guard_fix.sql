-- =====================================================================
-- Migration 013 — Sửa guard RPC + lỗi kiểu get_salary_trend (phiên 21A)
-- =====================================================================
-- Vá 2 vấn đề phát hiện sau khi áp 012:
--
--   A. get_salary_trend (012) chuyển sang plpgsql làm lộ mismatch kiểu:
--      salary_records.month_year là VARCHAR(7) nhưng RETURNS TABLE khai
--      báo TEXT → lỗi 42804. Bản LANGUAGE sql cũ tự cast ngầm nên không
--      lỗi. Fix: cast month_year::text tường minh.
--
--   B. Guard cũ `auth.uid() IS NOT NULL AND NOT is_admin_luong()` cho
--      phép cả ANON (chưa đăng nhập, auth.uid() cũng NULL) đọc dữ liệu,
--      vì PostgreSQL mặc định GRANT EXECUTE cho PUBLIC. Guard đúng phải:
--        - CHO PHÉP: admin_luong/admin_he_thong, service_role (edge fn),
--          và ngữ cảnh hệ thống/pg_cron (auth.role() IS NULL).
--        - CHẶN: anon và user thường đã đăng nhập.
--      Kèm REVOKE khỏi anon/PUBLIC để chặn ngay ở tầng quyền (defense in depth).
--
-- Idempotent: CREATE OR REPLACE + REVOKE/GRANT.
-- =====================================================================

-- =====================================================================
-- 1. check_upcoming_promotions — guard chuẩn + revoke anon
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
  -- Cho phép: admin, service_role (edge function), hệ thống/pg_cron (role NULL).
  -- Chặn: anon + user thường đã đăng nhập.
  IF NOT (
       public.is_admin_luong()
    OR auth.role() = 'service_role'
    OR auth.role() IS NULL
  ) THEN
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

REVOKE EXECUTE ON FUNCTION public.check_upcoming_promotions(INTEGER) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.check_upcoming_promotions(INTEGER) TO authenticated, service_role;

-- =====================================================================
-- 2. get_salary_trend — cast month_year::text + guard chuẩn + revoke anon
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
  IF NOT (
       public.is_admin_luong()
    OR auth.role() = 'service_role'
    OR auth.role() IS NULL
  ) THEN
    RAISE EXCEPTION 'Không có quyền xem báo cáo tổng hợp lương.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    sr.month_year::text,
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

REVOKE EXECUTE ON FUNCTION public.get_salary_trend(INT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_salary_trend(INT) TO authenticated, service_role;

-- =====================================================================
-- VERIFY:
--   -- anon (apikey anon, chưa đăng nhập) → cả 2 hàm phải trả lỗi quyền, KHÔNG trả data.
--   -- admin_luong/admin_he_thong → chạy bình thường.
--   -- get_salary_trend không còn lỗi 42804.
-- =====================================================================
