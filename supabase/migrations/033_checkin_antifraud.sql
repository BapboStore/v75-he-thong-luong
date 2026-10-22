-- =====================================================================
-- 033 — Chống điểm danh hộ (v0.37)
-- =====================================================================
--   - attendance_sites.allowed_ips: IP / dải CIDR mạng cơ quan từng trụ sở
--     (IPv4 '116.96.46.120' hoặc IPv6 theo dải '2402:800:62d2:88cf::/64' —
--     IPv6 mỗi máy một địa chỉ, tự đổi, nên phải khai cả dải /64).
--     Điểm danh từ IP thuộc dải này = hợp lệ tại trụ sở đó (không cần GPS).
--   - MÁY TÍNH chỉ điểm danh được khi đang ở mạng cơ quan (GPS máy tính
--     không tin cậy + giả vị trí dễ qua DevTools).
--   - ĐIỆN THOẠI ngoài mạng cơ quan: dùng GPS, từ chối sai số > 150 m.
--   - Mỗi lượt ghi mã thiết bị (device_id sinh ngẫu nhiên lưu ở trình duyệt)
--     + IP; gắn cờ:
--       shared_device — cùng thiết bị điểm danh cho ≥ 2 NV trong ngày
--                       (cờ gắn vào lượt của TẤT CẢ các NV liên quan)
--       new_device    — NV điểm danh từ thiết bị chưa từng dùng
--     Cờ chỉ để trưởng phòng/admin soát, KHÔNG tự huỷ công.
--   - RPC attendance_my_ip(): admin lấy IP mạng hiện tại khi cấu hình.
-- =====================================================================

alter table public.attendance_sites
  add column if not exists allowed_ips text[] not null default '{}';

alter table public.attendance_checkins
  add column if not exists device_id   text,
  add column if not exists device_kind text check (device_kind in ('mobile','desktop')),
  add column if not exists client_ip   text,
  add column if not exists via         text check (via in ('gps','ip')),
  add column if not exists flags       text[] not null default '{}',
  add column if not exists shared_with text[] not null default '{}';

create index if not exists att_checkins_device_day on public.attendance_checkins(device_id, ngay)
  where device_id is not null;

-- IP người gọi API. Supabase đứng sau Cloudflare: cf-connecting-ip do
-- Cloudflare tự gán (client gửi header này bị chặn lỗi 1000; x-real-ip cũng bị
-- ghi đè bằng IP thật). KHÔNG dùng x-forwarded-for: phần tử đầu do client
-- tự khai được (đã thử 2026-10-22: gửi "1.2.3.4" → xff = "1.2.3.4,<IP thật>").
create or replace function public.request_client_ip()
returns text language plpgsql stable set search_path = public as $$
declare
  h json;
  v text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    return null;
  end;
  if h is null then return null; end if;
  v := coalesce(h->>'cf-connecting-ip', h->>'x-real-ip');
  return nullif(btrim(v), '');
end $$;

revoke all on function public.request_client_ip() from public, anon, authenticated;

-- IP có thuộc 1 mục khai báo (IP đơn hoặc CIDR) không; mục sai cú pháp = không khớp
create or replace function public.ip_matches(p_ip text, p_entry text)
returns boolean language plpgsql immutable as $$
begin
  return p_ip::inet <<= p_entry::inet;
exception when others then
  return false;
end $$;

revoke all on function public.ip_matches(text, text) from public, anon, authenticated;

create or replace function public.attendance_my_ip()
returns text language sql stable security definer set search_path = public as $$
  select public.request_client_ip()
$$;

revoke all on function public.attendance_my_ip() from public, anon;
grant execute on function public.attendance_my_ip() to authenticated;

-- Bản cũ 4 tham số không có thiết bị/IP → gỡ để không ai gọi vòng qua.
drop function if exists public.attendance_check_in(text, double precision, double precision, double precision);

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
    if p_device_kind = 'desktop' then
      raise exception 'Máy tính chỉ điểm danh được khi dùng mạng (Wi-Fi/dây mạng) của cơ quan. Hãy kết nối mạng cơ quan hoặc điểm danh bằng điện thoại.';
    end if;
    if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
      raise exception 'Không có toạ độ GPS hợp lệ — bật Vị trí cho trình duyệt rồi thử lại.';
    end if;
    if p_accuracy is null or p_accuracy > c_max_accuracy then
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
