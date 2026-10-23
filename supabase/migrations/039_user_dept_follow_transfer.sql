-- =====================================================================
-- 039 — Phòng của tài khoản đi theo chuyển công tác (v0.40.1)
-- =====================================================================
-- Trước đây employee_transfer (036) chỉ đổi employees.department_id;
-- users.department_id (dùng cho RLS current_user_dept, menu theo phòng,
-- Sổ giao ca…) vẫn ở phòng cũ tới khi admin sửa tay ở trang Tài khoản.
--   - Trigger: employees.department_id đổi ⇒ tài khoản vai trò 'user' của NV
--     đó đổi theo. Trưởng phòng / admin KHÔNG tự đổi (phòng của TP là phòng
--     họ quản lý — admin chỉnh ở trang Tài khoản).
--   - Chuyển công tác hẹn tháng sau: hằng ngày 00:10 (giờ VN) đồng bộ
--     employees.department_id = phòng của tháng hiện tại theo lịch sử ⇒
--     trigger trên kéo theo tài khoản.
-- =====================================================================

create or replace function public.employee_user_dept_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.department_id is not null then
    update public.users u
       set department_id = new.department_id
     where u.employee_id = new.id
       and u.role = 'user'
       and u.department_id is distinct from new.department_id;
  end if;
  return new;
end $$;
revoke all on function public.employee_user_dept_sync() from public, anon, authenticated;

drop trigger if exists trg_employee_user_dept_sync on public.employees;
create trigger trg_employee_user_dept_sync
  after insert or update of department_id on public.employees
  for each row execute function public.employee_user_dept_sync();

-- Phòng hiện tại = phòng của tháng này theo lịch sử công tác
create or replace function public.sync_employee_current_depts()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update public.employees e
     set department_id = public.employee_dept_of(e.id, public.vn_month_start())
   where exists (select 1 from public.employee_dept_history h where h.employee_id = e.id)
     and e.department_id is distinct from public.employee_dept_of(e.id, public.vn_month_start());
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.sync_employee_current_depts() from public, anon, authenticated;

select cron.unschedule('v75_sync_employee_depts')
where exists (select 1 from cron.job where jobname = 'v75_sync_employee_depts');
-- 17:10 UTC = 00:10 giờ VN
select cron.schedule('v75_sync_employee_depts', '10 17 * * *', $$select public.sync_employee_current_depts()$$);

-- Đồng bộ ngay: phòng hiện tại + tài khoản nhân viên đang lệch
select public.sync_employee_current_depts();
update public.users u
   set department_id = e.department_id
  from public.employees e
 where e.id = u.employee_id
   and u.role = 'user'
   and e.department_id is not null
   and u.department_id is distinct from e.department_id;
