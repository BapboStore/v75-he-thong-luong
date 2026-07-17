-- =====================================================================
-- 018 — RPC ghi log ĐĂNG XUẤT vào activity_logs (D2, v0.19)
-- =====================================================================
-- Đăng nhập (thành công/sai/khoá) đã được Edge Function auth-lockout ghi
-- bằng service_role. Đăng xuất xảy ra hoàn toàn client-side nên cần một
-- RPC SECURITY DEFINER nhỏ: chỉ ghi đúng 1 dòng log cho CHÍNH người gọi.
-- =====================================================================

create or replace function public.log_my_logout()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cccd text;
begin
  if auth.uid() is null then
    return; -- chưa đăng nhập → không có gì để log
  end if;
  select cccd into v_cccd from public.users where id = auth.uid();

  insert into public.activity_logs
    (user_id, user_cccd, action, entity_type, entity_id, old_value, new_value, description)
  values
    (auth.uid(), v_cccd, 'logout.users', 'users', auth.uid(), null, null, 'Đăng xuất');
end;
$$;

-- Chặn anon theo đúng quy trình (default privileges của Supabase cấp thẳng
-- cho anon + authenticated → revoke tường minh rồi grant lại).
revoke all on function public.log_my_logout() from public, anon, authenticated;
grant execute on function public.log_my_logout() to authenticated;
