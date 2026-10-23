-- =====================================================================
-- 038 — Sổ giao ca bảo vệ (v0.40)
-- =====================================================================
-- Mỗi dòng = 1 tờ giao ca (ngày + ca + mục tiêu):
--   Phần I   thông tin ca (ca trưởng giao / nhận)
--   Phần II  bảng kiểm trang thiết bị (jsonb: hạng mục, SL, Đủ/Hỏng/Thiếu, ghi chú)
--   Phần III tình hình trong ca (ANTT/sự cố, khách & xe ra vào, vật tư, tồn đọng)
--   Phần IV  ý kiến chỉ đạo + chữ ký 3 bên (giao, nhận, chỉ huy duyệt)
-- Quyền: tổ bảo vệ (phòng TCHC_BV), trưởng phòng TCHC (BV/VP), admin lương/hệ thống.
-- Chữ ký chỉ đặt qua RPC guard_shift_sign (ghi giờ máy chủ + tài khoản ký);
-- chỉ huy duyệt = TP TCHC hoặc admin. Đã ký giao + nhận → khoá nội dung ca
-- (chỉ huy vẫn ghi ý kiến chỉ đạo); đã duyệt → khoá hẳn.
-- =====================================================================

create table if not exists public.guard_shift_logs (
  id            uuid primary key default gen_random_uuid(),
  ngay          date not null,
  ca            smallint not null check (ca in (1, 2, 3)),
  muc_tieu      text not null default '',
  giao_ten      text,
  nhan_ten      text,
  equipment     jsonb not null default '[]'::jsonb check (jsonb_typeof(equipment) = 'array'),
  an_ninh       text,
  khach_ra_vao  text,
  vat_tu        text,
  ton_dong      text,
  chi_dao       text,
  sign_giao_ten text, sign_giao_at timestamptz, sign_giao_by uuid references auth.users(id) on delete set null,
  sign_nhan_ten text, sign_nhan_at timestamptz, sign_nhan_by uuid references auth.users(id) on delete set null,
  sign_duyet_ten text, sign_duyet_at timestamptz, sign_duyet_by uuid references auth.users(id) on delete set null,
  created_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_by    uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  unique (ngay, ca, muc_tieu)
);
create index if not exists guard_shift_logs_ngay on public.guard_shift_logs(ngay desc, ca desc);

-- Tổ bảo vệ = phòng mã TCHC_BV (theo tài khoản hoặc hồ sơ NV)
create or replace function public.is_guard_book_user()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_luong() or exists (
    select 1 from public.departments d
     where d.code in ('TCHC_BV', 'TCHC_VP')
       and (d.code = 'TCHC_BV' or public.current_user_role() = 'truong_phong')
       and d.id in (public.current_user_dept(),
                    (select e.department_id from public.employees e where e.id = public.current_employee_id()))
  )
$$;

-- Chỉ huy duyệt = trưởng phòng TCHC (Bảo vệ hoặc Văn phòng) hoặc admin
create or replace function public.is_guard_book_commander()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_luong() or (
    public.current_user_role() = 'truong_phong'
    and exists (select 1 from public.departments d
                 where d.code in ('TCHC_BV', 'TCHC_VP') and d.id = public.current_user_dept())
  )
$$;

revoke all on function public.is_guard_book_user() from public, anon;
revoke all on function public.is_guard_book_commander() from public, anon;
grant execute on function public.is_guard_book_user() to authenticated;
grant execute on function public.is_guard_book_commander() to authenticated;

alter table public.guard_shift_logs enable row level security;
revoke all on table public.guard_shift_logs from anon, authenticated;
grant select, insert, update on table public.guard_shift_logs to authenticated;
grant delete on table public.guard_shift_logs to authenticated;

drop policy if exists guard_book_read on public.guard_shift_logs;
create policy guard_book_read on public.guard_shift_logs for select to authenticated
  using (public.is_guard_book_user());
drop policy if exists guard_book_insert on public.guard_shift_logs;
create policy guard_book_insert on public.guard_shift_logs for insert to authenticated
  with check (public.is_guard_book_user());
drop policy if exists guard_book_update on public.guard_shift_logs;
create policy guard_book_update on public.guard_shift_logs for update to authenticated
  using (public.is_guard_book_user()) with check (public.is_guard_book_user());
-- Xoá: chỉ admin, chỉ tờ chưa ai ký
drop policy if exists guard_book_delete on public.guard_shift_logs;
create policy guard_book_delete on public.guard_shift_logs for delete to authenticated
  using (public.is_admin_luong() and sign_giao_at is null and sign_nhan_at is null and sign_duyet_at is null);

-- Bảo vệ chữ ký + khoá nội dung sau khi ký
create or replace function public.guard_shift_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_via_rpc boolean := coalesce(current_setting('app.guard_sign', true), '') = '1';
  v_cmd boolean := public.is_guard_book_commander();
begin
  if tg_op = 'INSERT' then
    if not v_via_rpc and (new.sign_giao_at is not null or new.sign_nhan_at is not null or new.sign_duyet_at is not null
        or new.sign_giao_ten is not null or new.sign_nhan_ten is not null or new.sign_duyet_ten is not null) then
      raise exception 'Chữ ký chỉ đặt qua nút Ký xác nhận.';
    end if;
    new.created_by := auth.uid(); new.created_at := now();
    new.updated_by := auth.uid(); new.updated_at := now();
    return new;
  end if;

  if not v_via_rpc and (
       (new.sign_giao_ten, new.sign_giao_at, new.sign_giao_by) is distinct from (old.sign_giao_ten, old.sign_giao_at, old.sign_giao_by)
    or (new.sign_nhan_ten, new.sign_nhan_at, new.sign_nhan_by) is distinct from (old.sign_nhan_ten, old.sign_nhan_at, old.sign_nhan_by)
    or (new.sign_duyet_ten, new.sign_duyet_at, new.sign_duyet_by) is distinct from (old.sign_duyet_ten, old.sign_duyet_at, old.sign_duyet_by)) then
    raise exception 'Chữ ký chỉ đặt qua nút Ký xác nhận.';
  end if;

  if not v_via_rpc then
    if old.sign_duyet_at is not null then
      raise exception 'Tờ giao ca đã được chỉ huy duyệt — không sửa được.';
    end if;
    if (new.ngay, new.ca, new.muc_tieu, new.giao_ten, new.nhan_ten, new.equipment,
        new.an_ninh, new.khach_ra_vao, new.vat_tu, new.ton_dong)
       is distinct from
       (old.ngay, old.ca, old.muc_tieu, old.giao_ten, old.nhan_ten, old.equipment,
        old.an_ninh, old.khach_ra_vao, old.vat_tu, old.ton_dong)
       and old.sign_giao_at is not null and old.sign_nhan_at is not null then
      raise exception 'Hai bên đã ký giao nhận — nội dung ca đã khoá.';
    end if;
    if new.chi_dao is distinct from old.chi_dao and not v_cmd then
      raise exception 'Chỉ chỉ huy được ghi ý kiến chỉ đạo.';
    end if;
  end if;
  new.created_by := old.created_by; new.created_at := old.created_at;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
revoke all on function public.guard_shift_guard() from public, anon, authenticated;

drop trigger if exists trg_guard_shift_guard on public.guard_shift_logs;
create trigger trg_guard_shift_guard before insert or update on public.guard_shift_logs
  for each row execute function public.guard_shift_guard();

-- Ký xác nhận: p_party = 'giao' | 'nhan' | 'duyet'
create or replace function public.guard_shift_sign(p_id uuid, p_party text, p_name text)
returns public.guard_shift_logs
language plpgsql security definer set search_path = public as $$
declare
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_row public.guard_shift_logs;
begin
  if not public.is_guard_book_user() then raise exception 'Bạn không thuộc tổ bảo vệ.'; end if;
  if p_party not in ('giao', 'nhan', 'duyet') then raise exception 'Bên ký không hợp lệ.'; end if;
  if v_name is null then raise exception 'Nhập họ tên người ký.'; end if;
  select * into v_row from public.guard_shift_logs where id = p_id for update;
  if v_row.id is null then raise exception 'Không tìm thấy tờ giao ca — hãy Lưu trước khi ký.'; end if;
  if v_row.sign_duyet_at is not null then raise exception 'Tờ giao ca đã được duyệt.'; end if;

  perform set_config('app.guard_sign', '1', true);
  if p_party = 'giao' then
    if v_row.sign_giao_at is not null then raise exception 'Người giao đã ký.'; end if;
    update public.guard_shift_logs set sign_giao_ten = v_name, sign_giao_at = now(), sign_giao_by = auth.uid()
     where id = p_id returning * into v_row;
  elsif p_party = 'nhan' then
    if v_row.sign_nhan_at is not null then raise exception 'Người nhận đã ký.'; end if;
    if v_row.sign_giao_at is null then raise exception 'Người giao phải ký trước.'; end if;
    if v_row.sign_giao_by = auth.uid() and not public.is_guard_book_commander() then
      raise exception 'Người nhận phải ký bằng tài khoản khác người giao.';
    end if;
    update public.guard_shift_logs set sign_nhan_ten = v_name, sign_nhan_at = now(), sign_nhan_by = auth.uid()
     where id = p_id returning * into v_row;
  else
    if not public.is_guard_book_commander() then raise exception 'Chỉ chỉ huy (trưởng phòng TCHC) được duyệt.'; end if;
    if v_row.sign_giao_at is null or v_row.sign_nhan_at is null then
      raise exception 'Cần đủ chữ ký người giao và người nhận trước khi duyệt.';
    end if;
    update public.guard_shift_logs set sign_duyet_ten = v_name, sign_duyet_at = now(), sign_duyet_by = auth.uid()
     where id = p_id returning * into v_row;
  end if;
  perform set_config('app.guard_sign', '', true);
  return v_row;
end $$;
revoke all on function public.guard_shift_sign(uuid, text, text) from public, anon;
grant execute on function public.guard_shift_sign(uuid, text, text) to authenticated;
