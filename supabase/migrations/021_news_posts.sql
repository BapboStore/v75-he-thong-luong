-- =====================================================================
-- 021 — Bản tin đơn vị (news_posts) + VÁ BẢO MẬT anon cho các bảng chat
-- (v0.23)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. VÁ BẢO MẬT (phát hiện khi rà 019/020):
--    Policy chat có nhánh không phụ thuộc auth (type='general', scope='all')
--    → ĐÚNG với cả request dùng anon key (công khai trong bundle JS), tức
--    người ngoài có thể ĐỌC tin nhắn kênh chung / ghim toàn đơn vị qua REST
--    + Realtime. Ghi/inserts đã tự chặn (trigger điền auth.uid() null → vi
--    phạm NOT NULL) nhưng đọc thì lọt. Vá triệt để bằng REVOKE anon khỏi
--    toàn bộ bảng Module 6 (đúng quy ước revoke-anon của dự án).
-- ---------------------------------------------------------------------

revoke all on table public.chat_channels  from anon;
revoke all on table public.chat_messages  from anon;
revoke all on table public.chat_reads     from anon;
revoke all on table public.chat_reactions from anon;
revoke all on table public.pinned_notes   from anon;
revoke all on table public.note_acks      from anon;

-- ---------------------------------------------------------------------
-- 1. BẢNG news_posts
-- ---------------------------------------------------------------------

create table if not exists public.news_posts (
  id              uuid primary key default gen_random_uuid(),
  title           text not null check (char_length(title) between 1 and 300),
  content         text not null check (char_length(content) between 1 and 20000),
  cover_path      text,
  is_pinned       boolean not null default false,
  created_by      uuid references public.users(id),
  created_by_name text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists news_posts_created on public.news_posts(created_at desc);

-- Chặn anon ngay từ đầu (default privileges cấp thẳng cho anon)
revoke all on table public.news_posts from anon;

create or replace function public.news_posts_fill()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    select coalesce(e.ho_ten, u.cccd) into new.created_by_name
    from public.users u
    left join public.employees e on e.id = u.employee_id
    where u.id = auth.uid();
    new.created_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_news_posts_fill on public.news_posts;
create trigger trg_news_posts_fill
  before insert or update on public.news_posts
  for each row execute function public.news_posts_fill();

revoke all on function public.news_posts_fill() from public, anon, authenticated;

-- RLS: mọi thành viên ĐÃ ĐĂNG NHẬP đọc; chỉ 2 admin viết/sửa/xoá
alter table public.news_posts enable row level security;

drop policy if exists news_posts_select on public.news_posts;
create policy news_posts_select on public.news_posts
  for select using (auth.uid() is not null);

drop policy if exists news_posts_insert on public.news_posts;
create policy news_posts_insert on public.news_posts
  for insert with check (public.is_admin_luong());

drop policy if exists news_posts_update on public.news_posts;
create policy news_posts_update on public.news_posts
  for update using (public.is_admin_luong()) with check (public.is_admin_luong());

drop policy if exists news_posts_delete on public.news_posts;
create policy news_posts_delete on public.news_posts
  for delete using (public.is_admin_luong());

-- Audit: ghi Nhật ký mọi thao tác đăng/sửa/xoá bài
drop trigger if exists trg_audit_news_posts on public.news_posts;
create trigger trg_audit_news_posts
  after insert or update or delete on public.news_posts
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- 2. BUCKET ảnh bìa (riêng tư, 5MB) — thành viên xem, admin tải lên/xoá
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('news-images', 'news-images', false, 5242880)
on conflict (id) do update set file_size_limit = 5242880, public = false;

drop policy if exists news_img_select on storage.objects;
create policy news_img_select on storage.objects
  for select to authenticated
  using (bucket_id = 'news-images');

drop policy if exists news_img_insert on storage.objects;
create policy news_img_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'news-images' and public.is_admin_luong());

drop policy if exists news_img_delete on storage.objects;
create policy news_img_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'news-images' and public.is_admin_luong());
