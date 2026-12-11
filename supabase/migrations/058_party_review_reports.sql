-- =====================================================================
-- 058 — Module 9 GĐ3: Tab 2 "Kiểm tra, Kiểm soát Kết quả"
-- Thiết kế: docs/dang-bo/GD3_GD4_KIEM_TRA_DIEU_HANH.md
--   - party_branch_tracking   : bảng theo dõi đảng viên × thông báo (kể cả Chưa nộp)
--   - party_submission_detail : bài làm đầy đủ (đề CÓ đáp án) cho người kiểm tra
--   - party_review            : Xác nhận Đạt / Yêu cầu bổ sung (cấp ủy, Đảng ủy)
--   - party_submission_reviews: lịch sử duyệt
--   - party_branch_reports    : báo cáo chi bộ gửi Đảng ủy (máy chủ tự tổng hợp)
--   - Realtime cho party_submissions (KPI tự cập nhật; RLS vẫn áp)
-- Admin kỹ thuật chỉ XEM (party_can_view), không duyệt / gửi báo cáo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Lịch sử duyệt
-- ---------------------------------------------------------------------
create table if not exists public.party_submission_reviews (
  id             uuid primary key default gen_random_uuid(),
  submission_id  uuid not null references public.party_submissions(id) on delete cascade,
  decision       public.party_submission_status not null check (decision <> 'pending'),
  note           text check (note is null or char_length(note) <= 2000),
  reviewer_id    uuid references public.users(id) on delete set null,
  reviewer_name  text,
  created_at     timestamptz not null default now()
);
create index if not exists idx_party_reviews_sub on public.party_submission_reviews (submission_id, created_at desc);

revoke all on table public.party_submission_reviews from anon, authenticated;
grant select on table public.party_submission_reviews to authenticated;
alter table public.party_submission_reviews enable row level security;
drop policy if exists party_reviews_read on public.party_submission_reviews;
create policy party_reviews_read on public.party_submission_reviews for select to authenticated
  using (exists (select 1 from public.party_submissions s
                 where s.id = submission_id and (s.user_id = auth.uid() or public.party_can_view(s.branch_id))));

-- ---------------------------------------------------------------------
-- 2. Bảng theo dõi
-- ---------------------------------------------------------------------
create or replace function public.party_branch_tracking(p_branch uuid, p_ann uuid default null)
returns table (
  announcement_id uuid, title text, deadline timestamptz, ann_status text, task_mode text,
  member_id uuid, full_name text, party_code text,
  submission_id uuid, status text, quiz_score numeric, quiz_max numeric, file_count integer,
  is_late boolean, submitted_at timestamptz, reviewed_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.party_can_view(p_branch) then
    raise exception 'Không có quyền xem kết quả của chi bộ này' using errcode = '42501';
  end if;
  return query
    select a.id, a.title, a.deadline, a.status::text, a.task_mode::text,
           m.id, m.full_name, m.party_code,
           s.id,
           case when s.id is null or s.submitted_at is null then 'not_submitted' else s.status::text end,
           s.quiz_score, s.quiz_max,
           coalesce((select count(*)::integer from public.party_submission_files f
                     where f.submission_id = s.id and f.deleted_at is null), 0),
           coalesce(s.is_late, false), s.submitted_at, s.reviewed_at
    from public.party_announcements a
    join public.party_members m on m.branch_id = a.branch_id and m.deleted_at is null and m.is_active
    left join public.party_submissions s on s.announcement_id = a.id and s.member_id = m.id
    where a.branch_id = p_branch and a.deleted_at is null and a.status <> 'draft'
      and (a.task_mode <> 'none' or a.allow_upload)
      and (p_ann is null or a.id = p_ann)
    order by a.created_at desc, m.full_name;
end $$;

-- ---------------------------------------------------------------------
-- 3. Chi tiết bài làm cho người kiểm tra (đề có đáp án)
-- ---------------------------------------------------------------------
create or replace function public.party_submission_detail(p_sub uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare v_s public.party_submissions; v jsonb;
begin
  select * into v_s from public.party_submissions where id = p_sub;
  if v_s.id is null or not public.party_can_view(v_s.branch_id) then
    raise exception 'Không có quyền xem bài làm này' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'submission', to_jsonb(v_s),
    'member', (select jsonb_build_object('full_name', m.full_name, 'party_code', m.party_code)
               from public.party_members m where m.id = v_s.member_id),
    'announcement', (select jsonb_build_object('id', a.id, 'title', a.title, 'kind', a.kind, 'task_mode', a.task_mode,
                                               'external_url', a.external_url, 'allow_upload', a.allow_upload,
                                               'deadline', a.deadline, 'status', a.status)
                     from public.party_announcements a where a.id = v_s.announcement_id),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'sort', q.sort, 'kind', q.kind, 'prompt', q.prompt,
                                                               'options', q.options, 'correct_index', q.correct_index,
                                                               'points', q.points) order by q.sort)
                           from public.party_quiz_questions q where q.announcement_id = v_s.announcement_id), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'file_name', f.file_name, 'mime_type', f.mime_type,
                                                           'size_bytes', f.size_bytes, 'created_at', f.created_at) order by f.created_at)
                       from public.party_submission_files f where f.submission_id = v_s.id and f.deleted_at is null), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('decision', r.decision, 'note', r.note,
                                                             'reviewer_name', r.reviewer_name, 'created_at', r.created_at)
                                          order by r.created_at desc)
                         from public.party_submission_reviews r where r.submission_id = v_s.id), '[]'::jsonb),
    'can_review', public.party_can_manage(v_s.branch_id)
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 4. Duyệt bài
-- ---------------------------------------------------------------------
create or replace function public.party_review(p_sub uuid, p_decision text, p_note text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_s public.party_submissions; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_name text;
begin
  select * into v_s from public.party_submissions where id = p_sub for update;
  if v_s.id is null or not public.party_can_manage(v_s.branch_id) then
    raise exception 'Chỉ cấp ủy chi bộ hoặc Đảng ủy được kiểm tra bài' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'revision_needed') then raise exception 'Kết luận không hợp lệ'; end if;
  if v_s.submitted_at is null then raise exception 'Đảng viên chưa nộp bài'; end if;
  if p_decision = 'revision_needed' and v_note is null then
    raise exception 'Yêu cầu bổ sung phải ghi rõ nội dung cần bổ sung';
  end if;
  if v_note is not null and char_length(v_note) > 2000 then raise exception 'Nhận xét quá 2.000 ký tự'; end if;

  select coalesce(e.ho_ten, u.cccd) into v_name
  from public.users u left join public.employees e on e.id = u.employee_id where u.id = auth.uid();

  update public.party_submissions set
    status = p_decision::public.party_submission_status,
    reviewer_note = v_note, reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_sub;

  insert into public.party_submission_reviews (submission_id, decision, note, reviewer_id, reviewer_name)
  values (p_sub, p_decision::public.party_submission_status, v_note, auth.uid(), v_name);
end $$;

-- ---------------------------------------------------------------------
-- 5. Số liệu chi bộ theo kỳ (dùng cho báo cáo + tổng quan Đảng ủy). Nội bộ.
-- ---------------------------------------------------------------------
create or replace function public.party__branch_stats(p_branch uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public
as $$
  with anns as (
    select a.* from public.party_announcements a
    where a.branch_id = p_branch and a.deleted_at is null and a.status <> 'draft'
      and (a.task_mode <> 'none' or a.allow_upload)
      and (coalesce(a.published_at, a.created_at) at time zone 'Asia/Ho_Chi_Minh')::date between p_from and p_to),
  mem as (
    select m.id from public.party_members m
    where m.branch_id = p_branch and m.deleted_at is null and m.is_active),
  cells as (
    select a.id as ann_id,
           case when s.id is null or s.submitted_at is null then 'not_submitted' else s.status::text end as st,
           case when s.quiz_max > 0 then s.quiz_score / s.quiz_max end as score_ratio
    from anns a cross join mem m
    left join public.party_submissions s on s.announcement_id = a.id and s.member_id = m.id),
  per_ann as (
    select a.id, a.title, a.kind, a.deadline, a.published_at,
           count(c.*) as required,
           count(c.*) filter (where c.st = 'approved') as approved,
           count(c.*) filter (where c.st = 'pending') as pending,
           count(c.*) filter (where c.st = 'revision_needed') as revision_needed,
           count(c.*) filter (where c.st = 'not_submitted') as not_submitted,
           round(avg(c.score_ratio) * 100, 1) as avg_score_pct
    from anns a left join cells c on c.ann_id = a.id
    group by a.id, a.title, a.kind, a.deadline, a.published_at)
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'members', (select count(*) from mem),
    'announcements', coalesce((select jsonb_agg(to_jsonb(p) order by p.published_at) from per_ann p), '[]'::jsonb),
    'totals', jsonb_build_object(
      'announcements', (select count(*) from anns),
      'required', (select count(*) from cells),
      'approved', (select count(*) from cells where st = 'approved'),
      'pending', (select count(*) from cells where st = 'pending'),
      'revision_needed', (select count(*) from cells where st = 'revision_needed'),
      'not_submitted', (select count(*) from cells where st = 'not_submitted'),
      'completion_rate', (select case when count(*) = 0 then null
                                      else round(100.0 * count(*) filter (where st = 'approved') / count(*), 1) end from cells)))
$$;

-- ---------------------------------------------------------------------
-- 6. Báo cáo chi bộ gửi Đảng ủy
-- ---------------------------------------------------------------------
create table if not exists public.party_branch_reports (
  id                 uuid primary key default gen_random_uuid(),
  branch_id          uuid not null references public.party_branches(id),
  period_type        text not null check (period_type in ('month', 'quarter', 'year')),
  period_start       date not null,
  period_end         date not null,
  period_label       text not null,
  snapshot           jsonb not null,
  note               text check (note is null or char_length(note) <= 4000),
  status             text not null default 'submitted' check (status in ('submitted', 'received')),
  submitted_by       uuid references public.users(id) on delete set null,
  submitted_by_name  text,
  submitted_at       timestamptz not null default now(),
  received_by        uuid references public.users(id) on delete set null,
  received_by_name   text,
  received_at        timestamptz,
  constraint uq_party_branch_report unique (branch_id, period_type, period_start)
);
revoke all on table public.party_branch_reports from anon, authenticated;
grant select on table public.party_branch_reports to authenticated;
alter table public.party_branch_reports enable row level security;
drop policy if exists party_reports_read on public.party_branch_reports;
create policy party_reports_read on public.party_branch_reports for select to authenticated
  using (public.party_can_view(branch_id));

/** Kỳ báo cáo: chuẩn hoá ngày đầu kỳ, tính ngày cuối + nhãn. */
create or replace function public.party__period(p_type text, p_date date,
  out p_start date, out p_end date, out p_label text)
language plpgsql immutable set search_path = public
as $$
begin
  if p_type = 'month' then
    p_start := date_trunc('month', p_date)::date;
    p_end := (p_start + interval '1 month - 1 day')::date;
    p_label := 'Tháng ' || to_char(p_start, 'MM/YYYY');
  elsif p_type = 'quarter' then
    p_start := date_trunc('quarter', p_date)::date;
    p_end := (p_start + interval '3 months - 1 day')::date;
    p_label := 'Quý ' || (array['I','II','III','IV'])[extract(quarter from p_start)::int] || '/' || to_char(p_start, 'YYYY');
  elsif p_type = 'year' then
    p_start := date_trunc('year', p_date)::date;
    p_end := (p_start + interval '1 year - 1 day')::date;
    p_label := 'Năm ' || to_char(p_start, 'YYYY');
  else
    raise exception 'Kỳ báo cáo không hợp lệ';
  end if;
end $$;

create or replace function public.party_branch_report_submit(p_branch uuid, p_type text, p_date date, p_note text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_p record; v_id uuid; v_old public.party_branch_reports; v_name text;
begin
  if not public.party_can_manage(p_branch) then
    raise exception 'Chỉ cấp ủy chi bộ được gửi báo cáo' using errcode = '42501';
  end if;
  select * into v_p from public.party__period(p_type, coalesce(p_date, current_date));
  select * into v_old from public.party_branch_reports
   where branch_id = p_branch and period_type = p_type and period_start = v_p.p_start;
  if v_old.status = 'received' then
    raise exception 'Đảng ủy đã xác nhận nhận báo cáo % — không gửi lại được', v_p.p_label;
  end if;
  select coalesce(e.ho_ten, u.cccd) into v_name
  from public.users u left join public.employees e on e.id = u.employee_id where u.id = auth.uid();

  insert into public.party_branch_reports (branch_id, period_type, period_start, period_end, period_label,
                                           snapshot, note, submitted_by, submitted_by_name, submitted_at)
  values (p_branch, p_type, v_p.p_start, v_p.p_end, v_p.p_label,
          public.party__branch_stats(p_branch, v_p.p_start, v_p.p_end),
          nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), v_name, now())
  on conflict (branch_id, period_type, period_start) do update set
    snapshot = excluded.snapshot, note = excluded.note, period_end = excluded.period_end,
    submitted_by = excluded.submitted_by, submitted_by_name = excluded.submitted_by_name, submitted_at = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.party_branch_report_receive(p_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_name text;
begin
  if not public.party_is_dang_uy() then
    raise exception 'Chỉ Đảng ủy V75 xác nhận nhận báo cáo' using errcode = '42501';
  end if;
  select coalesce(e.ho_ten, u.cccd) into v_name
  from public.users u left join public.employees e on e.id = u.employee_id where u.id = auth.uid();
  update public.party_branch_reports
     set status = 'received', received_by = auth.uid(), received_by_name = v_name, received_at = now()
   where id = p_id and status = 'submitted';
  if not found then raise exception 'Không tìm thấy báo cáo chờ nhận'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 7. Realtime + audit + quyền gọi hàm
-- ---------------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.party_submissions;
exception when duplicate_object then null; when undefined_object then null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['party_submission_reviews','party_branch_reports'] loop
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
    'public.party_branch_tracking(uuid, uuid)', 'public.party_submission_detail(uuid)',
    'public.party_review(uuid, text, text)', 'public.party_branch_report_submit(uuid, text, date, text)',
    'public.party_branch_report_receive(uuid)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.party__branch_stats(uuid, date, date)', 'public.party__period(text, date)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
