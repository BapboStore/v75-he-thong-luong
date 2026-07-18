-- =====================================================================
-- 024 — Module 6 GĐ3: Nhắn riêng 1-1 (DM) + @nhắc tên (v0.26)
-- =====================================================================
--   - Kênh type mới 'dm': đúng 2 thành viên (dm_user_a < dm_user_b).
--     Admin KHÔNG đọc được DM của người khác (khác kênh phòng ban).
--   - chat_can_access_channel() thành nguồn sự thật duy nhất về quyền kênh;
--     policy messages/channels + chat_unread_counts đều gọi qua helper
--     (reactions + storage policy từ 020 đã gọi helper → tự ăn theo).
--   - chat_messages.mentions uuid[] — danh sách người được @nhắc.
--   - RPC chat_open_dm (tạo/mở kênh DM) + chat_directory (danh bạ nội bộ
--     cho picker DM/@mention — cần vì employees RLS chặn đọc chéo).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Mở rộng chat_channels cho DM
-- ---------------------------------------------------------------------

alter table public.chat_channels
  add column if not exists dm_user_a uuid references public.users(id) on delete cascade,
  add column if not exists dm_user_b uuid references public.users(id) on delete cascade;

-- Constraint cũ (019, tên tự sinh) không chấp nhận type 'dm' → thay mới
alter table public.chat_channels drop constraint if exists chat_channels_type_check;
alter table public.chat_channels drop constraint if exists chat_channels_check;

alter table public.chat_channels add constraint chat_channels_type_check
  check (type in ('general', 'department', 'dm'));
alter table public.chat_channels add constraint chat_channels_shape_check
  check (
    (type = 'general' and department_id is null)
    or (type = 'department' and department_id is not null)
    or (type = 'dm' and dm_user_a is not null and dm_user_b is not null and dm_user_a < dm_user_b)
  );

create unique index if not exists chat_channels_dm_pair
  on public.chat_channels(dm_user_a, dm_user_b) where type = 'dm';

-- ---------------------------------------------------------------------
-- 2. Helper quyền kênh — NGUỒN SỰ THẬT DUY NHẤT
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
        (c.type = 'general' and auth.uid() is not null)
        or (c.type = 'department' and (
              public.is_admin_luong()
              or c.department_id = public.current_user_dept()
        ))
        -- DM: CHỈ 2 thành viên — admin không đọc DM người khác
        or (c.type = 'dm' and auth.uid() in (c.dm_user_a, c.dm_user_b))
      )
  );
$$;

-- Policies 019 lặp predicate inline → thay bằng gọi helper
drop policy if exists chat_channels_select on public.chat_channels;
create policy chat_channels_select on public.chat_channels
  for select using (public.chat_can_access_channel(id));

drop policy if exists chat_messages_select on public.chat_messages;
create policy chat_messages_select on public.chat_messages
  for select using (public.chat_can_access_channel(channel_id));

drop policy if exists chat_messages_insert on public.chat_messages;
create policy chat_messages_insert on public.chat_messages
  for insert with check (public.chat_can_access_channel(channel_id));

-- Badge chưa đọc: dùng helper (bao gồm cả DM)
create or replace function public.chat_unread_counts()
returns table(channel_id uuid, unread bigint)
language sql security definer set search_path = public
as $$
  select m.channel_id, count(*)::bigint as unread
  from public.chat_messages m
  left join public.chat_reads r
    on r.channel_id = m.channel_id and r.user_id = auth.uid()
  where m.deleted_at is null
    and m.sender_id <> auth.uid()
    and m.created_at > coalesce(r.last_read_at, 'epoch'::timestamptz)
    and public.chat_can_access_channel(m.channel_id)
  group by m.channel_id;
$$;

-- ---------------------------------------------------------------------
-- 3. @Nhắc tên
-- ---------------------------------------------------------------------

alter table public.chat_messages
  add column if not exists mentions uuid[];
create index if not exists chat_messages_mentions
  on public.chat_messages using gin (mentions);

-- ---------------------------------------------------------------------
-- 4. RPC: mở kênh DM + danh bạ nội bộ
-- ---------------------------------------------------------------------

create or replace function public.chat_open_dm(p_other uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_a uuid; v_b uuid; v_id uuid;
begin
  if v_me is null then
    raise exception 'Chưa đăng nhập.';
  end if;
  if p_other = v_me then
    raise exception 'Không thể nhắn riêng với chính mình.';
  end if;
  if not exists (select 1 from public.users where id = p_other and is_active) then
    raise exception 'Người nhận không tồn tại hoặc đã bị vô hiệu hoá.';
  end if;

  v_a := least(v_me, p_other);
  v_b := greatest(v_me, p_other);

  select id into v_id from public.chat_channels
  where type = 'dm' and dm_user_a = v_a and dm_user_b = v_b;

  if v_id is null then
    insert into public.chat_channels (code, name, type, dm_user_a, dm_user_b)
    values ('dm-' || v_a || '-' || v_b, 'Nhắn riêng', 'dm', v_a, v_b)
    on conflict (code) do nothing;
    select id into v_id from public.chat_channels
    where type = 'dm' and dm_user_a = v_a and dm_user_b = v_b;
  end if;

  return v_id;
end;
$$;

-- Danh bạ nội bộ (không gồm chính mình) — tên hiển thị + phòng ban
create or replace function public.chat_directory()
returns table(user_id uuid, display_name text, dept_name text)
language sql security definer stable set search_path = public
as $$
  select u.id, coalesce(e.ho_ten, u.cccd), d.name
  from public.users u
  left join public.employees e on e.id = u.employee_id
  left join public.departments d on d.id = u.department_id
  where u.is_active and u.id <> auth.uid()
  order by coalesce(e.ho_ten, u.cccd);
$$;

revoke all on function public.chat_open_dm(uuid) from public, anon, authenticated;
grant execute on function public.chat_open_dm(uuid) to authenticated;
revoke all on function public.chat_directory() from public, anon, authenticated;
grant execute on function public.chat_directory() to authenticated;
