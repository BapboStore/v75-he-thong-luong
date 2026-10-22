-- =====================================================================
-- 028 — Văn phòng cá nhân: văn bản trả lời / kết quả xử lý (v0.33.1)
-- =====================================================================
-- Mỗi văn bản đến có thể đính kèm nhiều file trả lời. File nằm chung
-- bucket riêng tư 'office-docs' (thư mục đầu = auth.uid(), policy 027 đã
-- phủ), đường dẫn <uid>/replies/<uuid>.<ext>. Chỉ chủ sở hữu thấy.
-- =====================================================================

create table if not exists public.office_doc_replies (
  id            uuid primary key default gen_random_uuid(),
  doc_id        uuid not null references public.office_incoming_docs(id) on delete cascade,
  owner_id      uuid not null default auth.uid() references public.users(id) on delete cascade,
  file_name     text not null check (length(trim(file_name)) between 1 and 255),
  storage_path  text not null,
  file_type     text,
  file_size     bigint,
  uploaded_at   timestamptz not null default now()
);
create index if not exists office_doc_replies_doc on public.office_doc_replies(doc_id, uploaded_at);
create index if not exists office_doc_replies_owner on public.office_doc_replies(owner_id);

alter table public.office_doc_replies enable row level security;
revoke all on table public.office_doc_replies from anon;
grant select, insert, delete on table public.office_doc_replies to authenticated;

drop policy if exists office_reply_owner on public.office_doc_replies;
create policy office_reply_owner on public.office_doc_replies
  for all to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.office_incoming_docs d where d.id = doc_id and d.owner_id = auth.uid())
  );
