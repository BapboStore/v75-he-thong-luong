-- =====================================================================
-- 019 — Module 6 GĐ1: Trao đổi nội bộ (chat kênh) + Ghi chú ghim (v0.20)
-- =====================================================================
-- Thiết kế chốt 2026-07-17:
--   - Kênh: 1 kênh 'general' (toàn đơn vị) + 1 kênh cho mỗi phòng ban.
--   - Thành viên thấy kênh chung + kênh phòng mình; 2 admin thấy tất cả.
--   - Tin nhắn realtime (publication supabase_realtime), soft-delete giữ vết.
--   - Xoá tin: của mình ≤15 phút, admin xoá mọi tin (qua RPC).
--   - Ghi chú ghim: truong_phong ghim cho phòng mình; admin ghim mọi phạm vi.
--   - Tên người gửi SNAPSHOT vào tin nhắn (employees RLS chặn user thường
--     đọc hồ sơ người khác → không join lúc đọc được).
--   - Lưu tin nhắn vĩnh viễn (không cron dọn).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. BẢNG
-- ---------------------------------------------------------------------

create table if not exists public.chat_channels (
  id            uuid primary key default gen_random_uuid(),
  code          text unique not null,
  name          text not null,
  type          text not null check (type in ('general','department')),
  department_id uuid references public.departments(id) on delete cascade,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  check (type = 'general' or department_id is not null)
);
create unique index if not exists chat_channels_dept_uniq
  on public.chat_channels(department_id) where type = 'department';

create table if not exists public.chat_messages (
  id           uuid primary key default gen_random_uuid(),
  channel_id   uuid not null references public.chat_channels(id) on delete cascade,
  sender_id    uuid not null references public.users(id) on delete cascade,
  -- Snapshot danh tính lúc gửi (không join users/employees lúc đọc)
  sender_cccd  text,
  sender_name  text,
  content      text not null check (char_length(content) between 1 and 4000),
  reply_to     uuid references public.chat_messages(id) on delete set null,
  created_at   timestamptz not null default now(),
  edited_at    timestamptz,
  deleted_at   timestamptz,
  deleted_by   uuid references public.users(id)
);
create index if not exists chat_messages_channel_created
  on public.chat_messages(channel_id, created_at desc);

create table if not exists public.chat_reads (
  user_id      uuid not null references public.users(id) on delete cascade,
  channel_id   uuid not null references public.chat_channels(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (user_id, channel_id)
);

create table if not exists public.pinned_notes (
  id              uuid primary key default gen_random_uuid(),
  scope           text not null check (scope in ('all','department')),
  department_id   uuid references public.departments(id) on delete cascade,
  title           text not null check (char_length(title) between 1 and 200),
  content         text not null check (char_length(content) between 1 and 4000),
  category        text not null default 'thong_bao'
                  check (category in ('thong_bao','viec_can_lam','lich')),
  priority        int not null default 0,
  effective_until date,
  created_by      uuid references public.users(id),
  created_by_name text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (scope = 'all' or department_id is not null)
);

-- ---------------------------------------------------------------------
-- 2. TRIGGER SNAPSHOT DANH TÍNH + BẢO VỆ TRƯỜNG HỆ THỐNG
-- ---------------------------------------------------------------------

create or replace function public.chat_fill_sender()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.sender_id := auth.uid();
  select u.cccd, coalesce(e.ho_ten, u.cccd)
    into new.sender_cccd, new.sender_name
  from public.users u
  left join public.employees e on e.id = u.employee_id
  where u.id = auth.uid();
  -- client không được tự đặt các trường hệ thống
  new.created_at := now();
  new.edited_at  := null;
  new.deleted_at := null;
  new.deleted_by := null;
  return new;
end;
$$;

drop trigger if exists trg_chat_fill_sender on public.chat_messages;
create trigger trg_chat_fill_sender
  before insert on public.chat_messages
  for each row execute function public.chat_fill_sender();

create or replace function public.pinned_notes_fill()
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

drop trigger if exists trg_pinned_notes_fill on public.pinned_notes;
create trigger trg_pinned_notes_fill
  before insert or update on public.pinned_notes
  for each row execute function public.pinned_notes_fill();

-- ---------------------------------------------------------------------
-- 3. RLS
-- ---------------------------------------------------------------------

alter table public.chat_channels enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reads    enable row level security;
alter table public.pinned_notes  enable row level security;

-- Kênh: chung → mọi người; phòng ban → thành viên phòng; admin → tất cả
drop policy if exists chat_channels_select on public.chat_channels;
create policy chat_channels_select on public.chat_channels
  for select using (
    is_active and (
      type = 'general'
      or public.is_admin_luong()
      or department_id = public.current_user_dept()
    )
  );
-- Không có policy ghi → client không tạo/sửa/xoá kênh (hệ thống tự quản lý).

-- Tin nhắn: đọc/gửi theo quyền truy cập kênh
drop policy if exists chat_messages_select on public.chat_messages;
create policy chat_messages_select on public.chat_messages
  for select using (
    exists (
      select 1 from public.chat_channels c
      where c.id = channel_id and c.is_active and (
        c.type = 'general'
        or public.is_admin_luong()
        or c.department_id = public.current_user_dept()
      )
    )
  );

drop policy if exists chat_messages_insert on public.chat_messages;
create policy chat_messages_insert on public.chat_messages
  for insert with check (
    exists (
      select 1 from public.chat_channels c
      where c.id = channel_id and c.is_active and (
        c.type = 'general'
        or public.is_admin_luong()
        or c.department_id = public.current_user_dept()
      )
    )
  );
-- Không có policy UPDATE/DELETE → xoá tin bắt buộc đi qua RPC bên dưới.

-- Vị trí đọc: mỗi người tự quản dòng của mình
drop policy if exists chat_reads_all on public.chat_reads;
create policy chat_reads_all on public.chat_reads
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Ghi chú ghim
drop policy if exists pinned_notes_select on public.pinned_notes;
create policy pinned_notes_select on public.pinned_notes
  for select using (
    scope = 'all'
    or public.is_admin_luong()
    or department_id = public.current_user_dept()
  );

drop policy if exists pinned_notes_write on public.pinned_notes;
create policy pinned_notes_write on public.pinned_notes
  for insert with check (
    public.is_admin_luong()
    or (public.current_user_role() = 'truong_phong'
        and scope = 'department'
        and department_id = public.current_user_dept())
  );

drop policy if exists pinned_notes_update on public.pinned_notes;
create policy pinned_notes_update on public.pinned_notes
  for update using (
    public.is_admin_luong()
    or (public.current_user_role() = 'truong_phong'
        and scope = 'department'
        and department_id = public.current_user_dept())
  ) with check (
    public.is_admin_luong()
    or (public.current_user_role() = 'truong_phong'
        and scope = 'department'
        and department_id = public.current_user_dept())
  );

drop policy if exists pinned_notes_delete on public.pinned_notes;
create policy pinned_notes_delete on public.pinned_notes
  for delete using (
    public.is_admin_luong()
    or (public.current_user_role() = 'truong_phong'
        and scope = 'department'
        and department_id = public.current_user_dept())
  );

-- ---------------------------------------------------------------------
-- 4. RPC
-- ---------------------------------------------------------------------

-- Xoá tin nhắn (soft-delete): của mình ≤15 phút, hoặc admin xoá mọi tin
create or replace function public.chat_delete_message(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  m public.chat_messages%rowtype;
begin
  select * into m from public.chat_messages where id = p_id and deleted_at is null;
  if not found then
    raise exception 'Tin nhắn không tồn tại hoặc đã bị gỡ.';
  end if;
  if not (
    public.is_admin_luong()
    or (m.sender_id = auth.uid() and m.created_at > now() - interval '15 minutes')
  ) then
    raise exception 'Chỉ gỡ được tin nhắn của mình trong 15 phút; tin khác cần quản trị.';
  end if;
  update public.chat_messages
     set deleted_at = now(), deleted_by = auth.uid()
   where id = p_id;
end;
$$;

-- Số tin chưa đọc theo kênh (cho badge). SECURITY DEFINER nên tự lọc quyền kênh.
create or replace function public.chat_unread_counts()
returns table(channel_id uuid, unread bigint)
language sql security definer set search_path = public
as $$
  select m.channel_id, count(*)::bigint as unread
  from public.chat_messages m
  join public.chat_channels c on c.id = m.channel_id
  left join public.chat_reads r
    on r.channel_id = m.channel_id and r.user_id = auth.uid()
  where m.deleted_at is null
    and m.sender_id <> auth.uid()
    and m.created_at > coalesce(r.last_read_at, 'epoch'::timestamptz)
    and c.is_active
    and (
      c.type = 'general'
      or public.is_admin_luong()
      or c.department_id = public.current_user_dept()
    )
  group by m.channel_id;
$$;

-- Chặn anon triệt để theo quy trình dự án (default privileges cấp thẳng cho
-- anon + authenticated → revoke tường minh rồi grant lại đúng role).
revoke all on function public.chat_delete_message(uuid) from public, anon, authenticated;
grant execute on function public.chat_delete_message(uuid) to authenticated;
revoke all on function public.chat_unread_counts() from public, anon, authenticated;
grant execute on function public.chat_unread_counts() to authenticated;
revoke all on function public.chat_fill_sender() from public, anon, authenticated;
revoke all on function public.pinned_notes_fill() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. REALTIME cho tin nhắn
-- ---------------------------------------------------------------------

do $$
begin
  alter publication supabase_realtime add table public.chat_messages;
exception when duplicate_object then
  null; -- đã có trong publication
end $$;

-- ---------------------------------------------------------------------
-- 6. SEED KÊNH + tự tạo kênh khi thêm phòng ban mới
-- ---------------------------------------------------------------------

insert into public.chat_channels (code, name, type)
values ('general', 'Toàn đơn vị', 'general')
on conflict (code) do nothing;

insert into public.chat_channels (code, name, type, department_id)
select 'dept-' || d.code, d.name, 'department', d.id
from public.departments d
where d.is_active
on conflict (code) do nothing;

create or replace function public.chat_channel_for_new_department()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.chat_channels (code, name, type, department_id)
  values ('dept-' || new.code, new.name, 'department', new.id)
  on conflict (code) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_chat_channel_new_dept on public.departments;
create trigger trg_chat_channel_new_dept
  after insert on public.departments
  for each row execute function public.chat_channel_for_new_department();

revoke all on function public.chat_channel_for_new_department() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. AUDIT: ghi Nhật ký cho ghi chú ghim (tin nhắn tự giữ vết qua soft-delete)
-- ---------------------------------------------------------------------

drop trigger if exists trg_audit_pinned_notes on public.pinned_notes;
create trigger trg_audit_pinned_notes
  after insert or update or delete on public.pinned_notes
  for each row execute function public.audit_row();
