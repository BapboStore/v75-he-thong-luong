-- =====================================================================
-- Migration 014 — Hoàn tất tự động hoá TNVK (phiên 21A)
-- =====================================================================
-- Bối cảnh: rà soát phát hiện migration 008 + 010 CHƯA từng được áp lên DB
-- production (hàm recalc_tnvk_for_top_grade + cron tháng không tồn tại).
-- Migration 013 đã tạo lại check_upcoming_promotions (bản CÓ guard bảo mật).
--
-- Migration này bổ sung nốt phần còn thiếu MÀ KHÔNG chạy lại 008/010 —
-- vì bản check_upcoming_promotions trong 008 KHÔNG có guard (sẽ tái tạo lỗ
-- hổng). Ở đây chỉ tạo:
--   1. recalc_tnvk_for_top_grade()  (RULE-03, secured: chỉ service_role)
--   2. run_monthly_tnvk_promotion_job()  (bản pg_net gửi email từ 010)
--   3. Lịch cron tháng v75_monthly_tnvk_promotion (00:30 UTC ngày 1)
--
-- check_upcoming_promotions KHÔNG bị đụng tới (giữ nguyên bản secured của 013).
--
-- Email cron: chỉ gửi khi DBA đã set GUC app.service_role_key (xem 010).
-- Nếu chưa set → job vẫn recalc TNVK + ghi log, chỉ bỏ qua bước email.
--
-- Idempotent: CREATE OR REPLACE + unschedule-first + EXCEPTION handling.
-- =====================================================================

-- =====================================================================
-- 1. recalc_tnvk_for_top_grade() — RULE-03 (secured)
-- =====================================================================
CREATE OR REPLACE FUNCTION public.recalc_tnvk_for_top_grade()
RETURNS TABLE(
  employee_id    UUID,
  cccd           VARCHAR,
  ho_ten         VARCHAR,
  old_tnvk       NUMERIC,
  new_tnvk       NUMERIC,
  months_at_top  INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec      RECORD;
  v_months INTEGER;
  v_new    NUMERIC;
BEGIN
  FOR rec IN
    SELECT e.id, e.cccd, e.ho_ten, e.tnvk_percent, e.ngay_huong_bac,
           sg.thoi_gian_cho_thang
    FROM public.employees e
    JOIN public.salary_grades sg
      ON sg.ngach_code = e.ngach_code AND sg.bac = e.bac
    WHERE e.status = 'dang_lam_viec'
      AND sg.is_bac_cuoi = TRUE
      AND e.ngay_huong_bac IS NOT NULL
  LOOP
    v_months := (
      EXTRACT(YEAR  FROM age(CURRENT_DATE, rec.ngay_huong_bac))::INTEGER * 12
    + EXTRACT(MONTH FROM age(CURRENT_DATE, rec.ngay_huong_bac))::INTEGER
    );

    IF v_months < COALESCE(rec.thoi_gian_cho_thang, 0) THEN
      v_new := 0;
    ELSE
      v_new := 5 + FLOOR((v_months - rec.thoi_gian_cho_thang) / 12.0);
    END IF;

    IF v_new IS DISTINCT FROM rec.tnvk_percent THEN
      UPDATE public.employees SET tnvk_percent = v_new WHERE id = rec.id;
      employee_id   := rec.id;
      cccd          := rec.cccd;
      ho_ten        := rec.ho_ten;
      old_tnvk      := rec.tnvk_percent;
      new_tnvk      := v_new;
      months_at_top := v_months;
      RETURN NEXT;
    END IF;
  END LOOP;
  RETURN;
END;
$$;

-- CHỈ cron/service_role được gọi (không cấp cho user thường).
REVOKE EXECUTE ON FUNCTION public.recalc_tnvk_for_top_grade() FROM authenticated, PUBLIC;
GRANT  EXECUTE ON FUNCTION public.recalc_tnvk_for_top_grade() TO service_role;

-- =====================================================================
-- 2. run_monthly_tnvk_promotion_job() — bản pg_net (từ migration 010)
-- =====================================================================
CREATE OR REPLACE FUNCTION public.run_monthly_tnvk_promotion_job()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tnvk_count    INTEGER := 0;
  v_promo_count   INTEGER := 0;
  v_tnvk_summary  JSONB;
  v_promo_summary JSONB;
  v_service_key   TEXT;
  v_net_id        BIGINT;
BEGIN
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb), COUNT(*)
    INTO v_tnvk_summary, v_tnvk_count
    FROM public.recalc_tnvk_for_top_grade() AS t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb), COUNT(*)
    INTO v_promo_summary, v_promo_count
    FROM public.check_upcoming_promotions(30) AS t;

  INSERT INTO public.activity_logs (
    user_id, user_cccd, action, entity_type, new_value, description
  ) VALUES (
    NULL, NULL, 'system.tnvk_promotion_job', 'system',
    jsonb_build_object(
      'tnvk_updated',            v_tnvk_count,
      'promotions_upcoming_30d', v_promo_count,
      'tnvk_changes',            v_tnvk_summary,
      'promotions',              v_promo_summary,
      'run_date',                CURRENT_DATE
    ),
    format('Cron TNVK + nang bac: %s NV co TNVK thay doi, %s NV den han nang bac trong 30 ngay toi',
           v_tnvk_count, v_promo_count)
  );

  -- Gửi email qua pg_net (chỉ khi DBA đã set GUC app.service_role_key)
  IF v_promo_count > 0 THEN
    BEGIN
      v_service_key := current_setting('app.service_role_key', true);
      IF v_service_key IS NOT NULL AND v_service_key <> '' THEN
        SELECT net.http_post(
          url     := 'https://qvcqkciobetttltlqqjq.supabase.co/functions/v1/send-promotion-alert',
          headers := jsonb_build_object(
            'Content-Type',  'application/json',
            'Authorization', 'Bearer ' || v_service_key
          ),
          body    := jsonb_build_object('days_ahead', 30)
        ) INTO v_net_id;
        RAISE NOTICE 'pg_net request id=% — email alert dang gui', v_net_id;
      ELSE
        RAISE NOTICE 'app.service_role_key chua set — bo qua buoc gui email.';
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'pg_net goi that bai: % — job van thanh cong', SQLERRM;
    END;
  END IF;

  RETURN format('OK: %s TNVK updated, %s upcoming promotions in 30d',
                v_tnvk_count, v_promo_count);
END;
$$;

GRANT EXECUTE ON FUNCTION public.run_monthly_tnvk_promotion_job() TO service_role;

-- =====================================================================
-- 3. Lịch cron tháng — 00:30 UTC ngày 1 (~07:30 VN). Chịu lỗi nếu pg_cron
--    chưa sẵn sàng (không làm hỏng migration — functions vẫn được tạo).
-- =====================================================================
DO $$
BEGIN
  EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions';
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'v75_monthly_tnvk_promotion';
  PERFORM cron.schedule(
    'v75_monthly_tnvk_promotion',
    '30 0 1 * *',
    'SELECT public.run_monthly_tnvk_promotion_job()'
  );
  RAISE NOTICE 'Cron v75_monthly_tnvk_promotion da duoc lich (00:30 UTC ngay 1 hang thang).';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Bo qua lich cron (pg_cron co the chua san sang): %', SQLERRM;
END $$;

-- =====================================================================
-- VERIFY:
--   -- 1) recalc tồn tại nhưng user thường KHÔNG gọi được:
--   --    (anon gọi rpc/recalc_tnvk_for_top_grade → 42501, KHÔNG phải PGRST202)
--   -- 2) Cron đã lịch:
--   --    SELECT jobname, schedule FROM cron.job WHERE jobname='v75_monthly_tnvk_promotion';
--   -- 3) Chạy thử job thủ công (service_role):
--   --    SELECT public.run_monthly_tnvk_promotion_job();
--   -- 4) (Tuỳ chọn) Bật email — DBA chạy 1 lần, KHÔNG commit key:
--   --    ALTER DATABASE postgres SET app.service_role_key = '<SERVICE_ROLE_KEY>';
--   --    SELECT pg_reload_conf();
-- =====================================================================
