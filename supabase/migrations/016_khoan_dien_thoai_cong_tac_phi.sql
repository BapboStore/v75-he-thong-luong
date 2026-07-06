-- =====================================================================
-- V75 SALARY SYSTEM - KHOÁN ĐIỆN THOẠI + KHOÁN CÔNG TÁC PHÍ (v0.17.0)
-- File: 016_khoan_dien_thoai_cong_tac_phi.sql
-- Mô tả:
--   1. employees: thêm 2 mức khoán KHÔNG chịu thuế TNCN, lưu theo từng NV.
--      Nghiệp vụ: thay đổi thì admin_luong cập nhật hồ sơ NV; không đổi
--      thì mức hiện tại tự áp dụng cho các tháng kế tiếp. Lịch sử thay
--      đổi do trigger trg_audit_employees ghi lại.
--   2. salary_records: thêm cột cong_tac_phi (snapshot khoản không chịu
--      thuế mỗi kỳ lương). Khoán điện thoại dùng cột dien_thoai có sẵn.
--   3. Cập nhật trigger protect_approved_salary_records: cong_tac_phi
--      cũng là trường bất biến sau khi duyệt.
-- =====================================================================

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS khoan_dien_thoai   NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS khoan_cong_tac_phi NUMERIC(15,2) NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.employees.khoan_dien_thoai   IS 'Mức khoán điện thoại/tháng (KCT) — áp dụng tự động các tháng kế tiếp tới khi đổi';
COMMENT ON COLUMN public.employees.khoan_cong_tac_phi IS 'Mức khoán công tác phí/tháng (KCT) — áp dụng tự động các tháng kế tiếp tới khi đổi';

ALTER TABLE public.salary_records
  ADD COLUMN IF NOT EXISTS cong_tac_phi NUMERIC(15,2) DEFAULT 0;

COMMENT ON COLUMN public.salary_records.cong_tac_phi IS 'Khoán công tác phí kỳ này (không chịu thuế TNCN)';

-- Bổ sung cong_tac_phi vào danh sách trường bất biến của bản ghi đã duyệt
CREATE OR REPLACE FUNCTION public.protect_approved_salary_records()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  immutable_changed BOOLEAN := FALSE;
BEGIN
  IF OLD.status = 'approved' THEN
    IF NEW.status IN ('approved','cancelled') THEN
      IF (NEW.cccd IS DISTINCT FROM OLD.cccd)
        OR (NEW.ho_ten IS DISTINCT FROM OLD.ho_ten)
        OR (NEW.chuc_vu IS DISTINCT FROM OLD.chuc_vu)
        OR (NEW.ngach_code IS DISTINCT FROM OLD.ngach_code)
        OR (NEW.bac IS DISTINCT FROM OLD.bac)
        OR (NEW.he_so_bac IS DISTINCT FROM OLD.he_so_bac)
        OR (NEW.tnvk_percent IS DISTINCT FROM OLD.tnvk_percent)
        OR (NEW.he_so_pccv IS DISTINCT FROM OLD.he_so_pccv)
        OR (NEW.he_so_pctn IS DISTINCT FROM OLD.he_so_pctn)
        OR (NEW.luong_co_so IS DISTINCT FROM OLD.luong_co_so)
        OR (NEW.lcb_ngay IS DISTINCT FROM OLD.lcb_ngay)
        OR (NEW.tien_pccv_pctn IS DISTINCT FROM OLD.tien_pccv_pctn)
        OR (NEW.tien_luong_ct IS DISTINCT FROM OLD.tien_luong_ct)
        OR (NEW.thuong IS DISTINCT FROM OLD.thuong)
        OR (NEW.tong_chiu_thue IS DISTINCT FROM OLD.tong_chiu_thue)
        OR (NEW.tien_luong_kct IS DISTINCT FROM OLD.tien_luong_kct)
        OR (NEW.an_trua IS DISTINCT FROM OLD.an_trua)
        OR (NEW.xang_xe IS DISTINCT FROM OLD.xang_xe)
        OR (NEW.dien_thoai IS DISTINCT FROM OLD.dien_thoai)
        OR (NEW.cong_tac_phi IS DISTINCT FROM OLD.cong_tac_phi)
        OR (NEW.tong_khong_ct IS DISTINCT FROM OLD.tong_khong_ct)
        OR (NEW.co_so_trich IS DISTINCT FROM OLD.co_so_trich)
        OR (NEW.trich_nld IS DISTINCT FROM OLD.trich_nld)
        OR (NEW.don_vi_dong IS DISTINCT FROM OLD.don_vi_dong)
        OR (NEW.cdp IS DISTINCT FROM OLD.cdp)
        OR (NEW.thue_tncn IS DISTINCT FROM OLD.thue_tncn)
        OR (NEW.truy_thu IS DISTINCT FROM OLD.truy_thu)
        OR (NEW.truy_linh IS DISTINCT FROM OLD.truy_linh)
        OR (NEW.thuc_linh IS DISTINCT FROM OLD.thuc_linh)
      THEN
        immutable_changed := TRUE;
      END IF;

      IF immutable_changed THEN
        RAISE EXCEPTION 'Không thể sửa các trường tính toán của bảng lương đã duyệt. Phải huỷ duyệt trước khi tính lại.'
          USING ERRCODE = '23505';
      END IF;
    ELSE
      RAISE EXCEPTION 'Bảng lương đã duyệt chỉ có thể chuyển sang trạng thái cancelled.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
