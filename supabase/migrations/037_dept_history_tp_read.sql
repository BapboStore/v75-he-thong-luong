-- =====================================================================
-- 037 — TP đọc ĐỦ lịch sử công tác của NV từng thuộc phòng mình (v0.39)
-- =====================================================================
-- 036 chỉ cho TP đọc các mốc có department_id = phòng mình → client chỉ thấy
-- 1 phần lịch sử và suy sai phòng theo tháng (VD TP Trạm chỉ thấy mốc "Trạm
-- từ T6" của ông Cường ⇒ tưởng T1 ông cũng ở Trạm). Cho TP đọc mọi mốc của
-- NV có ít nhất 1 mốc thuộc phòng mình. Dùng hàm security definer để policy
-- không tự tham chiếu bảng của chính nó (tránh đệ quy RLS).
-- =====================================================================

create or replace function public.employee_ever_in_dept(p_emp uuid, p_dept uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.employee_dept_history
                  where employee_id = p_emp and department_id = p_dept)
$$;
revoke all on function public.employee_ever_in_dept(uuid, uuid) from public, anon;
grant execute on function public.employee_ever_in_dept(uuid, uuid) to authenticated;

drop policy if exists emp_dept_hist_read on public.employee_dept_history;
create policy emp_dept_hist_read on public.employee_dept_history for select to authenticated using (
  public.is_admin_luong()
  or (public.current_user_role() = 'truong_phong'
      and public.employee_ever_in_dept(employee_id, public.current_user_dept()))
  or employee_id = public.current_employee_id()
);
