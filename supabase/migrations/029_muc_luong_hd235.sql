-- =====================================================================
-- 029 — Mức lương người lao động hợp đồng 235 (v0.34)
-- =====================================================================
-- NV ngạch '235' (Người lao động): LCB tháng = hệ số bậc × muc_luong_hd235
-- (thay cho lương cơ sở). Mức này đi theo lương tối thiểu vùng nên lưu trong
-- salary_config — bảng đã version hoá theo effective_date: mỗi lần mức đổi
-- chỉ cần thêm 1 phiên bản cấu hình mới có ngày hiệu lực, các tháng trước
-- vẫn dùng phiên bản cũ. NULL/0 = chưa áp dụng → tính theo lương cơ sở như
-- trước (giữ nguyên cách tính các tháng cũ). Bảng lương đã tính lưu sẵn mức
-- dùng để tính trong salary_records.luong_co_so nên không bị ảnh hưởng.
-- =====================================================================

alter table public.salary_config
  add column if not exists muc_luong_hd235 numeric(15,2)
  check (muc_luong_hd235 is null or muc_luong_hd235 >= 0);

comment on column public.salary_config.muc_luong_hd235 is
  'Mức lương NLĐ hợp đồng 235: LCB = hệ số bậc × mức này (NULL = dùng lương cơ sở). Đổi theo lương tối thiểu vùng.';

-- Phiên bản cấu hình hiệu lực 01/10/2026: sao chép phiên bản gần nhất trước
-- đó + mức HĐ 235 = 5.500.000 đ (đồng bộ ngày hưởng chuyển HĐ 111 → 235).
insert into public.salary_config (
  effective_date, luong_co_so, tien_an_trua_max, giam_tru_ban_than, giam_tru_phu_thuoc,
  ty_le_bh_nld, ty_le_bh_dv, ty_le_cong_doan_phi, so_ngay_cong_chuan, he_so_lam_dem,
  don_gia_km_lai_xe, don_gia_an_trua_ngay, note, muc_luong_hd235
)
select
  date '2026-10-01', luong_co_so, tien_an_trua_max, giam_tru_ban_than, giam_tru_phu_thuoc,
  ty_le_bh_nld, ty_le_bh_dv, ty_le_cong_doan_phi, so_ngay_cong_chuan, he_so_lam_dem,
  don_gia_km_lai_xe, don_gia_an_trua_ngay,
  'Áp dụng mức lương NLĐ hợp đồng 235 = 5.500.000 đ (hệ số × mức)', 5500000
from public.salary_config
where effective_date < date '2026-10-01'
  and not exists (select 1 from public.salary_config where effective_date = date '2026-10-01')
order by effective_date desc
limit 1;

-- Nếu đã có sẵn phiên bản từ 01/10/2026 trở đi thì gắn mức cho các bản đó
update public.salary_config
   set muc_luong_hd235 = 5500000
 where effective_date >= date '2026-10-01' and muc_luong_hd235 is null;
