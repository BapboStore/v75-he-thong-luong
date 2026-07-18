-- =====================================================================
-- 023 — Quản lý nghỉ phép (v0.25)
-- =====================================================================
-- Thiết kế chốt 2026-07-18:
--   - NV tự gửi đơn (loại: phép năm / ốm / việc riêng / khác) → trưởng phòng
--     đúng phòng hoặc admin duyệt/từ chối (qua RPC, không update trực tiếp).
--   - CÓ định mức phép năm: employees.phep_nam_dinh_muc (mặc định 12 ngày),
--     duyệt đơn 'phep_nam' vượt định mức năm → chặn kèm số ngày còn lại.
--   - NV huỷ được đơn của mình khi còn pending.
--   - Snapshot tên NV/phòng vào đơn (employees RLS chặn đọc chéo).
--   - Audit qua audit_row(); REVOKE anon toàn bộ.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Định mức phép năm trong hồ sơ NV
-- ---------------------------------------------------------------------

alter table public.employees
  add column if not exists phep_nam_dinh_muc numeric(4,1) not null default 12;

-- ---------------------------------------------------------------------
-- 2. Bảng đơn nghỉ phép
-- ---------------------------------------------------------------------

create table if not exists public.leave_requests (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees(id) on delete cascade,
  department_id   uuid references public.departments(id) on delete set null,
  employee_name   text,
  type            text not null check (type in ('phep_nam','om','viec_rieng','khac')),
  from_date       date not null,
  to_date         date not null,
  so_ngay         numeric(4,1) not null check (so_ngay > 0),
  reason          text,
  status          text not null default 'pending'
                  check (status in ('pending','approved','rejected','cancelled')),
  decided_by      uuid references public.users(id),
  decided_by_name text,
  decided_at      timestamptz,
  decide_note     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists leave_requests_emp on public.leave_requests(employee_id, from_date desc);
create index if not exists leave_requests_status on public.leave_requests(status, department_id);

revoke all on table public.leave_requests from anon;

-- ---------------------------------------------------------------------
-- 3. Trigger snapshot + bảo vệ trường hệ thống
-- ---------------------------------------------------------------------

create or replace function public.leave_requests_fill()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- NV chỉ tạo đơn cho CHÍNH MÌNH; snapshot tên + phòng tại thời điểm gửi
    new.employee_id := public.current_employee_id();
    if new.employee_id is null then
      raise exception 'Tài khoản chưa liên kết hồ sơ nhân viên.';
    end if;
    select e.ho_ten, e.department_id
      into new.employee_name, new.department_id
    from public.employees e where e.id = new.employee_id;
    -- client không tự đặt trạng thái / kết quả duyệt
    new.status := 'pending';
    new.decided_by := null;
    new.decided_by_name := null;
    new.decided_at := null;
    new.decide_note := null;
    new.created_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_leave_requests_fill on public.leave_requests;
create trigger trg_leave_requests_fill
  before insert or update on public.leave_requests
  for each row execute function public.leave_requests_fill();

revoke all on function public.leave_requests_fill() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------

alter table public.leave_requests enable row level security;

drop policy if exists leave_select on public.leave_requests;
create policy leave_select on public.leave_requests
  for select using (
    employee_id = public.current_employee_id()
    or public.is_truong_phong_of(department_id)
    or public.is_admin_luong()
  );

drop policy if exists leave_insert on public.leave_requests;
create policy leave_insert on public.leave_requests
  for insert with check (employee_id = public.current_employee_id());

-- NV tự HUỶ đơn của mình khi còn pending (duyệt/từ chối phải qua RPC)
drop policy if exists leave_cancel on public.leave_requests;
create policy leave_cancel on public.leave_requests
  for update using (
    employee_id = public.current_employee_id() and status = 'pending'
  ) with check (
    employee_id = public.current_employee_id() and status = 'cancelled'
  );

-- ---------------------------------------------------------------------
-- 5. RPC: số dư phép năm + quyết định duyệt
-- ---------------------------------------------------------------------

-- Số dư phép năm (năm dương lịch hiện tại). p_employee null = bản thân.
create or replace function public.leave_balance(p_employee uuid default null)
returns table(dinh_muc numeric, da_dung numeric, con_lai numeric)
language plpgsql security definer set search_path = public
as $$
declare
  v_target uuid;
  v_dept uuid;
  v_dinh_muc numeric;
  v_da_dung numeric;
begin
  v_target := coalesce(p_employee, public.current_employee_id());
  if v_target is null then
    raise exception 'Không xác định được nhân viên.';
  end if;

  select e.phep_nam_dinh_muc, e.department_id
    into v_dinh_muc, v_dept
  from public.employees e where e.id = v_target;
  if not found then
    raise exception 'Không tìm thấy hồ sơ nhân viên.';
  end if;

  -- Quyền: bản thân / trưởng phòng đúng phòng / admin
  if not (
    v_target = public.current_employee_id()
    or public.is_truong_phong_of(v_dept)
    or public.is_admin_luong()
  ) then
    raise exception 'Không có quyền xem số dư phép của nhân viên này.';
  end if;

  select coalesce(sum(r.so_ngay), 0) into v_da_dung
  from public.leave_requests r
  where r.employee_id = v_target
    and r.type = 'phep_nam'
    and r.status = 'approved'
    and extract(year from r.from_date) = extract(year from current_date);

  return query select v_dinh_muc, v_da_dung, v_dinh_muc - v_da_dung;
end;
$$;

-- Duyệt / từ chối đơn — chỉ trưởng phòng đúng phòng hoặc admin.
create or replace function public.leave_decide(
  p_id uuid,
  p_approve boolean,
  p_note text default null
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  r public.leave_requests%rowtype;
  v_dinh_muc numeric;
  v_da_dung numeric;
  v_decider_name text;
begin
  select * into r from public.leave_requests where id = p_id;
  if not found then
    raise exception 'Đơn nghỉ phép không tồn tại.';
  end if;
  if r.status <> 'pending' then
    raise exception 'Đơn đã được xử lý (trạng thái: %).', r.status;
  end if;
  if not (public.is_admin_luong() or public.is_truong_phong_of(r.department_id)) then
    raise exception 'Chỉ trưởng phòng của phòng này hoặc quản trị mới được duyệt.';
  end if;

  -- Chặn duyệt phép năm vượt định mức
  if p_approve and r.type = 'phep_nam' then
    select e.phep_nam_dinh_muc into v_dinh_muc
    from public.employees e where e.id = r.employee_id;

    select coalesce(sum(x.so_ngay), 0) into v_da_dung
    from public.leave_requests x
    where x.employee_id = r.employee_id
      and x.type = 'phep_nam'
      and x.status = 'approved'
      and extract(year from x.from_date) = extract(year from r.from_date);

    if v_da_dung + r.so_ngay > v_dinh_muc then
      raise exception 'Vượt định mức phép năm: đã dùng % / % ngày, còn lại % — đơn xin % ngày.',
        v_da_dung, v_dinh_muc, v_dinh_muc - v_da_dung, r.so_ngay;
    end if;
  end if;

  select coalesce(e.ho_ten, u.cccd) into v_decider_name
  from public.users u
  left join public.employees e on e.id = u.employee_id
  where u.id = auth.uid();

  update public.leave_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(),
         decided_by_name = v_decider_name,
         decided_at = now(),
         decide_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_id;
end;
$$;

revoke all on function public.leave_balance(uuid) from public, anon, authenticated;
grant execute on function public.leave_balance(uuid) to authenticated;
revoke all on function public.leave_decide(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.leave_decide(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------
-- 6. Audit
-- ---------------------------------------------------------------------

drop trigger if exists trg_audit_leave_requests on public.leave_requests;
create trigger trg_audit_leave_requests
  after insert or update or delete on public.leave_requests
  for each row execute function public.audit_row();
