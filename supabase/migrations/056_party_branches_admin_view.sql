-- =====================================================================
-- 056 — Module 9: điều chỉnh theo xác nhận của người dùng (2026-11-23)
--   1. Chi bộ thật của Đảng bộ V75 (thí điểm: Chi bộ Phòng TCHC-KT;
--      2 chi bộ còn lại tạo sẵn, để trống)
--   2. Chức vụ trong cấp ủy chi bộ: party_roles.position
--   3. Admin kỹ thuật ĐƯỢC XEM bài nộp + file (chỉ xem, không duyệt/đăng)
--   4. Cấp Bộ KHÔNG xem dữ liệu (bỏ quyền đọc chi bộ của cap_bo)
-- Tên người không ghi ở đây (repo công khai) — gán cấp ủy trên giao diện/DB.
-- =====================================================================

-- 1. Chi bộ ------------------------------------------------------------
update public.party_branches
   set code = 'TCHCKT', name = 'Chi bộ Phòng Tổ chức Hành chính Kế toán', sort = 1
 where code = 'VP';
insert into public.party_branches (code, name, sort) values
  ('TCHCKT', 'Chi bộ Phòng Tổ chức Hành chính Kế toán', 1),
  ('KHDV',   'Chi bộ Kế hoạch Điều vận', 2),
  ('TBDDV',  'Chi bộ Trạm Bảo dưỡng Dịch vụ', 3)
on conflict (code) do nothing;

-- 2. Chức vụ cấp ủy -----------------------------------------------------
alter table public.party_roles
  add column if not exists position text
  check (position is null or position in ('bi_thu', 'pho_bi_thu', 'chi_uy_vien', 'dang_uy_vien'));

-- 3. Admin được xem ------------------------------------------------------
/** Xem nội dung chi bộ (bài nộp, file, mọi thông báo): người quản lý chi bộ hoặc admin kỹ thuật. */
create or replace function public.party_can_view(p_branch uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select public.party_can_manage(p_branch) or public.party_is_admin() $$;

revoke all on function public.party_can_view(uuid) from public, anon;
grant execute on function public.party_can_view(uuid) to authenticated;

create or replace function public.party_can_read_announcement(p_ann uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.party_announcements a
    where a.id = p_ann and a.deleted_at is null
      and (public.party_can_view(a.branch_id)
           or (a.status <> 'draft' and a.branch_id = public.party_my_branch_id())))
$$;

create or replace function public.party_can_read_path(p_name text)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.party_announcements a
    join public.party_members m on m.id = public.party__uuid(split_part(p_name, '/', 2))
    where a.id = public.party__uuid(split_part(p_name, '/', 1))
      and (m.user_id = auth.uid() or public.party_can_view(a.branch_id)))
$$;

drop policy if exists party_ann_read on public.party_announcements;
create policy party_ann_read on public.party_announcements for select to authenticated
  using (deleted_at is null and (public.party_can_view(branch_id)
         or (status <> 'draft' and branch_id = public.party_my_branch_id())));

drop policy if exists party_sub_read on public.party_submissions;
create policy party_sub_read on public.party_submissions for select to authenticated
  using (user_id = auth.uid() or public.party_can_view(branch_id));

drop policy if exists party_files_read on public.party_submission_files;
create policy party_files_read on public.party_submission_files for select to authenticated
  using (deleted_at is null and exists (
    select 1 from public.party_submissions s
    where s.id = submission_id and (s.user_id = auth.uid() or public.party_can_view(s.branch_id))));

create or replace function public.party_file_open(p_file uuid, p_action text default 'view')
returns text language plpgsql security definer set search_path = public
as $$
declare v_path text;
begin
  select f.storage_path into v_path
  from public.party_submission_files f
  join public.party_submissions s on s.id = f.submission_id
  where f.id = p_file and f.deleted_at is null
    and (s.user_id = auth.uid() or public.party_can_view(s.branch_id));
  if v_path is null then raise exception 'Không có quyền xem file này' using errcode = '42501'; end if;
  insert into public.party_file_access_logs (file_id, user_id, action)
  values (p_file, auth.uid(), case when p_action = 'download' then 'download' else 'view' end);
  return v_path;
end $$;

-- 4. Cấp Bộ không xem ------------------------------------------------------
drop policy if exists party_branches_read on public.party_branches;
create policy party_branches_read on public.party_branches for select to authenticated
  using (public.party_can_admin() or public.party_can_read_branch(id));
