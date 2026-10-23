-- =====================================================================
-- 040 — Lịch trực bảo vệ hằng tháng (v0.41)
-- =====================================================================
-- Mỗi (tháng, mục tiêu) 1 bảng phân công: cells = {employee_id: {"01":"1", "02":"N", …}}
-- Ký hiệu: 1 / 2 / 3 = Ca 1 (06–14) / Ca 2 (14–22) / Ca 3 (22–06),
--          HC = hành chính, N = nghỉ, P = phép.
--   - Chỉ huy (TP TCHC / admin — is_guard_book_commander) lập, sửa, công bố.
--   - Tổ bảo vệ chỉ xem bảng đã CÔNG BỐ.
--   - RPC guard_roster_members(tháng): danh sách NV tổ bảo vệ (phòng TCHC_BV)
--     trong tháng đó theo lịch sử công tác — security definer vì NV/TP phòng
--     khác không đọc được hồ sơ NV phòng BV qua RLS employees.
-- =====================================================================

create table if not exists public.guard_rosters (
  id            uuid primary key default gen_random_uuid(),
  month_year    text not null check (month_year ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  muc_tieu      text not null default '',
  members       uuid[] not null default '{}',
  cells         jsonb not null default '{}'::jsonb check (jsonb_typeof(cells) = 'object'),
  note          text,
  status        text not null default 'draft' check (status in ('draft', 'published')),
  published_at  timestamptz,
  published_by  uuid references auth.users(id) on delete set null,
  updated_by    uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (month_year, muc_tieu)
);

alter table public.guard_rosters enable row level security;
revoke all on table public.guard_rosters from anon, authenticated;
grant select, insert, update, delete on table public.guard_rosters to authenticated;

drop policy if exists guard_roster_read on public.guard_rosters;
create policy guard_roster_read on public.guard_rosters for select to authenticated using (
  public.is_guard_book_commander() or (public.is_guard_book_user() and status = 'published')
);
drop policy if exists guard_roster_write on public.guard_rosters;
create policy guard_roster_write on public.guard_rosters for all to authenticated
  using (public.is_guard_book_commander()) with check (public.is_guard_book_commander());

create or replace function public.guard_roster_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    new.published_at := now();
    new.published_by := auth.uid();
  elsif new.status = 'draft' then
    new.published_at := null;
    new.published_by := null;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_roster_touch on public.guard_rosters;
create trigger trg_guard_roster_touch before insert or update on public.guard_rosters
  for each row execute function public.guard_roster_touch();

-- NV tổ bảo vệ trong tháng p_month ('YYYY-MM'): thuộc phòng TCHC_BV theo lịch sử
-- công tác và còn làm việc trong tháng (đang làm hoặc nghỉ từ tháng đó trở đi).
create or replace function public.guard_roster_members(p_month text)
returns table (id uuid, ho_ten text, chuc_vu text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_start date := to_date(p_month || '-01', 'YYYY-MM-DD');
  v_bv uuid := (select d.id from public.departments d where d.code = 'TCHC_BV');
begin
  if not public.is_guard_book_user() then raise exception 'Bạn không thuộc tổ bảo vệ.'; end if;
  return query
    select e.id, e.ho_ten::text, e.chuc_vu::text
      from public.employees e
     where public.employee_dept_of(e.id, v_start) = v_bv
       and (e.status = 'dang_lam_viec' or (e.ngay_thay_doi_status is not null and e.ngay_thay_doi_status >= v_start))
     order by e.ho_ten;
end $$;
revoke all on function public.guard_roster_members(text) from public, anon;
grant execute on function public.guard_roster_members(text) to authenticated;
