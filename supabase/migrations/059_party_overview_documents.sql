-- =====================================================================
-- 059 — Module 9 GĐ4: Điều hành Đảng ủy V75
-- Thiết kế: docs/dang-bo/GD3_GD4_KIEM_TRA_DIEU_HANH.md
--   - party_overview(from, to)   : số liệu hoàn thành theo chi bộ (Đảng ủy + admin)
--   - party_documents            : Văn bản & Nghị quyết Đảng ủy ban hành xuống chi bộ
--   - party_document_reads       : theo dõi đã đọc
--   - bucket riêng tư party-docs (PDF/DOCX, 20MB)
-- Chỉ Đảng ủy V75 ban hành; admin kỹ thuật chỉ xem; cấp Bộ không xem.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tổng quan
-- ---------------------------------------------------------------------
create or replace function public.party_overview(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.party_can_admin() then
    raise exception 'Chỉ Đảng ủy V75 và quản trị được xem tổng quan' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'Khoảng thời gian không hợp lệ'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'branch_id', b.id, 'code', b.code, 'name', b.name,
      'stats', public.party__branch_stats(b.id, p_from, p_to),
      'last_report', (select jsonb_build_object('id', r.id, 'period_label', r.period_label, 'status', r.status,
                                                'submitted_at', r.submitted_at)
                      from public.party_branch_reports r where r.branch_id = b.id
                      order by r.submitted_at desc limit 1))
      order by b.sort, b.name)
    from public.party_branches b where b.is_active), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- 2. Văn bản & Nghị quyết
-- ---------------------------------------------------------------------
create table if not exists public.party_documents (
  id                 uuid primary key default gen_random_uuid(),
  doc_type           text not null check (doc_type in ('nghi_quyet','chi_thi','ket_luan','huong_dan','ke_hoach','thong_bao','khac')),
  doc_number         text check (doc_number is null or char_length(doc_number) <= 60),
  title              text not null check (char_length(btrim(title)) between 1 and 500),
  summary            text check (summary is null or char_length(summary) <= 5000),
  issued_date        date,
  signer             text check (signer is null or char_length(signer) <= 200),
  target_all         boolean not null default true,
  target_branch_ids  uuid[] not null default '{}',
  storage_path       text unique,
  file_name          text check (file_name is null or char_length(file_name) <= 255),
  mime_type          text,
  size_bytes         bigint check (size_bytes is null or (size_bytes > 0 and size_bytes <= 20971520)),
  status             text not null default 'draft' check (status in ('draft', 'published')),
  secret_ack         boolean not null check (secret_ack),
  created_by         uuid references public.users(id) on delete set null,
  created_by_name    text,
  published_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  constraint party_doc_target_ck check (target_all or cardinality(target_branch_ids) > 0)
);
create index if not exists idx_party_docs_pub on public.party_documents (published_at desc) where deleted_at is null;

create table if not exists public.party_document_reads (
  document_id    uuid not null references public.party_documents(id) on delete cascade,
  user_id        uuid not null references public.users(id) on delete cascade,
  first_read_at  timestamptz not null default now(),
  last_read_at   timestamptz not null default now(),
  read_count     integer not null default 1,
  primary key (document_id, user_id)
);

revoke all on table public.party_documents      from anon, authenticated;
revoke all on table public.party_document_reads from anon, authenticated;

/** Người có liên quan tới Đảng bộ: đảng viên hoặc có vai trò cấp ủy / Đảng ủy. */
create or replace function public.party_is_participant()
returns boolean language sql stable security definer set search_path = public
as $$
  select public.party_my_member_id() is not null
      or exists (select 1 from public.party_roles r where r.user_id = auth.uid() and r.deleted_at is null
                 and r.role in ('chi_uy', 'dang_uy_v75'))
$$;

/** Đọc văn bản: Đảng ủy + admin đọc tất; người khác đọc văn bản đã ban hành gửi tới chi bộ mình. */
create or replace function public.party_can_read_document(p_doc uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.party_documents d
    where d.id = p_doc and d.deleted_at is null
      and (public.party_is_dang_uy() or public.party_is_admin()
           or (d.status = 'published' and public.party_is_participant()
               and (d.target_all
                    or public.party_my_branch_id() = any(d.target_branch_ids)
                    or exists (select 1 from public.party_roles r
                               where r.user_id = auth.uid() and r.deleted_at is null and r.role = 'chi_uy'
                                 and r.branch_id = any(d.target_branch_ids))))))
$$;

create or replace function public.party_documents_fill()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    select coalesce(e.ho_ten, u.cccd) into new.created_by_name
    from public.users u left join public.employees e on e.id = u.employee_id where u.id = auth.uid();
    new.created_at := now();
    new.deleted_at := null;
  else
    new.created_by := old.created_by; new.created_by_name := old.created_by_name; new.created_at := old.created_at;
  end if;
  new.title := btrim(new.title);
  if new.target_all then new.target_branch_ids := '{}'; end if;
  if new.storage_path is not null and (tg_op = 'INSERT' or new.storage_path is distinct from old.storage_path) then
    if not exists (select 1 from storage.objects o where o.bucket_id = 'party-docs' and o.name = new.storage_path) then
      raise exception 'Không thấy file văn bản trên kho lưu trữ — tải lên lại';
    end if;
    if new.mime_type not in ('application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') then
      raise exception 'Văn bản chỉ nhận PDF hoặc DOCX';
    end if;
  end if;
  if new.status = 'published' then
    if new.storage_path is null then raise exception 'Chưa đính kèm file văn bản — không ban hành được'; end if;
    if tg_op = 'INSERT' or old.published_at is null then new.published_at := now(); end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_party_documents_fill on public.party_documents;
create trigger trg_party_documents_fill before insert or update on public.party_documents
  for each row execute function public.party_documents_fill();

alter table public.party_documents      enable row level security;
alter table public.party_document_reads enable row level security;
grant select, insert, update on table public.party_documents to authenticated;
grant select on table public.party_document_reads to authenticated;

drop policy if exists party_docs_read on public.party_documents;
-- Đảng ủy/admin kiểm trực tiếp (không qua id): INSERT … RETURNING chưa thấy dòng mới trong hàm STABLE.
create policy party_docs_read on public.party_documents for select to authenticated
  using (deleted_at is null and (public.party_is_dang_uy() or public.party_is_admin()
                                 or public.party_can_read_document(id)));
drop policy if exists party_docs_ins on public.party_documents;
create policy party_docs_ins on public.party_documents for insert to authenticated
  with check (public.party_is_dang_uy() and deleted_at is null);
drop policy if exists party_docs_upd on public.party_documents;
create policy party_docs_upd on public.party_documents for update to authenticated
  using (public.party_is_dang_uy() and deleted_at is null)
  with check (public.party_is_dang_uy() and deleted_at is null);

drop policy if exists party_doc_reads_read on public.party_document_reads;
create policy party_doc_reads_read on public.party_document_reads for select to authenticated
  using (user_id = auth.uid() or public.party_can_admin());

create or replace function public.party_document_delete(p_doc uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.party_is_dang_uy() then raise exception 'Chỉ Đảng ủy V75 xoá văn bản' using errcode = '42501'; end if;
  update public.party_documents set deleted_at = now() where id = p_doc and deleted_at is null;
  if not found then raise exception 'Không tìm thấy văn bản'; end if;
end $$;

/** Mở văn bản: kiểm quyền + ghi đã đọc, trả đường dẫn để tạo signed URL ngắn hạn. */
create or replace function public.party_document_open(p_doc uuid)
returns text language plpgsql security definer set search_path = public
as $$
declare v_path text;
begin
  if not public.party_can_read_document(p_doc) then
    raise exception 'Không có quyền xem văn bản này' using errcode = '42501';
  end if;
  select storage_path into v_path from public.party_documents where id = p_doc;
  if v_path is null then raise exception 'Văn bản chưa có file'; end if;
  insert into public.party_document_reads (document_id, user_id) values (p_doc, auth.uid())
  on conflict (document_id, user_id) do update
    set last_read_at = now(), read_count = public.party_document_reads.read_count + 1;
  return v_path;
end $$;

/** Ai đã đọc / chưa đọc (đảng viên + cấp ủy thuộc nơi nhận) — Đảng ủy + admin. */
create or replace function public.party_document_read_stats(p_doc uuid)
returns table (user_id uuid, full_name text, branch_name text, first_read_at timestamptz, read_count integer)
language plpgsql stable security definer set search_path = public
as $$
declare v_d public.party_documents;
begin
  if not public.party_can_admin() then raise exception 'Không có quyền' using errcode = '42501'; end if;
  select * into v_d from public.party_documents where id = p_doc and deleted_at is null;
  if v_d.id is null then raise exception 'Không tìm thấy văn bản'; end if;
  return query
    with recipients as (
      select m.user_id, m.full_name, b.name as branch_name
      from public.party_members m join public.party_branches b on b.id = m.branch_id
      where m.deleted_at is null and m.is_active and (v_d.target_all or m.branch_id = any(v_d.target_branch_ids))
      union
      select r.user_id, coalesce(e.ho_ten, u.cccd)::text, b.name
      from public.party_roles r
      join public.users u on u.id = r.user_id
      left join public.employees e on e.id = u.employee_id
      join public.party_branches b on b.id = r.branch_id
      where r.deleted_at is null and r.role = 'chi_uy' and (v_d.target_all or r.branch_id = any(v_d.target_branch_ids))
        and not exists (select 1 from public.party_members m2 where m2.user_id = r.user_id and m2.deleted_at is null))
    select x.user_id, x.full_name::text, x.branch_name::text, rd.first_read_at, rd.read_count
    from recipients x
    left join public.party_document_reads rd on rd.document_id = p_doc and rd.user_id = x.user_id
    order by rd.first_read_at nulls last, x.full_name;
end $$;

-- ---------------------------------------------------------------------
-- 3. Storage: bucket riêng tư party-docs
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('party-docs', 'party-docs', false, 20971520,
        array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

drop policy if exists party_docs_obj_insert on storage.objects;
create policy party_docs_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'party-docs' and public.party_is_dang_uy());
drop policy if exists party_docs_obj_read on storage.objects;
create policy party_docs_obj_read on storage.objects for select to authenticated
  using (bucket_id = 'party-docs' and (
    public.party_is_dang_uy()
    or exists (select 1 from public.party_documents d
               where d.storage_path = name and public.party_can_read_document(d.id))));
drop policy if exists party_docs_obj_delete on storage.objects;
create policy party_docs_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'party-docs' and public.party_is_dang_uy()
         and not exists (select 1 from public.party_documents d where d.storage_path = name));

-- ---------------------------------------------------------------------
-- 4. Audit + quyền gọi hàm
-- ---------------------------------------------------------------------
drop trigger if exists trg_audit_party_documents_ins on public.party_documents;
create trigger trg_audit_party_documents_ins after insert on public.party_documents
  for each row execute function public.audit_row();
drop trigger if exists trg_audit_party_documents_upd on public.party_documents;
create trigger trg_audit_party_documents_upd after update on public.party_documents
  for each row when (old.* is distinct from new.*) execute function public.audit_row();

do $$
declare f text;
begin
  foreach f in array array[
    'public.party_overview(date, date)', 'public.party_is_participant()', 'public.party_can_read_document(uuid)',
    'public.party_document_delete(uuid)', 'public.party_document_open(uuid)', 'public.party_document_read_stats(uuid)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke all on function public.party_documents_fill() from public, anon, authenticated';
end $$;
