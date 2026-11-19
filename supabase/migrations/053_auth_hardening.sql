-- =====================================================================
-- 053_auth_hardening.sql  (v0.48.1 — vá bảo mật khẩn 2026-11-19)
-- ---------------------------------------------------------------------
-- 1. CHẶN LEO THANG QUYỀN: policy users_update_self (002) cho phép người
--    dùng tự UPDATE mọi cột của dòng mình, kể cả `role` → ai đăng nhập
--    được cũng tự nâng lên admin_he_thong. Trigger BEFORE UPDATE dưới đây
--    chỉ cho người không phải admin_he_thong tự sửa các cột vô hại
--    (last_login_at, last_login_ip, must_change_password, updated_at).
--    Hàm SECURITY DEFINER / service_role (current_user khác authenticated)
--    không bị ảnh hưởng — vd. trigger 039 đổi phòng theo lịch sử.
-- 2. auth_verify_password: kiểm tra mật khẩu bằng bcrypt trên auth.users,
--    CHỈ service_role gọi được (Edge Function auth-lockout action=login).
--    Nhờ vậy đếm sai mật khẩu nằm hoàn toàn phía máy chủ và email đăng
--    nhập (ngẫu nhiên, không suy ra từ CCCD) chỉ trả về khi đúng mật khẩu.
-- =====================================================================

create or replace function public.users_guard_self_update()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Hàm definer / service_role / postgres: cho qua
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if public.is_admin_he_thong() then
    return new;
  end if;
  if new.id                is distinct from old.id
     or new.cccd           is distinct from old.cccd
     or new.role           is distinct from old.role
     or new.is_active      is distinct from old.is_active
     or new.employee_id    is distinct from old.employee_id
     or new.department_id  is distinct from old.department_id
     or new.created_at     is distinct from old.created_at
     or new.failed_attempts is distinct from old.failed_attempts
     or new.locked_until   is distinct from old.locked_until
     or new.lockout_count  is distinct from old.lockout_count
  then
    raise exception 'Không được tự sửa vai trò, phòng ban, trạng thái hoặc bộ đếm khoá của tài khoản.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_users_guard_self_update on public.users;
create trigger trg_users_guard_self_update
  before update on public.users
  for each row execute function public.users_guard_self_update();

create or replace function public.auth_verify_password(p_user_id uuid, p_password text)
returns boolean
language sql stable security definer
set search_path = public, extensions, auth
as $$
  select coalesce(
    (select u.encrypted_password is not null
            and u.encrypted_password <> ''
            and u.encrypted_password = extensions.crypt(p_password, u.encrypted_password)
       from auth.users u
      where u.id = p_user_id),
    false);
$$;

revoke all on function public.auth_verify_password(uuid, text) from public, anon, authenticated;
grant execute on function public.auth_verify_password(uuid, text) to service_role;
