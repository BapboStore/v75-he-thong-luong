-- =====================================================================
-- 017 — RPC cho nhân viên tự cập nhật SĐT + email của CHÍNH MÌNH (A4, v0.18)
-- =====================================================================
-- Bảng `employees` chỉ admin_luong được sửa (RLS). Để NV tự cập nhật liên hệ
-- mà không nới quyền UPDATE cả bảng, ta dùng 1 RPC SECURITY DEFINER giới hạn:
--   - Chỉ tác động đúng dòng của người gọi (public.current_employee_id()).
--   - Chỉ đụng 2 cột: so_dien_thoai, email. KHÔNG cho sửa số tài khoản ngân
--     hàng (theo yêu cầu — STK do admin thay đổi).
-- Audit: trigger trg_audit_employees (migration 005) vẫn ghi lại thay đổi này.
-- =====================================================================

create or replace function public.update_my_contact(
  p_so_dien_thoai text,
  p_email text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp_id uuid;
begin
  v_emp_id := public.current_employee_id();
  if v_emp_id is null then
    raise exception 'Tài khoản chưa liên kết hồ sơ nhân viên.';
  end if;

  update public.employees
     set so_dien_thoai = nullif(btrim(coalesce(p_so_dien_thoai, '')), ''),
         email         = nullif(btrim(coalesce(p_email, '')), '')
   where id = v_emp_id;
end;
$$;

-- Supabase mặc định cấp EXECUTE trực tiếp cho anon + authenticated → phải revoke
-- tường minh rồi chỉ cấp lại cho authenticated (khớp cảnh báo trong TOM_TAT mục II).
revoke all on function public.update_my_contact(text, text) from public, anon, authenticated;
grant execute on function public.update_my_contact(text, text) to authenticated;
