-- =====================================================================
-- 020 — Module 6 GĐ2: reaction + reply + sửa tin + đính kèm + xác nhận ghim
-- (v0.21) — xây trên nền 019.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Helper: quyền truy cập kênh (dùng chung cho reactions + storage)
-- ---------------------------------------------------------------------

create or replace function public.chat_can_access_channel(p_channel uuid)
returns boolean
language sql security definer stable set search_path = public
as $$
  select exists (
    select 1 from public.chat_channels c
    where c.id = p_channel
      and c.is_active
      and (
        c.type = 'general'
        or public.is_admin_luong()
        or c.department_id = public.current_user_dept()
      )
  );
$$;

revoke all on function public.chat_can_access_channel(uuid) from public, anon, authenticated;
grant execute on function public.chat_can_access_channel(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 1. ĐÍNH KÈM: cột trên chat_messages (1 file/tin, 5MB, bucket riêng tư)
-- ---------------------------------------------------------------------

alter table public.chat_messages
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_type text,
  add column if not exists attachment_size bigint;

-- Bucket riêng tư 5MB (đường dẫn file: <channel_id>/<uuid>-<tên gốc>)
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-attachments', 'chat-attachments', false, 5242880)
on conflict (id) do update set file_size_limit = 5242880, public = false;

drop policy if exists chat_att_insert on storage.objects;
create policy chat_att_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-attachments'
    and public.chat_can_access_channel((split_part(name, '/', 1))::uuid)
  );

drop policy if exists chat_att_select on storage.objects;
create policy chat_att_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-attachments'
    and public.chat_can_access_channel((split_part(name, '/', 1))::uuid)
  );

-- ---------------------------------------------------------------------
-- 2. SỬA TIN NHẮN (RPC — của mình, ≤15 phút, gắn edited_at)
-- ---------------------------------------------------------------------

create or replace function public.chat_edit_message(p_id uuid, p_content text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  m public.chat_messages%rowtype;
begin
  if p_content is null or char_length(btrim(p_content)) < 1 or char_length(p_content) > 4000 then
    raise exception 'Nội dung tin nhắn phải từ 1 đến 4000 ký tự.';
  end if;
  select * into m from public.chat_messages where id = p_id and deleted_at is null;
  if not found then
    raise exception 'Tin nhắn không tồn tại hoặc đã bị gỡ.';
  end if;
  if m.sender_id <> auth.uid() or m.created_at <= now() - interval '15 minutes' then
    raise exception 'Chỉ sửa được tin nhắn của chính mình trong 15 phút.';
  end if;
  update public.chat_messages
     set content = btrim(p_content), edited_at = now()
   where id = p_id;
end;
$$;

revoke all on function public.chat_edit_message(uuid, text) from public, anon, authenticated;
grant execute on function public.chat_edit_message(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. REACTIONS
-- ---------------------------------------------------------------------

create table if not exists public.chat_reactions (
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  user_name  text,
  emoji      text not null check (emoji in ('👍','❤️','✅','😄')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index if not exists chat_reactions_channel on public.chat_reactions(channel_id);
-- DELETE realtime cần đủ cột trong payload để client cập nhật
alter table public.chat_reactions replica identity full;

create or replace function public.chat_reactions_fill()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.user_id := auth.uid();
  select coalesce(e.ho_ten, u.cccd) into new.user_name
  from public.users u
  left join public.employees e on e.id = u.employee_id
  where u.id = auth.uid();
  select m.channel_id into new.channel_id
  from public.chat_messages m where m.id = new.message_id;
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists trg_chat_reactions_fill on public.chat_reactions;
create trigger trg_chat_reactions_fill
  before insert on public.chat_reactions
  for each row execute function public.chat_reactions_fill();

revoke all on function public.chat_reactions_fill() from public, anon, authenticated;

alter table public.chat_reactions enable row level security;

drop policy if exists chat_reactions_select on public.chat_reactions;
create policy chat_reactions_select on public.chat_reactions
  for select using (public.chat_can_access_channel(channel_id));

drop policy if exists chat_reactions_insert on public.chat_reactions;
create policy chat_reactions_insert on public.chat_reactions
  for insert with check (
    exists (
      select 1 from public.chat_messages m
      where m.id = message_id
        and m.deleted_at is null
        and public.chat_can_access_channel(m.channel_id)
    )
  );

drop policy if exists chat_reactions_delete on public.chat_reactions;
create policy chat_reactions_delete on public.chat_reactions
  for delete using (user_id = auth.uid());

-- Realtime cho reactions
do $$
begin
  alter publication supabase_realtime add table public.chat_reactions;
exception when duplicate_object then
  null;
end $$;

-- ---------------------------------------------------------------------
-- 4. GHIM: yêu cầu xác nhận đã đọc
-- ---------------------------------------------------------------------

alter table public.pinned_notes
  add column if not exists require_ack boolean not null default false;

create table if not exists public.note_acks (
  note_id   uuid not null references public.pinned_notes(id) on delete cascade,
  user_id   uuid not null references public.users(id) on delete cascade,
  user_name text,
  ack_at    timestamptz not null default now(),
  primary key (note_id, user_id)
);

create or replace function public.note_acks_fill()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.user_id := auth.uid();
  select coalesce(e.ho_ten, u.cccd) into new.user_name
  from public.users u
  left join public.employees e on e.id = u.employee_id
  where u.id = auth.uid();
  new.ack_at := now();
  return new;
end;
$$;

drop trigger if exists trg_note_acks_fill on public.note_acks;
create trigger trg_note_acks_fill
  before insert on public.note_acks
  for each row execute function public.note_acks_fill();

revoke all on function public.note_acks_fill() from public, anon, authenticated;

alter table public.note_acks enable row level security;

-- Thấy ghi chú → thấy danh sách xác nhận (người ghim xem ai đã đọc)
drop policy if exists note_acks_select on public.note_acks;
create policy note_acks_select on public.note_acks
  for select using (
    exists (
      select 1 from public.pinned_notes n
      where n.id = note_id and (
        n.scope = 'all'
        or public.is_admin_luong()
        or n.department_id = public.current_user_dept()
      )
    )
  );

-- Chỉ tự xác nhận cho ghi chú mình thấy; xác nhận là vĩnh viễn (không xoá/sửa)
drop policy if exists note_acks_insert on public.note_acks;
create policy note_acks_insert on public.note_acks
  for insert with check (
    exists (
      select 1 from public.pinned_notes n
      where n.id = note_id and n.require_ack and (
        n.scope = 'all'
        or public.is_admin_luong()
        or n.department_id = public.current_user_dept()
      )
    )
  );
