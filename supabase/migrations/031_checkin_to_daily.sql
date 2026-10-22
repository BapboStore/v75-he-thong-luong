-- =====================================================================
-- 031 — Điểm danh theo tài khoản → tự ghi chấm công ngày (v0.36)
-- =====================================================================
-- Bỏ đường Google Form/Sheets + nhập file Excel: điểm danh chỉ qua app V75,
-- gắn với tài khoản đăng nhập (RPC attendance_check_in, migration 030).
--   - Trigger: lượt điểm danh HỢP LỆ (trong bán kính trụ sở) ⇒ ô công ngày
--     attendance_daily của NV hôm đó = 'X' nếu ô còn trống. Không ghi đè ô
--     trưởng phòng/admin đã nhập tay (P, CT, X/2...).
--   - Điểm danh ngoài phạm vi KHÔNG tự chấm — trưởng phòng xem chấm tay.
--   - Backfill các lượt hợp lệ đã có.
--   - Tắt cron đồng bộ Google Sheets (giữ bảng/dữ liệu cũ, không xoá).
-- =====================================================================

create or replace function public.attendance_checkin_to_daily()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.employee_id is null or not new.is_valid then
    return new;
  end if;
  insert into public.attendance_daily (employee_id, department_id, ngay, ky_hieu)
  select new.employee_id, e.department_id, new.ngay, 'X'
    from public.employees e where e.id = new.employee_id
  on conflict (employee_id, ngay) do update set ky_hieu = 'X'
    where public.attendance_daily.ky_hieu is null;
  return new;
end $$;

revoke all on function public.attendance_checkin_to_daily() from public, anon, authenticated;

drop trigger if exists trg_checkin_to_daily on public.attendance_checkins;
create trigger trg_checkin_to_daily
  after insert or update of employee_id, is_valid on public.attendance_checkins
  for each row execute function public.attendance_checkin_to_daily();

-- Backfill: các ngày đã có điểm danh hợp lệ mà ô công còn trống
insert into public.attendance_daily (employee_id, department_id, ngay, ky_hieu)
select distinct c.employee_id, e.department_id, c.ngay, 'X'
  from public.attendance_checkins c
  join public.employees e on e.id = c.employee_id
 where c.is_valid
on conflict (employee_id, ngay) do update set ky_hieu = 'X'
  where public.attendance_daily.ky_hieu is null;

-- Tắt đồng bộ Google Sheets
update public.attendance_sync_config set enabled = false where id = 1;
select cron.unschedule('v75_checkin_gsheet_sync')
where exists (select 1 from cron.job where jobname = 'v75_checkin_gsheet_sync');
