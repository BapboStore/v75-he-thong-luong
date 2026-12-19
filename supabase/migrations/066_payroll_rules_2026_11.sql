-- =====================================================================
-- 066 — Chỉ tiêu công + cấu hình lương từ 11/2026 (theo Luong2026, T11-2026)
-- =====================================================================
-- Chỉ thêm cột và thêm 1 phiên bản cấu hình; tháng trước không đổi.
--   phep      : phần nghỉ phép nằm TRONG le_tet_hoc_phep (không tính ăn trưa)
--   om        : số ngày ốm (để in bảng tổng hợp công)
--   cong_vd   : công vận doanh của trạm kỹ thuật
--   cong_bv / cong_tg          : công bảo vệ / công thời gian + công khác của lái xe
--   k47_vuot / k1629_vuot      : công K từ công thứ 13, dùng tính thưởng PA 03
-- =====================================================================
alter table public.attendance_office
  add column if not exists phep numeric(5,2) default 0,
  add column if not exists om   numeric(5,2) default 0;
alter table public.attendance_security
  add column if not exists phep numeric(5,2) default 0,
  add column if not exists om   numeric(5,2) default 0;
alter table public.attendance_technician
  add column if not exists cong_vd numeric(5,2) default 0,
  add column if not exists phep numeric(5,2) default 0,
  add column if not exists om   numeric(5,2) default 0;
alter table public.attendance_driver
  add column if not exists cong_bv    numeric(5,2) default 0,
  add column if not exists cong_tg    numeric(5,2) default 0,
  add column if not exists phep       numeric(5,2) default 0,
  add column if not exists om         numeric(5,2) default 0,
  add column if not exists k47_vuot   numeric(5,2) default 0,
  add column if not exists k1629_vuot numeric(5,2) default 0;

-- Cấu hình hiệu lực 01/11/2026: ăn trưa 35.000/ngày, tối đa 770.000; km 1.500
insert into public.salary_config (
  effective_date, luong_co_so, tien_an_trua_max, giam_tru_ban_than, giam_tru_phu_thuoc,
  ty_le_bh_nld, ty_le_bh_dv, ty_le_cong_doan_phi, so_ngay_cong_chuan, he_so_lam_dem,
  don_gia_km_lai_xe, don_gia_an_trua_ngay, note, muc_luong_hd235
)
select date '2026-11-01', luong_co_so, 770000, giam_tru_ban_than, giam_tru_phu_thuoc,
       ty_le_bh_nld, ty_le_bh_dv, ty_le_cong_doan_phi, so_ngay_cong_chuan, he_so_lam_dem,
       1500, 35000, 'Theo bảng lương T11-2026 (Luong2026): ăn trưa 35.000/ngày, tối đa 770.000; km 1.500', muc_luong_hd235
  from public.salary_config
 where effective_date < date '2026-11-01'
   and not exists (select 1 from public.salary_config where effective_date = date '2026-11-01')
 order by effective_date desc
 limit 1;

insert into public.attendance_holidays (ngay, ten)
values ('2026-11-24', 'Ngày Văn hoá Việt Nam')
on conflict (ngay) do nothing;
