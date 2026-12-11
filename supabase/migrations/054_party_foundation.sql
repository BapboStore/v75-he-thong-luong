-- =====================================================================
-- 054 — Module 9 GĐ1 (nền): Chi bộ, Đảng viên, Vai trò Đảng
-- Thiết kế: docs/dang-bo/GD1_GD2_CHI_BO_HOAT_DONG.md
--   - party_branches   : chi bộ trực thuộc Đảng bộ V75 (seed: Chi bộ Văn phòng)
--   - party_members    : đảng viên (1 tài khoản V75 ↔ 1 hồ sơ đảng viên)
--                        ⇒ "đảng viên" = có dòng party_members đang hoạt động
--   - party_roles      : vai trò cấp trên: chi_uy (theo chi bộ), dang_uy_v75, cap_bo
--   - Hàm quyền party_* (security definer, không cấp anon)
--   - RPC party_my_context, party_user_directory
-- Không sửa enum user_role. Admin kỹ thuật = users.role 'admin_he_thong'.
-- Bảo mật: mọi bảng bật RLS + REVOKE anon; không DELETE cứng (xoá mềm).
-- =====================================================================

do $$ begin
  create type public.party_role as enum ('cap_bo', 'dang_uy_v75', 'chi_uy');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.party_member_status as enum ('chinh_thuc', 'du_bi');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 1. Bảng
-- ---------------------------------------------------------------------
create table if not exists public.party_branches (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9_]{1,20}$'),
  name        text not null check (char_length(btrim(name)) between 1 and 200),
  sort        integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.party_members (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete restrict,
  full_name    text not null check (char_length(btrim(full_name)) between 1 and 200),
  party_code   text check (party_code is null or char_length(btrim(party_code)) between 1 and 30),
  branch_id    uuid not null references public.party_branches(id),
  status       public.party_member_status not null default 'chinh_thuc',
  joined_at    date,
  official_at  date,
  is_active    boolean not null default true,
  note         text check (note is null or char_length(note) <= 1000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create unique index if not exists uq_party_members_user
  on public.party_members (user_id) where deleted_at is null;
create unique index if not exists uq_party_members_code
  on public.party_members (party_code) where deleted_at is null and party_code is not null;
create index if not exists idx_party_members_branch on public.party_members (branch_id) where deleted_at is null;

create table if not exists public.party_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  role        public.party_role not null,
  branch_id   uuid references public.party_branches(id),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.users(id) on delete set null,
  deleted_at  timestamptz,
  -- chi_uy luôn gắn 1 chi bộ; đảng ủy / cấp Bộ là toàn Đảng bộ
  constraint party_roles_branch_ck check ((role = 'chi_uy') = (branch_id is not null))
);
create unique index if not exists uq_party_roles
  on public.party_roles (user_id, role, branch_id) nulls not distinct where deleted_at is null;

revoke all on table public.party_branches from anon;
revoke all on table public.party_members  from anon;
revoke all on table public.party_roles    from anon;

-- ---------------------------------------------------------------------
-- 2. Hàm quyền (security definer → không đệ quy RLS)
-- ---------------------------------------------------------------------
create or replace function public.party_is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.is_admin_he_thong(), false) $$;

create or replace function public.party_has_role(p_role public.party_role, p_branch uuid default null)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.party_roles r
    where r.user_id = auth.uid() and r.deleted_at is null and r.role = p_role
      and (p_branch is null or r.branch_id is null or r.branch_id = p_branch))
$$;

create or replace function public.party_is_dang_uy()
returns boolean language sql stable security definer set search_path = public
as $$ select public.party_has_role('dang_uy_v75') $$;

/** Quản trị dữ liệu nền Đảng (chi bộ, đảng viên, vai trò): admin kỹ thuật hoặc Đảng ủy. */
create or replace function public.party_can_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select public.party_is_admin() or public.party_is_dang_uy() $$;

create or replace function public.party_my_member_id()
returns uuid language sql stable security definer set search_path = public
as $$
  select m.id from public.party_members m
  where m.user_id = auth.uid() and m.deleted_at is null and m.is_active
  limit 1
$$;

create or replace function public.party_my_branch_id()
returns uuid language sql stable security definer set search_path = public
as $$
  select m.branch_id from public.party_members m
  where m.user_id = auth.uid() and m.deleted_at is null and m.is_active
  limit 1
$$;

/** Quản lý nội dung của chi bộ: Chi ủy chi bộ đó hoặc Đảng ủy V75 (admin kỹ thuật KHÔNG). */
create or replace function public.party_can_manage(p_branch uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select p_branch is not null and (
    public.party_is_dang_uy()
    or exists (select 1 from public.party_roles r
               where r.user_id = auth.uid() and r.deleted_at is null
                 and r.role = 'chi_uy' and r.branch_id = p_branch))
$$;

create or replace function public.party_can_read_branch(p_branch uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select public.party_can_manage(p_branch) or public.party_my_branch_id() = p_branch $$;

-- ---------------------------------------------------------------------
-- 3. Trigger điền dữ liệu
-- ---------------------------------------------------------------------
create or replace function public.party_touch_updated_at()
returns trigger language plpgsql set search_path = public
as $$ begin new.updated_at := now(); return new; end $$;

drop trigger if exists trg_party_branches_touch on public.party_branches;
create trigger trg_party_branches_touch before update on public.party_branches
  for each row execute function public.party_touch_updated_at();

create or replace function public.party_members_fill()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.full_name is null or btrim(new.full_name) = '' then
    select coalesce(e.ho_ten, u.cccd) into new.full_name
    from public.users u left join public.employees e on e.id = u.employee_id
    where u.id = new.user_id;
  end if;
  new.full_name := btrim(new.full_name);
  new.party_code := nullif(btrim(coalesce(new.party_code, '')), '');
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_party_members_fill on public.party_members;
create trigger trg_party_members_fill before insert or update on public.party_members
  for each row execute function public.party_members_fill();

create or replace function public.party_roles_fill()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_party_roles_fill on public.party_roles;
create trigger trg_party_roles_fill before insert on public.party_roles
  for each row execute function public.party_roles_fill();

-- ---------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------
alter table public.party_branches enable row level security;
alter table public.party_members  enable row level security;
alter table public.party_roles    enable row level security;

grant select, insert, update on table public.party_branches to authenticated;
grant select, insert, update on table public.party_members  to authenticated;
grant select, insert, update on table public.party_roles    to authenticated;

drop policy if exists party_branches_read on public.party_branches;
create policy party_branches_read on public.party_branches for select to authenticated
  using (public.party_can_admin() or public.party_has_role('cap_bo') or public.party_can_read_branch(id));
drop policy if exists party_branches_ins on public.party_branches;
create policy party_branches_ins on public.party_branches for insert to authenticated
  with check (public.party_can_admin());
drop policy if exists party_branches_upd on public.party_branches;
create policy party_branches_upd on public.party_branches for update to authenticated
  using (public.party_can_admin()) with check (public.party_can_admin());

drop policy if exists party_members_read on public.party_members;
create policy party_members_read on public.party_members for select to authenticated
  using (user_id = auth.uid() or public.party_can_admin() or public.party_can_manage(branch_id));
drop policy if exists party_members_ins on public.party_members;
create policy party_members_ins on public.party_members for insert to authenticated
  with check (public.party_can_admin());
drop policy if exists party_members_upd on public.party_members;
create policy party_members_upd on public.party_members for update to authenticated
  using (public.party_can_admin()) with check (public.party_can_admin());

-- Vai trò: admin cấp mọi vai trò; Đảng ủy chỉ cấp/thu hồi Chi ủy.
drop policy if exists party_roles_read on public.party_roles;
create policy party_roles_read on public.party_roles for select to authenticated
  using (user_id = auth.uid() or public.party_can_admin());
drop policy if exists party_roles_ins on public.party_roles;
create policy party_roles_ins on public.party_roles for insert to authenticated
  with check (public.party_is_admin() or (public.party_is_dang_uy() and role = 'chi_uy'));
drop policy if exists party_roles_upd on public.party_roles;
create policy party_roles_upd on public.party_roles for update to authenticated
  using (public.party_is_admin() or (public.party_is_dang_uy() and role = 'chi_uy'))
  with check (public.party_is_admin() or (public.party_is_dang_uy() and role = 'chi_uy'));

-- ---------------------------------------------------------------------
-- 5. RPC
-- ---------------------------------------------------------------------
/** Ngữ cảnh Đảng của người đang đăng nhập — dùng lọc menu / nút chuyển hệ thống. */
create or replace function public.party_my_context()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'is_admin', public.party_is_admin(),
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('role', r.role, 'branch_id', r.branch_id) order by r.role)
      from public.party_roles r where r.user_id = auth.uid() and r.deleted_at is null), '[]'::jsonb),
    'member', (
      select jsonb_build_object('id', m.id, 'branch_id', m.branch_id, 'full_name', m.full_name,
                                'party_code', m.party_code, 'status', m.status)
      from public.party_members m
      where m.user_id = auth.uid() and m.deleted_at is null and m.is_active limit 1)
  )
  where auth.uid() is not null
$$;

/**
 * Tìm tài khoản V75 để thêm làm đảng viên / cấp vai trò (admin + Đảng ủy).
 * CCCD chỉ trả 4 số cuối (đủ để phân biệt người trùng tên).
 */
create or replace function public.party_user_directory(p_q text default '')
returns table (user_id uuid, ho_ten text, cccd_tail text, department_name text, member_id uuid)
language plpgsql stable security definer set search_path = public
as $$
declare v_q text := btrim(coalesce(p_q, ''));
begin
  if not public.party_can_admin() then
    raise exception 'Không có quyền tra cứu danh bạ tài khoản' using errcode = '42501';
  end if;
  return query
    select u.id, coalesce(e.ho_ten, '(chưa gắn nhân viên)')::text,
           ('••••' || right(u.cccd, 4))::text, d.name::text,
           (select m.id from public.party_members m where m.user_id = u.id and m.deleted_at is null limit 1)
    from public.users u
    left join public.employees e on e.id = u.employee_id
    left join public.departments d on d.id = u.department_id
    where u.is_active
      and (v_q = '' or e.ho_ten ilike '%' || v_q || '%' or right(u.cccd, 4) = v_q)
    order by e.ho_ten nulls last
    limit 50;
end $$;

-- ---------------------------------------------------------------------
-- 6. Audit + quyền gọi hàm
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['party_branches','party_members','party_roles'] loop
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
    'public.party_is_admin()', 'public.party_has_role(public.party_role, uuid)', 'public.party_is_dang_uy()',
    'public.party_can_admin()', 'public.party_my_member_id()', 'public.party_my_branch_id()',
    'public.party_can_manage(uuid)', 'public.party_can_read_branch(uuid)',
    'public.party_my_context()', 'public.party_user_directory(text)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.party_touch_updated_at()', 'public.party_members_fill()', 'public.party_roles_fill()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 7. Dữ liệu mẫu: chi bộ thí điểm (các chi bộ khác thêm trên giao diện)
-- ---------------------------------------------------------------------
insert into public.party_branches (code, name, sort)
values ('VP', 'Chi bộ Văn phòng', 1)
on conflict (code) do nothing;
