-- =====================================================================
-- 050 — Danh sách chi thưởng lễ, Tết (v0.47)
-- =====================================================================
--   bonus_batches: 1 đợt chi (VD "Thưởng Tết Dương lịch 2027") — dịp, ngày chi,
--     mức mặc định (mức chi chưa thống nhất ⇒ nhập tay, sửa từng người).
--   bonus_items: 1 dòng / NV / đợt — phòng chụp tại lúc lập, số tiền, ghi chú.
--   Trạng thái: draft (soạn) → approved (chốt, khoá sửa dòng). Mở chốt = admin.
-- Ghi/đọc: admin_luong / admin_he_thong. NV xem dòng của mình khi đợt đã chốt.
-- =====================================================================

create table if not exists public.bonus_batches (
  id            uuid primary key default gen_random_uuid(),
  ten_dot       text not null check (btrim(ten_dot) <> ''),
  dip           text not null default 'khac',
  ngay_chi      date,
  muc_mac_dinh  numeric(15,0) not null default 0 check (muc_mac_dinh >= 0),
  status        text not null default 'draft' check (status in ('draft','approved')),
  ghi_chu       text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  approved_by   uuid,
  approved_at   timestamptz
);

create table if not exists public.bonus_items (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.bonus_batches(id) on delete cascade,
  employee_id   uuid not null references public.employees(id) on delete cascade,
  department_id uuid references public.departments(id),
  muc_chi       numeric(15,0) not null default 0 check (muc_chi >= 0),
  ghi_chu       text,
  created_at    timestamptz not null default now(),
  unique (batch_id, employee_id)
);
create index if not exists bonus_items_batch on public.bonus_items(batch_id);

alter table public.bonus_batches enable row level security;
alter table public.bonus_items enable row level security;
revoke all on table public.bonus_batches, public.bonus_items from anon, authenticated;
grant select, insert, update, delete on table public.bonus_batches, public.bonus_items to authenticated;

-- Đợt đã chốt có tên NV đang đăng nhập (security definer — tránh đệ quy RLS 2 bảng)
create or replace function public.bonus_my_batch_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select b.id from public.bonus_batches b
   where b.status = 'approved'
     and exists (select 1 from public.bonus_items i where i.batch_id = b.id and i.employee_id = public.current_employee_id())
$$;
revoke all on function public.bonus_my_batch_ids() from public, anon;
grant execute on function public.bonus_my_batch_ids() to authenticated;

drop policy if exists bonus_batches_read on public.bonus_batches;
create policy bonus_batches_read on public.bonus_batches for select to authenticated using (
  public.is_admin_luong() or id in (select public.bonus_my_batch_ids())
);
drop policy if exists bonus_batches_write on public.bonus_batches;
create policy bonus_batches_write on public.bonus_batches for all to authenticated
  using (public.is_admin_luong()) with check (public.is_admin_luong());

drop policy if exists bonus_items_read on public.bonus_items;
create policy bonus_items_read on public.bonus_items for select to authenticated using (
  public.is_admin_luong()
  or (employee_id = public.current_employee_id() and batch_id in (select public.bonus_my_batch_ids()))
);
drop policy if exists bonus_items_write on public.bonus_items;
create policy bonus_items_write on public.bonus_items for all to authenticated
  using (public.is_admin_luong()) with check (public.is_admin_luong());

-- Đợt đã chốt: khoá thêm/sửa/xoá dòng; ghi người + giờ chốt
create or replace function public.bonus_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_status text;
begin
  if tg_table_name = 'bonus_batches' then
    if new.status = 'approved' and old.status is distinct from 'approved' then
      new.approved_by := auth.uid(); new.approved_at := now();
    elsif new.status = 'draft' then
      new.approved_by := null; new.approved_at := null;
    end if;
    new.ghi_chu := nullif(btrim(coalesce(new.ghi_chu, '')), '');
    return new;
  end if;
  select status into v_status from public.bonus_batches where id = coalesce(new.batch_id, old.batch_id);
  if v_status = 'approved' then
    raise exception 'Đợt chi thưởng đã chốt — mở chốt trước khi sửa danh sách.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.ghi_chu := nullif(btrim(coalesce(new.ghi_chu, '')), '');
  return new;
end $$;
revoke all on function public.bonus_guard() from public, anon, authenticated;

drop trigger if exists trg_bonus_batches_guard on public.bonus_batches;
create trigger trg_bonus_batches_guard before update on public.bonus_batches
  for each row execute function public.bonus_guard();
drop trigger if exists trg_bonus_items_guard on public.bonus_items;
create trigger trg_bonus_items_guard before insert or update or delete on public.bonus_items
  for each row execute function public.bonus_guard();

drop trigger if exists trg_audit_bonus_batches on public.bonus_batches;
create trigger trg_audit_bonus_batches after insert or update or delete on public.bonus_batches
  for each row execute function public.audit_row();
drop trigger if exists trg_audit_bonus_items on public.bonus_items;
create trigger trg_audit_bonus_items after insert or update or delete on public.bonus_items
  for each row execute function public.audit_row();
