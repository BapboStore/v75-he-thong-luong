-- =====================================================================
-- 034 — Công tắc "kiểm soát chặt" điểm danh (v0.37.1)
-- =====================================================================
-- attendance_sync_config.strict_checkin (mặc định TẮT):
--   BẬT : máy tính chỉ điểm danh qua mạng cơ quan + từ chối GPS sai số > 150 m
--         (đúng hành vi migration 033).
--   TẮT : máy tính/điện thoại ngoài mạng cơ quan đều dùng GPS, không chặn theo
--         sai số (như v0.36). Mạng cơ quan vẫn tính hợp lệ; mã thiết bị + cờ
--         shared_device/new_device vẫn ghi để soát.
-- Admin lương bật/tắt ở Cài đặt → Điểm danh & ngày lễ (RLS att_sync_admin).
-- =====================================================================

alter table public.attendance_sync_config
  add column if not exists strict_checkin boolean not null default false;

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
  v_me text;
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

  -- Cờ: cùng thiết bị đã điểm danh cho NV khác hôm nay
  select coalesce(array_agg(distinct e.ho_ten), '{}') into v_shared
    from public.attendance_checkins c
    join public.employees e on e.id = c.employee_id
   where c.device_id = p_device_id and c.ngay = v_day and c.employee_id <> v_emp;
  if cardinality(v_shared) > 0 then
    v_flags := v_flags || 'shared_device';
    select ho_ten into v_me from public.employees where id = v_emp;
    update public.attendance_checkins c
       set flags = case when 'shared_device' = any(c.flags) then c.flags else c.flags || 'shared_device' end,
           shared_with = case when v_me = any(c.shared_with) then c.shared_with else c.shared_with || v_me end
     where c.device_id = p_device_id and c.ngay = v_day and c.employee_id <> v_emp;
  end if;

  -- Cờ: thiết bị mới (NV đã từng điểm danh có mã thiết bị, nhưng không phải máy này)
  if exists (select 1 from public.attendance_checkins
              where employee_id = v_emp and device_id is not null)
     and not exists (select 1 from public.attendance_checkins
                      where employee_id = v_emp and device_id = p_device_id) then
    v_flags := v_flags || 'new_device';
  end if;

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
