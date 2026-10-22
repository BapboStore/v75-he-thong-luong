-- =====================================================================
-- 035 — Điểm danh ngoài (v0.38)
-- =====================================================================
-- Cho các trường hợp không ở trụ sở: đi công tác, đi đoàn dài ngày, đi họp
-- sớm, lao động cho thuê làm ở chỗ khách, khác.
--   - NV bấm "Điểm danh ngoài": chọn lý do + ghi chú, ghi GPS (bắt buộc có
--     toạ độ để làm bằng chứng) + mã thiết bị. Lượt lưu is_valid=false,
--     review_status='pending' — CHƯA tính công.
--   - Trưởng phòng của NV hoặc admin lương duyệt (attendance_remote_decide):
--     duyệt ⇒ is_valid=true ⇒ trigger 031 ghi "X" nếu ô công còn trống.
--     Không tự duyệt lượt của chính mình (trừ admin lương). Chỉ quyết định
--     lượt đang chờ.
--   - Cờ thiết bị (shared_device / new_device) tách thành hàm dùng chung
--     attendance_device_flags cho cả 2 RPC.
-- =====================================================================

alter table public.attendance_checkins
  add column if not exists remote        boolean not null default false,
  add column if not exists remote_reason text check (remote_reason in ('cong_tac','di_doan','di_hop','cho_thue','khac')),
  add column if not exists remote_note   text,
  add column if not exists review_status text check (review_status in ('pending','approved','rejected')),
  add column if not exists reviewed_by   uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at   timestamptz;

create index if not exists att_checkins_remote_pending on public.attendance_checkins(ngay)
  where review_status = 'pending';

-- Cờ thiết bị + gắn ngược cờ shared_device cho lượt của NV khác cùng máy hôm đó
create or replace function public.attendance_device_flags(p_emp uuid, p_device text, p_day date,
  out flags text[], out shared text[])
language plpgsql security definer set search_path = public as $$
declare
  v_me text;
begin
  flags := '{}';
  select coalesce(array_agg(distinct e.ho_ten), '{}') into shared
    from public.attendance_checkins c
    join public.employees e on e.id = c.employee_id
   where c.device_id = p_device and c.ngay = p_day and c.employee_id <> p_emp;
  if cardinality(shared) > 0 then
    flags := flags || 'shared_device';
    select ho_ten into v_me from public.employees where id = p_emp;
    update public.attendance_checkins c
       set flags = case when 'shared_device' = any(c.flags) then c.flags else c.flags || 'shared_device' end,
           shared_with = case when v_me = any(c.shared_with) then c.shared_with else c.shared_with || v_me end
     where c.device_id = p_device and c.ngay = p_day and c.employee_id <> p_emp;
  end if;
  if exists (select 1 from public.attendance_checkins where employee_id = p_emp and device_id is not null)
     and not exists (select 1 from public.attendance_checkins where employee_id = p_emp and device_id = p_device) then
    flags := flags || 'new_device';
  end if;
end $$;

revoke all on function public.attendance_device_flags(uuid, text, date) from public, anon, authenticated;

-- RPC chính (034) dùng hàm cờ chung — logic không đổi
create or replace function public.attendance_check_in(
  p_kind text, p_lat double precision, p_lng double precision, p_accuracy double precision,
  p_device_id text, p_device_kind text
) returns public.attendance_checkins
language plpgsql security definer set search_path = public as $$
declare
  c_max_accuracy constant double precision := 150;
  v_emp uuid := public.current_employee_id();
  v_now timestamptz := now();
  v_day date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_ip text := public.request_client_ip();
  v_ip_site public.attendance_sites;
  v_site_id uuid;
  v_dist double precision;
  v_radius integer;
  v_valid boolean;
  v_flags text[] := '{}';
  v_shared text[] := '{}';
  v_row public.attendance_checkins;
  v_strict boolean := coalesce((select strict_checkin from public.attendance_sync_config where id = 1), false);
begin
  if v_emp is null then
    raise exception 'Tài khoản chưa liên kết hồ sơ nhân viên — không điểm danh được.';
  end if;
  if p_kind not in ('in','out') then raise exception 'Loại điểm danh không hợp lệ.'; end if;
  if p_device_kind is null or p_device_kind not in ('mobile','desktop') then
    raise exception 'Không xác định được loại thiết bị — tải lại trang rồi thử lại.';
  end if;
  if p_device_id is null or length(p_device_id) not between 8 and 100 then
    raise exception 'Thiếu mã thiết bị — tải lại trang rồi thử lại.';
  end if;
  if exists (select 1 from public.attendance_checkins
             where employee_id = v_emp and kind = p_kind and checked_at > v_now - interval '1 minute') then
    raise exception 'Bạn vừa điểm danh — vui lòng chờ 1 phút.';
  end if;

  if v_ip is not null then
    select * into v_ip_site from public.attendance_sites
     where is_active and exists (select 1 from unnest(allowed_ips) a where public.ip_matches(v_ip, a))
     order by created_at limit 1;
  end if;

  if v_ip_site.id is not null then
    -- Đang ở mạng cơ quan: hợp lệ tại trụ sở đó.
    v_valid := true;
  else
    if v_strict and p_device_kind = 'desktop' then
      raise exception 'Máy tính chỉ điểm danh được khi dùng mạng (Wi-Fi/dây mạng) của cơ quan. Hãy kết nối mạng cơ quan hoặc điểm danh bằng điện thoại.';
    end if;
    if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
      raise exception 'Không có toạ độ GPS hợp lệ — bật Vị trí cho trình duyệt rồi thử lại.';
    end if;
    if v_strict and (p_accuracy is null or p_accuracy > c_max_accuracy) then
      raise exception 'Sai số GPS ±% m quá lớn (cho phép tối đa ±% m). Bật GPS chế độ chính xác cao, ra chỗ thoáng rồi thử lại, hoặc kết nối Wi-Fi cơ quan.',
        coalesce(round(p_accuracy)::text, '?'), c_max_accuracy;
    end if;
    select s.id, s.radius_m,
           2 * 6371000 * asin(sqrt(
             power(sin(radians(p_lat - s.lat) / 2), 2) +
             cos(radians(s.lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - s.lng) / 2), 2)
           )) as dist
      into v_site_id, v_radius, v_dist
      from public.attendance_sites s
     where s.is_active
     order by dist asc
     limit 1;
    v_valid := coalesce(v_dist <= v_radius, false);
  end if;

  select f.flags, f.shared into v_flags, v_shared from public.attendance_device_flags(v_emp, p_device_id, v_day) f;

  insert into public.attendance_checkins (
    employee_id, ngay, checked_at, kind, lat, lng, accuracy_m, site_id, distance_m, is_valid, source,
    device_id, device_kind, client_ip, via, flags, shared_with
  ) values (
    v_emp, v_day, v_now, p_kind, p_lat, p_lng, p_accuracy,
    coalesce(v_ip_site.id, v_site_id),
    round(v_dist::numeric, 1),
    v_valid, 'app',
    p_device_id, p_device_kind, v_ip,
    case when v_ip_site.id is not null then 'ip' else 'gps' end,
    v_flags, v_shared
  ) returning * into v_row;
  return v_row;
end $$;

revoke all on function public.attendance_check_in(text, double precision, double precision, double precision, text, text) from public, anon;
grant execute on function public.attendance_check_in(text, double precision, double precision, double precision, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- NV điểm danh ngoài
-- ---------------------------------------------------------------------
create or replace function public.attendance_check_in_remote(
  p_kind text, p_lat double precision, p_lng double precision, p_accuracy double precision,
  p_device_id text, p_device_kind text, p_reason text, p_note text
) returns public.attendance_checkins
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid := public.current_employee_id();
  v_now timestamptz := now();
  v_day date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_flags text[];
  v_shared text[];
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_row public.attendance_checkins;
begin
  if v_emp is null then
    raise exception 'Tài khoản chưa liên kết hồ sơ nhân viên — không điểm danh được.';
  end if;
  if p_kind not in ('in','out') then raise exception 'Loại điểm danh không hợp lệ.'; end if;
  if p_reason is null or p_reason not in ('cong_tac','di_doan','di_hop','cho_thue','khac') then
    raise exception 'Chọn lý do điểm danh ngoài.';
  end if;
  if p_reason = 'khac' and v_note is null then
    raise exception 'Lý do "Khác" cần ghi rõ nội dung.';
  end if;
  if length(coalesce(v_note, '')) > 300 then raise exception 'Ghi chú tối đa 300 ký tự.'; end if;
  if p_device_kind is null or p_device_kind not in ('mobile','desktop') then
    raise exception 'Không xác định được loại thiết bị — tải lại trang rồi thử lại.';
  end if;
  if p_device_id is null or length(p_device_id) not between 8 and 100 then
    raise exception 'Thiếu mã thiết bị — tải lại trang rồi thử lại.';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Điểm danh ngoài cần vị trí GPS — bật Vị trí cho trình duyệt rồi thử lại.';
  end if;
  if exists (select 1 from public.attendance_checkins
             where employee_id = v_emp and kind = p_kind and checked_at > v_now - interval '1 minute') then
    raise exception 'Bạn vừa điểm danh — vui lòng chờ 1 phút.';
  end if;

  select f.flags, f.shared into v_flags, v_shared from public.attendance_device_flags(v_emp, p_device_id, v_day) f;

  insert into public.attendance_checkins (
    employee_id, ngay, checked_at, kind, lat, lng, accuracy_m, is_valid, source,
    device_id, device_kind, client_ip, via, flags, shared_with,
    remote, remote_reason, remote_note, review_status
  ) values (
    v_emp, v_day, v_now, p_kind, p_lat, p_lng, p_accuracy, false, 'app',
    p_device_id, p_device_kind, public.request_client_ip(), 'gps', v_flags, v_shared,
    true, p_reason, v_note, 'pending'
  ) returning * into v_row;
  return v_row;
end $$;

revoke all on function public.attendance_check_in_remote(text, double precision, double precision, double precision, text, text, text, text) from public, anon;
grant execute on function public.attendance_check_in_remote(text, double precision, double precision, double precision, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- TP / admin lương duyệt điểm danh ngoài
-- ---------------------------------------------------------------------
create or replace function public.attendance_remote_decide(p_id uuid, p_approve boolean)
returns public.attendance_checkins
language plpgsql security definer set search_path = public as $$
declare
  v_row public.attendance_checkins;
  v_dept uuid;
begin
  select * into v_row from public.attendance_checkins where id = p_id for update;
  if v_row.id is null or not v_row.remote then raise exception 'Không tìm thấy lượt điểm danh ngoài.'; end if;
  if v_row.review_status <> 'pending' then raise exception 'Lượt này đã được xử lý.'; end if;
  select department_id into v_dept from public.employees where id = v_row.employee_id;
  if not (public.is_admin_luong() or public.is_truong_phong_of(v_dept)) then
    raise exception 'Bạn không có quyền duyệt lượt điểm danh này.';
  end if;
  if v_row.employee_id = public.current_employee_id() and not public.is_admin_luong() then
    raise exception 'Không tự duyệt điểm danh của chính mình.';
  end if;
  update public.attendance_checkins
     set review_status = case when p_approve then 'approved' else 'rejected' end,
         is_valid = p_approve,
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = p_id
  returning * into v_row;
  return v_row;
end $$;

revoke all on function public.attendance_remote_decide(uuid, boolean) from public, anon;
grant execute on function public.attendance_remote_decide(uuid, boolean) to authenticated;
