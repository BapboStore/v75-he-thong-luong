-- =====================================================================
-- 055 — Module 9 GĐ2: Chi bộ · Tab 1 "Hoạt động & Thông tin"
-- Thiết kế: docs/dang-bo/GD1_GD2_CHI_BO_HOAT_DONG.md
--   - party_announcements     : thông báo / nghị quyết / chuyên đề / hoạt động
--   - party_quiz_questions    : đề trắc nghiệm + tự luận (ĐÁP ÁN ẨN với client)
--   - party_submissions       : bài làm (1/đảng viên/thông báo) — CHỈ ghi qua RPC,
--                               máy chủ chấm điểm trắc nghiệm
--   - party_submission_files  : file minh chứng (bucket riêng tư party-submissions)
--   - party_file_access_logs  : nhật ký xem/tải file
-- Bảo mật: RLS + REVOKE anon; bài nộp/file không có quyền ghi trực tiếp.
-- =====================================================================

do $$ begin create type public.party_ann_kind as enum ('thong_bao', 'nghi_quyet', 'chuyen_de', 'hoat_dong');
exception when duplicate_object then null; end $$;
do $$ begin create type public.party_task_mode as enum ('none', 'quiz', 'external_url');
exception when duplicate_object then null; end $$;
do $$ begin create type public.party_ann_status as enum ('draft', 'published', 'closed');
exception when duplicate_object then null; end $$;
do $$ begin create type public.party_submission_status as enum ('pending', 'approved', 'revision_needed');
exception when duplicate_object then null; end $$;
do $$ begin create type public.party_question_kind as enum ('single', 'essay');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 1. Bảng
-- ---------------------------------------------------------------------
create table if not exists public.party_announcements (
  id               uuid primary key default gen_random_uuid(),
  branch_id        uuid not null references public.party_branches(id),
  kind             public.party_ann_kind not null default 'thong_bao',
  title            text not null check (char_length(btrim(title)) between 1 and 300),
  content          text not null default '' check (char_length(content) <= 20000),
  deadline         timestamptz,
  task_mode        public.party_task_mode not null default 'none',
  external_url     text check (external_url is null or (external_url ~ '^https://[^[:space:]]+$' and char_length(external_url) <= 1000)),
  allow_upload     boolean not null default false,
  status           public.party_ann_status not null default 'draft',
  secret_ack       boolean not null check (secret_ack),
  created_by       uuid references public.users(id) on delete set null,
  created_by_name  text,
  published_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  constraint party_ann_url_ck check (task_mode <> 'external_url' or external_url is not null)
);
create index if not exists idx_party_ann_branch on public.party_announcements (branch_id, created_at desc)
  where deleted_at is null;

create table if not exists public.party_quiz_questions (
  id               uuid primary key default gen_random_uuid(),
  announcement_id  uuid not null references public.party_announcements(id) on delete cascade,
  sort             integer not null default 0,
  kind             public.party_question_kind not null,
  prompt           text not null check (char_length(btrim(prompt)) between 1 and 2000),
  options          jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  correct_index    integer,
  points           numeric(6,2) not null default 1 check (points > 0 and points <= 100),
  constraint party_q_single_ck check (
    (kind = 'single' and jsonb_array_length(options) between 2 and 10
       and correct_index is not null and correct_index between 0 and jsonb_array_length(options) - 1)
    or (kind = 'essay' and correct_index is null))
);
create index if not exists idx_party_q_ann on public.party_quiz_questions (announcement_id, sort);

create table if not exists public.party_submissions (
  id               uuid primary key default gen_random_uuid(),
  announcement_id  uuid not null references public.party_announcements(id),
  member_id        uuid not null references public.party_members(id),
  user_id          uuid not null references public.users(id),
  branch_id        uuid not null references public.party_branches(id),
  quiz_answers     jsonb not null default '{}'::jsonb,   -- { "<question id>": <chỉ số đáp án> }
  essay_answers    jsonb not null default '{}'::jsonb,   -- { "<question id>": "<bài viết>" }
  quiz_score       numeric(8,2),
  quiz_max         numeric(8,2),
  external_done    boolean not null default false,
  status           public.party_submission_status not null default 'pending',
  is_late          boolean not null default false,
  submitted_at     timestamptz,
  reviewer_note    text,
  reviewed_by      uuid references public.users(id) on delete set null,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint uq_party_submission unique (announcement_id, member_id)
);
create index if not exists idx_party_sub_branch on public.party_submissions (branch_id, announcement_id);

create table if not exists public.party_submission_files (
  id               uuid primary key default gen_random_uuid(),
  submission_id    uuid not null references public.party_submissions(id) on delete cascade,
  announcement_id  uuid not null references public.party_announcements(id),
  member_id        uuid not null references public.party_members(id),
  storage_path     text not null unique,
  file_name        text not null check (char_length(file_name) between 1 and 255),
  mime_type        text not null,
  size_bytes       bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by      uuid references public.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create index if not exists idx_party_files_sub on public.party_submission_files (submission_id) where deleted_at is null;

create table if not exists public.party_file_access_logs (
  id          bigint generated always as identity primary key,
  file_id     uuid not null references public.party_submission_files(id),
  user_id     uuid references public.users(id) on delete set null,
  action      text not null check (action in ('view', 'download')),
  created_at  timestamptz not null default now()
);
create index if not exists idx_party_file_logs_file on public.party_file_access_logs (file_id, created_at desc);

revoke all on table public.party_announcements    from anon, authenticated;
revoke all on table public.party_quiz_questions   from anon, authenticated;
revoke all on table public.party_submissions      from anon, authenticated;
revoke all on table public.party_submission_files from anon, authenticated;
revoke all on table public.party_file_access_logs from anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Hàm quyền theo thông báo / đường dẫn file
-- ---------------------------------------------------------------------
create or replace function public.party_can_read_announcement(p_ann uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.party_announcements a
    where a.id = p_ann and a.deleted_at is null
      and (public.party_can_manage(a.branch_id)
           or (a.status <> 'draft' and a.branch_id = public.party_my_branch_id())))
$$;

/** uuid an toàn (chuỗi sai định dạng → NULL, không văng lỗi trong policy). */
create or replace function public.party__uuid(p text)
returns uuid language plpgsql immutable set search_path = public
as $$ begin return p::uuid; exception when others then return null; end $$;

/** Storage: được tải file lên <announcement>/<member của mình>/… khi thông báo đang mở nộp file. */
create or replace function public.party_can_upload_path(p_name text)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.party_announcements a
    join public.party_members m on m.id = public.party__uuid(split_part(p_name, '/', 2))
    where a.id = public.party__uuid(split_part(p_name, '/', 1))
      and a.deleted_at is null and a.status = 'published' and a.allow_upload
      and m.user_id = auth.uid() and m.deleted_at is null and m.is_active
      and m.branch_id = a.branch_id
      and not exists (select 1 from public.party_submissions s
                      where s.announcement_id = a.id and s.member_id = m.id and s.status = 'approved'))
$$;

/** Storage: đọc file = chính chủ hoặc người quản lý chi bộ (Chi ủy / Đảng ủy). */
create or replace function public.party_can_read_path(p_name text)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.party_announcements a
    join public.party_members m on m.id = public.party__uuid(split_part(p_name, '/', 2))
    where a.id = public.party__uuid(split_part(p_name, '/', 1))
      and (m.user_id = auth.uid() or public.party_can_manage(a.branch_id)))
$$;

-- ---------------------------------------------------------------------
-- 3. Trigger thông báo: điền người tạo, ngày đăng, chặn đăng đề rỗng
-- ---------------------------------------------------------------------
create or replace function public.party_announcements_fill()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    select coalesce(e.ho_ten, u.cccd) into new.created_by_name
    from public.users u left join public.employees e on e.id = u.employee_id
    where u.id = auth.uid();
    new.created_at := now();
    new.deleted_at := null;
  else
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
    if new.branch_id <> old.branch_id and exists (
      select 1 from public.party_submissions s where s.announcement_id = old.id) then
      raise exception 'Thông báo đã có bài nộp, không chuyển sang chi bộ khác được';
    end if;
  end if;
  new.title := btrim(new.title);
  if new.task_mode <> 'external_url' then new.external_url := null; end if;
  if new.status = 'published' then
    if new.task_mode = 'quiz' and not exists (
      select 1 from public.party_quiz_questions q where q.announcement_id = new.id) then
      raise exception 'Chưa soạn câu hỏi cho bài trắc nghiệm — không đăng được';
    end if;
    if tg_op = 'INSERT' or old.published_at is null then new.published_at := now(); end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_party_ann_fill on public.party_announcements;
create trigger trg_party_ann_fill before insert or update on public.party_announcements
  for each row execute function public.party_announcements_fill();

drop trigger if exists trg_party_sub_touch on public.party_submissions;
create trigger trg_party_sub_touch before update on public.party_submissions
  for each row execute function public.party_touch_updated_at();

-- ---------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------
alter table public.party_announcements    enable row level security;
alter table public.party_quiz_questions   enable row level security;
alter table public.party_submissions      enable row level security;
alter table public.party_submission_files enable row level security;
alter table public.party_file_access_logs enable row level security;

grant select, insert, update on table public.party_announcements to authenticated;
-- Đáp án đúng (correct_index) KHÔNG được cấp quyền đọc
grant select (id, announcement_id, sort, kind, prompt, options, points) on table public.party_quiz_questions to authenticated;
grant select on table public.party_submissions      to authenticated;
grant select on table public.party_submission_files to authenticated;
grant select on table public.party_file_access_logs to authenticated;

drop policy if exists party_ann_read on public.party_announcements;
create policy party_ann_read on public.party_announcements for select to authenticated
  using (deleted_at is null and (public.party_can_manage(branch_id)
         or (status <> 'draft' and branch_id = public.party_my_branch_id())));
drop policy if exists party_ann_ins on public.party_announcements;
create policy party_ann_ins on public.party_announcements for insert to authenticated
  with check (public.party_can_manage(branch_id) and deleted_at is null);
drop policy if exists party_ann_upd on public.party_announcements;
create policy party_ann_upd on public.party_announcements for update to authenticated
  using (deleted_at is null and public.party_can_manage(branch_id))
  with check (deleted_at is null and public.party_can_manage(branch_id));

drop policy if exists party_q_read on public.party_quiz_questions;
create policy party_q_read on public.party_quiz_questions for select to authenticated
  using (public.party_can_read_announcement(announcement_id));

drop policy if exists party_sub_read on public.party_submissions;
create policy party_sub_read on public.party_submissions for select to authenticated
  using (user_id = auth.uid() or public.party_can_manage(branch_id));

drop policy if exists party_files_read on public.party_submission_files;
create policy party_files_read on public.party_submission_files for select to authenticated
  using (deleted_at is null and exists (
    select 1 from public.party_submissions s
    where s.id = submission_id and (s.user_id = auth.uid() or public.party_can_manage(s.branch_id))));

drop policy if exists party_file_logs_read on public.party_file_access_logs;
create policy party_file_logs_read on public.party_file_access_logs for select to authenticated
  using (public.party_can_admin());

-- ---------------------------------------------------------------------
-- 5. RPC — cấp ủy
-- ---------------------------------------------------------------------
/** Xoá mềm thông báo (chỉ người quản lý chi bộ). */
create or replace function public.party_announcement_delete(p_ann uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_branch uuid;
begin
  select branch_id into v_branch from public.party_announcements where id = p_ann and deleted_at is null;
  if v_branch is null or not public.party_can_manage(v_branch) then
    raise exception 'Không có quyền xoá thông báo này' using errcode = '42501';
  end if;
  update public.party_announcements set deleted_at = now() where id = p_ann;
end $$;

/**
 * Lưu toàn bộ đề (thay thế đề cũ). p_questions: mảng
 *   [{ kind: 'single'|'essay', prompt, options: [..], correct_index, points }]
 * Chặn sửa đề khi đã có đảng viên nộp bài (tránh lệch điểm).
 */
create or replace function public.party_quiz_save(p_ann uuid, p_questions jsonb)
returns integer language plpgsql security definer set search_path = public
as $$
declare
  v_branch uuid; v_q jsonb; v_i integer := 0; v_kind public.party_question_kind;
begin
  select branch_id into v_branch from public.party_announcements where id = p_ann and deleted_at is null;
  if v_branch is null or not public.party_can_manage(v_branch) then
    raise exception 'Không có quyền soạn đề cho thông báo này' using errcode = '42501';
  end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) = 0 then
    raise exception 'Đề phải có ít nhất 1 câu hỏi';
  end if;
  if jsonb_array_length(p_questions) > 100 then
    raise exception 'Tối đa 100 câu hỏi';
  end if;
  if exists (select 1 from public.party_submissions s where s.announcement_id = p_ann
             and (s.quiz_answers <> '{}'::jsonb or s.essay_answers <> '{}'::jsonb)) then
    raise exception 'Đã có đảng viên làm bài — không sửa đề được nữa';
  end if;
  delete from public.party_quiz_questions where announcement_id = p_ann;
  for v_q in select * from jsonb_array_elements(p_questions) loop
    v_kind := (v_q->>'kind')::public.party_question_kind;
    insert into public.party_quiz_questions (announcement_id, sort, kind, prompt, options, correct_index, points)
    values (p_ann, v_i, v_kind, btrim(v_q->>'prompt'),
            case when v_kind = 'single' then coalesce(v_q->'options', '[]'::jsonb) else '[]'::jsonb end,
            case when v_kind = 'single' then (v_q->>'correct_index')::integer else null end,
            coalesce((v_q->>'points')::numeric, 1));
    v_i := v_i + 1;
  end loop;
  return v_i;
end $$;

/** Đề kèm đáp án — chỉ người quản lý chi bộ (để sửa đề). */
create or replace function public.party_quiz_for_edit(p_ann uuid)
returns setof public.party_quiz_questions
language plpgsql stable security definer set search_path = public
as $$
declare v_branch uuid;
begin
  select branch_id into v_branch from public.party_announcements where id = p_ann and deleted_at is null;
  if v_branch is null or not public.party_can_manage(v_branch) then
    raise exception 'Không có quyền xem đáp án' using errcode = '42501';
  end if;
  return query select * from public.party_quiz_questions where announcement_id = p_ann order by sort;
end $$;

-- ---------------------------------------------------------------------
-- 6. RPC — đảng viên làm bài / nộp file
-- ---------------------------------------------------------------------
/** Lấy (hoặc tạo) bài làm của chính mình; kiểm tra quyền + trạng thái. Nội bộ. */
create or replace function public.party__my_submission(p_ann uuid)
returns public.party_submissions language plpgsql security definer set search_path = public
as $$
declare
  v_ann public.party_announcements; v_member uuid; v_sub public.party_submissions;
begin
  select * into v_ann from public.party_announcements where id = p_ann and deleted_at is null;
  if v_ann.id is null then raise exception 'Không tìm thấy thông báo'; end if;
  select m.id into v_member from public.party_members m
  where m.user_id = auth.uid() and m.deleted_at is null and m.is_active and m.branch_id = v_ann.branch_id;
  if v_member is null then
    raise exception 'Bạn không phải đảng viên của chi bộ này' using errcode = '42501';
  end if;
  if v_ann.status = 'draft' then raise exception 'Thông báo chưa được đăng'; end if;
  if v_ann.status = 'closed' then raise exception 'Thông báo đã đóng, không nhận bài nữa'; end if;

  select * into v_sub from public.party_submissions where announcement_id = p_ann and member_id = v_member;
  if v_sub.id is null then
    insert into public.party_submissions (announcement_id, member_id, user_id, branch_id)
    values (p_ann, v_member, auth.uid(), v_ann.branch_id)
    returning * into v_sub;
  elsif v_sub.status = 'approved' then
    raise exception 'Bài đã được Chi ủy xác nhận Đạt — không sửa được nữa';
  end if;
  return v_sub;
end $$;

/**
 * Nộp phần Bước 1. Máy chủ chấm trắc nghiệm.
 *   p_quiz   : { "<question id>": <chỉ số đáp án> }
 *   p_essays : { "<question id>": "<bài viết>" }
 *   p_external_done : đã thực hiện xong link ngoài
 * Trả về { score, max, status, is_late }.
 */
create or replace function public.party_submit(p_ann uuid, p_quiz jsonb, p_essays jsonb, p_external_done boolean)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_ann public.party_announcements; v_sub public.party_submissions; v_q record;
  v_score numeric := 0; v_max numeric := 0; v_ans text; v_quiz jsonb := '{}'::jsonb; v_ess jsonb := '{}'::jsonb;
  v_late boolean;
begin
  v_sub := public.party__my_submission(p_ann);
  select * into v_ann from public.party_announcements where id = p_ann;

  if v_ann.task_mode = 'quiz' then
    for v_q in select * from public.party_quiz_questions where announcement_id = p_ann order by sort loop
      if v_q.kind = 'single' then
        v_ans := p_quiz->>(v_q.id::text);
        if v_ans is null or v_ans !~ '^[0-9]+$' then
          raise exception 'Còn câu trắc nghiệm chưa chọn đáp án';
        end if;
        v_max := v_max + v_q.points;
        if v_ans::integer = v_q.correct_index then v_score := v_score + v_q.points; end if;
        v_quiz := v_quiz || jsonb_build_object(v_q.id::text, v_ans::integer);
      else
        v_ans := btrim(coalesce(p_essays->>(v_q.id::text), ''));
        if v_ans = '' then raise exception 'Còn câu tự luận chưa trả lời'; end if;
        if char_length(v_ans) > 10000 then raise exception 'Câu tự luận dài quá 10.000 ký tự'; end if;
        v_ess := v_ess || jsonb_build_object(v_q.id::text, v_ans);
      end if;
    end loop;
  elsif v_ann.task_mode = 'external_url' then
    if not coalesce(p_external_done, false) then
      raise exception 'Hãy xác nhận đã thực hiện xong nhiệm vụ theo đường link';
    end if;
  else
    raise exception 'Thông báo này không có phần thực hiện qua link';
  end if;

  v_late := v_ann.deadline is not null and now() > v_ann.deadline;
  update public.party_submissions set
    quiz_answers  = v_quiz,
    essay_answers = v_ess,
    quiz_score    = case when v_ann.task_mode = 'quiz' and v_max > 0 then v_score end,
    quiz_max      = case when v_ann.task_mode = 'quiz' and v_max > 0 then v_max end,
    external_done = (v_ann.task_mode = 'external_url'),
    status        = 'pending',
    is_late       = v_late,
    submitted_at  = now()
  where id = v_sub.id;

  return jsonb_build_object('score', case when v_max > 0 then v_score end,
                            'max', case when v_max > 0 then v_max end,
                            'status', 'pending', 'is_late', v_late);
end $$;

/** Ghi nhận file đã tải lên Storage (Bước 2). Bắt buộc xác nhận không chứa bí mật nhà nước. */
create or replace function public.party_file_add(p_ann uuid, p_path text, p_name text, p_mime text,
                                                 p_size bigint, p_secret_ack boolean)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_ann public.party_announcements; v_sub public.party_submissions; v_id uuid;
begin
  if not coalesce(p_secret_ack, false) then
    raise exception 'Phải xác nhận tài liệu không thuộc danh mục Bí mật Nhà nước';
  end if;
  v_sub := public.party__my_submission(p_ann);
  select * into v_ann from public.party_announcements where id = p_ann;
  if not v_ann.allow_upload then raise exception 'Thông báo này không nhận nộp file'; end if;
  if p_path is null or p_path not like (p_ann::text || '/' || v_sub.member_id::text || '/%') then
    raise exception 'Đường dẫn file không hợp lệ';
  end if;
  if p_mime not in ('application/pdf', 'image/jpeg', 'image/png',
                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document') then
    raise exception 'Chỉ nhận file PDF, DOCX, JPG, PNG';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'party-submissions' and o.name = p_path) then
    raise exception 'Không thấy file trên kho lưu trữ — tải lên lại';
  end if;
  if (select count(*) from public.party_submission_files f
      where f.submission_id = v_sub.id and f.deleted_at is null) >= 10 then
    raise exception 'Tối đa 10 file cho mỗi bài';
  end if;

  insert into public.party_submission_files
    (submission_id, announcement_id, member_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  values (v_sub.id, p_ann, v_sub.member_id, p_path, left(btrim(p_name), 255), p_mime, p_size, auth.uid())
  returning id into v_id;

  update public.party_submissions set
    status = 'pending', submitted_at = now(),
    is_late = (v_ann.deadline is not null and now() > v_ann.deadline)
  where id = v_sub.id;
  return v_id;
end $$;

/** Gỡ file của chính mình khi bài chưa Đạt; trả về đường dẫn để client xoá khỏi Storage. */
create or replace function public.party_file_remove(p_file uuid)
returns text language plpgsql security definer set search_path = public
as $$
declare v_f public.party_submission_files; v_status public.party_submission_status;
begin
  select f.* into v_f from public.party_submission_files f
  join public.party_members m on m.id = f.member_id
  where f.id = p_file and f.deleted_at is null and m.user_id = auth.uid();
  if v_f.id is null then raise exception 'Không có quyền gỡ file này' using errcode = '42501'; end if;
  select status into v_status from public.party_submissions where id = v_f.submission_id;
  if v_status = 'approved' then raise exception 'Bài đã được xác nhận Đạt — không gỡ file được'; end if;
  update public.party_submission_files set deleted_at = now() where id = p_file;
  return v_f.storage_path;
end $$;

/** Mở/tải file: kiểm quyền + ghi nhật ký, trả đường dẫn để tạo signed URL ngắn hạn. */
create or replace function public.party_file_open(p_file uuid, p_action text default 'view')
returns text language plpgsql security definer set search_path = public
as $$
declare v_path text;
begin
  select f.storage_path into v_path
  from public.party_submission_files f
  join public.party_submissions s on s.id = f.submission_id
  where f.id = p_file and f.deleted_at is null
    and (s.user_id = auth.uid() or public.party_can_manage(s.branch_id));
  if v_path is null then raise exception 'Không có quyền xem file này' using errcode = '42501'; end if;
  insert into public.party_file_access_logs (file_id, user_id, action)
  values (p_file, auth.uid(), case when p_action = 'download' then 'download' else 'view' end);
  return v_path;
end $$;

-- ---------------------------------------------------------------------
-- 7. Storage: bucket riêng tư party-submissions
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('party-submissions', 'party-submissions', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

drop policy if exists party_submissions_obj_insert on storage.objects;
create policy party_submissions_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'party-submissions' and public.party_can_upload_path(name));
drop policy if exists party_submissions_obj_read on storage.objects;
create policy party_submissions_obj_read on storage.objects for select to authenticated
  using (bucket_id = 'party-submissions' and public.party_can_read_path(name));
-- Xoá: chỉ file của chính mình, đã được gỡ khỏi bài (party_file_remove) hoặc chưa từng ghi nhận
drop policy if exists party_submissions_obj_delete on storage.objects;
create policy party_submissions_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'party-submissions'
         and exists (select 1 from public.party_members m
                     where m.id = public.party__uuid(split_part(name, '/', 2)) and m.user_id = auth.uid())
         and not exists (select 1 from public.party_submission_files f
                         where f.storage_path = name and f.deleted_at is null));

-- ---------------------------------------------------------------------
-- 8. Audit + quyền gọi hàm
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['party_announcements','party_submissions','party_submission_files'] loop
    execute format('drop trigger if exists trg_audit_%s_ins on public.%I', t, t);
    execute format('create trigger trg_audit_%s_ins after insert on public.%I for each row execute function public.audit_row()', t, t);
    execute format('drop trigger if exists trg_audit_%s_upd on public.%I', t, t);
    execute format('create trigger trg_audit_%s_upd after update on public.%I for each row
                    when (old.* is distinct from new.*) execute function public.audit_row()', t, t);
  end loop;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.party_can_read_announcement(uuid)', 'public.party_can_upload_path(text)', 'public.party_can_read_path(text)',
    'public.party_announcement_delete(uuid)', 'public.party_quiz_save(uuid, jsonb)', 'public.party_quiz_for_edit(uuid)',
    'public.party_submit(uuid, jsonb, jsonb, boolean)',
    'public.party_file_add(uuid, text, text, text, bigint, boolean)',
    'public.party_file_remove(uuid)', 'public.party_file_open(uuid, text)', 'public.party__uuid(text)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.party__my_submission(uuid)', 'public.party_announcements_fill()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
