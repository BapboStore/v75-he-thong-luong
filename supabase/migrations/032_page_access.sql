-- =====================================================================
-- 032 — Phân quyền hiển thị trang (v0.36)
-- =====================================================================
-- Admin hệ thống bật/tắt từng trang (menu + route) theo vai trò và theo
-- từng tài khoản — để ẩn các trang đang làm dở khỏi người dùng.
--   - Không có dòng cho 1 trang ⇒ dùng mặc định trong code (vai trò gốc).
--   - roles       : vai trò được thấy (NULL = mọi vai trò mặc định của trang)
--   - allow_users : tài khoản được thấy dù vai trò bị tắt (VD người thử nghiệm)
--   - deny_users  : tài khoản bị ẩn dù vai trò được bật
-- Chỉ là lớp HIỂN THỊ: không mở rộng quyền dữ liệu — vai trò gốc trong code
-- + RLS vẫn là giới hạn trên. admin_he_thong luôn thấy mọi trang (chống tự khoá).
-- =====================================================================

create table if not exists public.page_access (
  path         text primary key,
  roles        text[],
  allow_users  uuid[] not null default '{}',
  deny_users   uuid[] not null default '{}',
  updated_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now()
);

create or replace function public.page_access_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists trg_page_access_touch on public.page_access;
create trigger trg_page_access_touch before insert or update on public.page_access
  for each row execute function public.page_access_touch();

alter table public.page_access enable row level security;
revoke all on table public.page_access from anon;
grant select, insert, update, delete on table public.page_access to authenticated;

drop policy if exists page_access_read on public.page_access;
create policy page_access_read on public.page_access for select to authenticated using (true);
drop policy if exists page_access_write on public.page_access;
create policy page_access_write on public.page_access for all to authenticated
  using (public.is_admin_he_thong()) with check (public.is_admin_he_thong());
