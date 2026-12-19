-- =====================================================================
-- 065 — Chốt bảng chấm công (BCC) tháng giữa đơn vị và phòng TCHC
-- =====================================================================
-- Quy trình: BCC ngày → đơn vị xác nhận + TCHC xác nhận → tổng hợp công →
-- bảng lương. Từ tháng 2026-11, chưa đủ 2 xác nhận thì không ghi được lương.
--   - Đơn vị  : trưởng phòng của đơn vị; admin lương chỉ ghi thay khi có bản
--               giấy đã ký, bắt buộc ghi chú.
--   - TCHC    : admin_luong / admin_he_thong. Hai bên phải là 2 người khác nhau.
--   - Có 1 bên xác nhận là khoá lưới ngày; mở lại thì xoá CẢ HAI xác nhận.
-- =====================================================================

create table if not exists public.attendance_month_close (
  department_id  uuid not null references public.departments(id) on delete cascade,
  month_year     varchar(7) not null check (month_year ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  unit_by        uuid references public.users(id),
  unit_at        timestamptz,
  unit_note      text,
  tchc_by        uuid references public.users(id),
  tchc_at        timestamptz,
  reopened_by    uuid references public.users(id),
  reopened_at    timestamptz,
  reopen_reason  text,
  primary key (department_id, month_year),
  check (unit_by is null or tchc_by is null or unit_by <> tchc_by)
);

alter table public.attendance_month_close enable row level security;
revoke all on table public.attendance_month_close from anon, authenticated;
grant select on table public.attendance_month_close to authenticated;
drop policy if exists att_close_read on public.attendance_month_close;
create policy att_close_read on public.attendance_month_close for select to authenticated
  using (public.is_admin_luong() or public.is_truong_phong_of(department_id));
-- Không có policy ghi: chỉ ghi qua 2 RPC bên dưới.

create or replace function public.attendance_month_closed(p_dept uuid, p_month text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.attendance_month_close
                 where department_id = p_dept and month_year = p_month
                   and unit_at is not null and tchc_at is not null)
$$;

create or replace function public.attendance_close_confirm(
  p_dept uuid, p_month text, p_side text, p_note text default null
) returns public.attendance_month_close
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.attendance_month_close;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_side not in ('unit', 'tchc') then raise exception 'Bên xác nhận không hợp lệ.'; end if;
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Tháng không hợp lệ.'; end if;
  if p_side = 'tchc' and not public.is_admin_luong() then
    raise exception 'Chỉ phòng TCHC (quản trị lương) được xác nhận bên này.' using errcode = '42501';
  end if;
  if p_side = 'unit' and not public.is_truong_phong_of(p_dept) then
    if not public.is_admin_luong() then
      raise exception 'Chỉ trưởng đơn vị được xác nhận bảng chấm công của đơn vị.' using errcode = '42501';
    end if;
    if v_note is null then
      raise exception 'Xác nhận thay đơn vị phải ghi rõ căn cứ (bản giấy đã ký, người ký, ngày ký).';
    end if;
  end if;
  if (now() at time zone 'Asia/Ho_Chi_Minh')::date
     < ((p_month || '-01')::date + interval '1 month' - interval '1 day')::date then
    raise exception 'Chưa hết tháng % — chỉ chốt từ ngày cuối tháng.', p_month;
  end if;
  if not exists (select 1 from public.attendance_daily d
                 where d.department_id = p_dept and d.ky_hieu is not null
                   and to_char(d.ngay, 'YYYY-MM') = p_month) then
    raise exception 'Bảng chấm công tháng % của đơn vị còn trống.', p_month;
  end if;

  insert into public.attendance_month_close (department_id, month_year)
  values (p_dept, p_month) on conflict do nothing;
  select * into v_row from public.attendance_month_close
   where department_id = p_dept and month_year = p_month for update;

  if p_side = 'unit' then
    if v_row.unit_at is not null then raise exception 'Đơn vị đã xác nhận rồi.'; end if;
    if v_row.tchc_by = v_uid then raise exception 'Hai bên phải do hai người khác nhau xác nhận.'; end if;
    update public.attendance_month_close set unit_by = v_uid, unit_at = now(), unit_note = v_note
     where department_id = p_dept and month_year = p_month returning * into v_row;
  else
    if v_row.tchc_at is not null then raise exception 'Phòng TCHC đã xác nhận rồi.'; end if;
    if v_row.unit_by = v_uid then raise exception 'Hai bên phải do hai người khác nhau xác nhận.'; end if;
    update public.attendance_month_close set tchc_by = v_uid, tchc_at = now()
     where department_id = p_dept and month_year = p_month returning * into v_row;
  end if;
  return v_row;
end $$;

create or replace function public.attendance_close_reopen(p_dept uuid, p_month text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin_luong() then
    raise exception 'Chỉ phòng TCHC (quản trị lương) được mở lại bảng chấm công.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'Phải ghi lý do mở lại.'; end if;
  if exists (select 1 from public.salary_records
             where department_id = p_dept and month_year = p_month and status in ('pending', 'approved')) then
    raise exception 'Bảng lương tháng % đã gửi duyệt/đã duyệt — huỷ duyệt lương trước khi mở lại công.', p_month;
  end if;
  update public.attendance_month_close
     set unit_by = null, unit_at = null, unit_note = null, tchc_by = null, tchc_at = null,
         reopened_by = auth.uid(), reopened_at = now(), reopen_reason = btrim(p_reason)
   where department_id = p_dept and month_year = p_month;
  if not found then raise exception 'Bảng chấm công này chưa được xác nhận.'; end if;
end $$;

-- Khoá lưới ngày khi đã có ít nhất 1 bên xác nhận. Ghi gián tiếp từ điểm danh
-- (trigger lồng) thì bỏ qua êm, để NV vẫn điểm danh được vào ngày cuối tháng.
create or replace function public.attendance_daily_close_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.attendance_daily;
begin
  if tg_op <> 'DELETE' then r := new; else r := old; end if;
  if exists (select 1 from public.attendance_month_close c
             where (c.unit_at is not null or c.tchc_at is not null)
               and ((c.department_id = r.department_id and c.month_year = to_char(r.ngay, 'YYYY-MM'))
                 or (tg_op = 'UPDATE' and c.department_id = old.department_id and c.month_year = to_char(old.ngay, 'YYYY-MM')))) then
    if pg_trigger_depth() > 1 then
      -- Xoá/đổi khoá ngoại dây chuyền phải đi tiếp, nếu không sẽ để lại dòng mồ côi
      if tg_op = 'DELETE' then return old; end if;
      if tg_op = 'UPDATE' and (new.ky_hieu, new.ngoai_gio, new.so_km) is not distinct from (old.ky_hieu, old.ngoai_gio, old.so_km) then
        return new;
      end if;
      return null;
    end if;
    raise exception 'Bảng chấm công tháng % đã được xác nhận — phòng TCHC phải mở lại trước khi sửa.', to_char(r.ngay, 'MM/YYYY');
  end if;
  return r;
end $$;
drop trigger if exists trg_attendance_daily_close_guard on public.attendance_daily;
create trigger trg_attendance_daily_close_guard before insert or update or delete on public.attendance_daily
  for each row execute function public.attendance_daily_close_guard();

-- Chưa chốt BCC thì không ghi lương. Huỷ bản lương cũ vẫn được.
create or replace function public.salary_require_closed_attendance()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.month_year >= '2026-11' and new.status <> 'cancelled'
     and not public.attendance_month_closed(new.department_id, new.month_year) then
    raise exception 'Bảng chấm công tháng % của đơn vị chưa được đơn vị và phòng TCHC cùng chốt — chưa tính lương được.', new.month_year;
  end if;
  return new;
end $$;
drop trigger if exists trg_salary_require_closed_attendance on public.salary_records;
create trigger trg_salary_require_closed_attendance before insert or update on public.salary_records
  for each row execute function public.salary_require_closed_attendance();

revoke all on function public.attendance_month_closed(uuid, text),
  public.attendance_close_confirm(uuid, text, text, text),
  public.attendance_close_reopen(uuid, text, text),
  public.attendance_daily_close_guard(), public.salary_require_closed_attendance() from public, anon;
grant execute on function public.attendance_close_confirm(uuid, text, text, text),
  public.attendance_close_reopen(uuid, text, text) to authenticated;
