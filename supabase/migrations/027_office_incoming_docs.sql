-- =====================================================================
-- 027 — Văn phòng cá nhân: Văn bản đến (v0.33)
-- =====================================================================
-- Mỗi người dùng có "văn phòng" RIÊNG — chỉ chủ sở hữu xem/sửa/xoá văn bản
-- và đầu mục công việc của mình (kể cả admin cũng không xem được: đây là
-- sổ theo dõi cá nhân, không phải sổ văn thư của đơn vị).
--   - office_doc_categories: đầu mục công việc do người dùng tự tạo, kèm
--     danh sách từ khoá để client TỰ PHÂN LOẠI văn bản khi upload.
--   - office_incoming_docs: văn bản đến. Thông tin (nơi ban hành, số ký
--     hiệu, ngày VB, trích yếu, hạn xử lý) do client bóc tách từ PDF/DOCX
--     rồi người dùng xác nhận/sửa — server chỉ lưu.
--   - File gốc ở bucket riêng tư 'office-docs', đường dẫn
--     <auth.uid()>/<uuid>.<ext> (không dùng tên tiếng Việt làm key storage;
--     tên hiển thị/tải về nằm ở cột file_name, đổi được).
-- =====================================================================

create table if not exists public.office_doc_categories (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references public.users(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 120),
  keywords    text[] not null default '{}',
  color       text not null default 'slate',
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  unique (owner_id, name)
);
create index if not exists office_doc_categories_owner on public.office_doc_categories(owner_id, sort_order);

create table if not exists public.office_incoming_docs (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references public.users(id) on delete cascade,
  category_id    uuid references public.office_doc_categories(id) on delete set null,
  file_name      text not null check (length(trim(file_name)) between 1 and 255),
  original_name  text,
  storage_path   text not null,
  file_type      text,
  file_size      bigint,
  uploaded_at    timestamptz not null default now(),
  noi_ban_hanh   text,
  so_ky_hieu     text,
  ngay_van_ban   date,
  trich_yeu      text,
  deadline       date,
  deadline_note  text,
  -- Văn bản trích được (cắt 60k ký tự) — để tìm kiếm + phân loại lại khi
  -- người dùng thêm/sửa từ khoá đầu mục, không phải tải lại file.
  content_text   text,
  note           text,
  is_done        boolean not null default false,
  done_at        timestamptz,
  updated_at     timestamptz not null default now()
);
create index if not exists office_incoming_owner on public.office_incoming_docs(owner_id, uploaded_at desc);
create index if not exists office_incoming_deadline on public.office_incoming_docs(owner_id, is_done, deadline);

-- done_at + updated_at tự cập nhật
create or replace function public.office_incoming_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.is_done and (tg_op = 'INSERT' or not old.is_done) then
    new.done_at := now();
  elsif not new.is_done then
    new.done_at := null;
  end if;
  -- Không cho đổi chủ sở hữu
  if tg_op = 'UPDATE' then new.owner_id := old.owner_id; end if;
  return new;
end $$;

drop trigger if exists trg_office_incoming_touch on public.office_incoming_docs;
create trigger trg_office_incoming_touch
  before insert or update on public.office_incoming_docs
  for each row execute function public.office_incoming_touch();

-- ---------------------------------------------------------------------
-- RLS — chỉ chủ sở hữu
-- ---------------------------------------------------------------------
alter table public.office_doc_categories enable row level security;
alter table public.office_incoming_docs enable row level security;

revoke all on table public.office_doc_categories from anon;
revoke all on table public.office_incoming_docs from anon;
grant select, insert, update, delete on table public.office_doc_categories to authenticated;
grant select, insert, update, delete on table public.office_incoming_docs to authenticated;

drop policy if exists office_cat_owner on public.office_doc_categories;
create policy office_cat_owner on public.office_doc_categories
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists office_doc_owner on public.office_incoming_docs;
create policy office_doc_owner on public.office_incoming_docs
  for all to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and (category_id is null or exists (
      select 1 from public.office_doc_categories c
      where c.id = category_id and c.owner_id = auth.uid()
    ))
  );

-- ---------------------------------------------------------------------
-- Storage bucket riêng tư (20MB/file) — thư mục đầu = auth.uid()
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('office-docs', 'office-docs', false, 20971520)
on conflict (id) do update set file_size_limit = 20971520, public = false;

drop policy if exists office_docs_storage_insert on storage.objects;
create policy office_docs_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'office-docs' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists office_docs_storage_select on storage.objects;
create policy office_docs_storage_select on storage.objects
  for select to authenticated
  using (bucket_id = 'office-docs' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists office_docs_storage_delete on storage.objects;
create policy office_docs_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'office-docs' and split_part(name, '/', 1) = auth.uid()::text);
