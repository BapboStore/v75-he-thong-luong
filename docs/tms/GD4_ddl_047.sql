-- =====================================================================
-- 047 — TMS GĐ4: APP LÁI XE & XÁC NHẬN HOÀN THÀNH (bước 4–5)
-- Thiết kế: docs/tms/GD4_app_lai_xe.md
--
-- Nội dung:
--   - trip_orders: giờ chạy thực tế, trạng thái xác nhận khách, hạn bổ sung, cờ khoá thanh toán
--   - trip_events     : nhật ký chuyến của lái (nhận / từ chối / kiểm tra xe / bắt đầu / check-in / kết thúc …)
--   - trip_photos     : ảnh chụp trong app (đồng hồ km, chứng từ, sự cố, chữ ký, phiếu giấy) — SHA-256, giờ máy + giờ chủ
--   - trip_expenses   : chi phí phát sinh lái khai (GĐ5 đối soát)
--   - trip_incidents  : báo sự cố
--   - trip_confirmations : khách xác nhận (ký trên app / chụp phiếu giấy / bổ sung sau) + duyệt
--   - odometer_readings: thêm trip_point (đầu / cuối / bàn giao) — lái ghi qua RPC
--   - RPC lái xe (idempotent theo client_uuid để đồng bộ offline) + RPC duyệt cho cán bộ
--   - tms_daily_job: lệnh quá hạn bổ sung xác nhận ⇒ "quá hạn"
-- Bảo mật: RLS; lái chỉ ghi qua RPC, chỉ lệnh mình được gán; anon bị chặn.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. ENUM + tham số
-- ---------------------------------------------------------------------
do $$ begin create type public.trip_event_type as enum
  ('nhan_lenh','tu_choi','kiem_tra_xe','bat_dau','check_in','ban_giao','ket_thuc','ghi_chu');
exception when duplicate_object then null; end $$;
do $$ begin create type public.trip_photo_kind as enum
  ('dong_ho_dau','dong_ho_cuoi','dong_ho_ban_giao','chung_tu','su_co','kiem_tra_xe','chu_ky','phieu_xac_nhan');
exception when duplicate_object then null; end $$;
do $$ begin create type public.expense_type as enum
  ('xang_dau','sac_dien','cau_duong','gui_xe','luu_tru','an_uong','rua_xe','sua_chua_nho','khac');
exception when duplicate_object then null; end $$;
do $$ begin create type public.expense_status as enum ('cho_doi_soat','hop_le','loai');
exception when duplicate_object then null; end $$;
do $$ begin create type public.incident_type as enum ('hong_xe','tai_nan','va_cham','khach_tre','tac_duong','khac');
exception when duplicate_object then null; end $$;
do $$ begin create type public.incident_status as enum ('mo','dang_xu_ly','da_xu_ly');
exception when duplicate_object then null; end $$;
do $$ begin create type public.confirmation_method as enum ('ky_app','phieu_giay','xac_nhan_sau');
exception when duplicate_object then null; end $$;
do $$ begin create type public.confirmation_review as enum ('hop_le','cho_kiem_tra','bi_tu_choi');
exception when duplicate_object then null; end $$;
do $$ begin create type public.order_confirmation_status as enum
  ('chua_co','cho_kiem_tra','da_xac_nhan','cho_bo_sung','qua_han','mien');
exception when duplicate_object then null; end $$;

insert into public.tms_settings (key, value, description) values
  ('pre_trip_checklist', '[{"code":"phanh","label":"Phanh","critical":true},{"code":"lop","label":"Lốp, áp suất lốp","critical":true},{"code":"den","label":"Đèn, còi, gạt mưa","critical":false},{"code":"dieu_hoa","label":"Điều hoà","critical":false},{"code":"nhien_lieu","label":"Nhiên liệu / pin đủ cho chuyến","critical":false},{"code":"ve_sinh","label":"Vệ sinh xe (trong, ngoài)","critical":false},{"code":"giay_to","label":"Giấy tờ xe trên xe","critical":true},{"code":"dung_cu","label":"Bình cứu hoả, hộp y tế, nước uống khách","critical":false}]',
   '[GIẢ ĐỊNH] Danh mục kiểm tra xe trước chuyến — critical = lỗi thì báo Đội xe + BDSC'),
  ('require_pre_trip_checklist', 'true',  'Bắt buộc kiểm tra xe trước khi bắt đầu chuyến'),
  ('checkin_max_distance_m',     '500',   'Check-in xa điểm dừng hơn N mét thì gắn cờ'),
  ('device_clock_tolerance_min', '5',     'Giờ máy lái xe chạy nhanh hơn giờ máy chủ quá N phút thì gắn cờ'),
  ('confirm_grace_hours',        '48',    'Hạn bổ sung xác nhận của khách sau khi kết thúc chuyến (giờ)'),
  ('missing_confirm_penalty',    '{"type":"percent","value":0}', '[GIẢ ĐỊNH] Mức phạt chuyến thiếu xác nhận (GĐ5 áp) — theo Quy chế chi tiêu nội bộ')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- 2. Cột mới trên lệnh + số km
-- ---------------------------------------------------------------------
alter table public.trip_orders
  add column if not exists actual_start_at     timestamptz,
  add column if not exists actual_end_at       timestamptz,
  add column if not exists confirmation_status public.order_confirmation_status not null default 'chua_co',
  add column if not exists confirmation_due_at timestamptz,
  add column if not exists confirmation_note   text,
  add column if not exists payment_locked      boolean generated always as
    (confirmation_status in ('chua_co','cho_kiem_tra','cho_bo_sung','qua_han')) stored;

alter table public.odometer_readings
  add column if not exists trip_point text check (trip_point in ('dau','cuoi','ban_giao'));
create index if not exists idx_odometer_trip on public.odometer_readings(trip_ref) where trip_ref is not null;

-- ---------------------------------------------------------------------
-- 3. Bảng
-- ---------------------------------------------------------------------
create table if not exists public.trip_photos (
  id            uuid primary key default uuid_generate_v4(),
  order_id      uuid not null references public.trip_orders(id),
  driver_id     uuid references public.drivers(id),
  kind          public.trip_photo_kind not null,
  storage_path  text not null,
  sha256        char(64) not null check (sha256 ~ '^[0-9a-f]{64}$'),
  taken_at      timestamptz not null,           -- giờ máy lúc bấm chụp
  received_at   timestamptz not null default now(),
  lat           numeric(9,6),
  lng           numeric(9,6),
  client_uuid   uuid not null unique,
  flag          text,
  created_by    uuid references public.users(id) on delete set null
);
create index if not exists idx_trip_photos_order on public.trip_photos(order_id);
create index if not exists idx_trip_photos_sha on public.trip_photos(sha256);

create table if not exists public.trip_events (
  id            uuid primary key default uuid_generate_v4(),
  order_id      uuid not null references public.trip_orders(id),
  driver_id     uuid not null references public.drivers(id),
  event_type    public.trip_event_type not null,
  stop_id       uuid references public.trip_stops(id) on delete set null,
  occurred_at   timestamptz not null,
  received_at   timestamptz not null default now(),
  lat           numeric(9,6),
  lng           numeric(9,6),
  accuracy_m    numeric(8,1),
  distance_m    numeric(10,1),                  -- cách điểm dừng (nếu điểm có toạ độ)
  device_id     text,
  data          jsonb,
  client_uuid   uuid not null unique,
  flag          text
);
create index if not exists idx_trip_events_order on public.trip_events(order_id, occurred_at);

create table if not exists public.trip_expenses (
  id              uuid primary key default uuid_generate_v4(),
  order_id        uuid not null references public.trip_orders(id),
  driver_id       uuid not null references public.drivers(id),
  expense_type    public.expense_type not null,
  amount          numeric(18,0) not null check (amount > 0),
  quantity        numeric(10,2) check (quantity > 0),   -- lít / kWh / lượt / đêm
  unit            varchar(20),
  vendor_name     varchar(255),
  seller_tax_code varchar(14),
  invoice_no      varchar(50),
  invoice_date    date,
  paid_by         varchar(20) not null default 'tien_mat' check (paid_by in ('tien_mat','chuyen_khoan','the_cong_ty','etc')),
  photo_ids       uuid[] not null default '{}',
  note            text,
  occurred_at     timestamptz not null,
  received_at     timestamptz not null default now(),
  client_uuid     uuid not null unique,
  status          public.expense_status not null default 'cho_doi_soat',
  flag            text,
  reviewed_by     uuid references public.users(id) on delete set null,
  reviewed_at     timestamptz,
  review_note     text,
  deleted_at      timestamptz
);
create index if not exists idx_trip_expenses_order on public.trip_expenses(order_id) where deleted_at is null;

create table if not exists public.trip_incidents (
  id             uuid primary key default uuid_generate_v4(),
  order_id       uuid not null references public.trip_orders(id),
  driver_id      uuid not null references public.drivers(id),
  vehicle_id     uuid references public.vehicles(id),
  incident_type  public.incident_type not null,
  description    text not null,
  need_support   boolean not null default false,
  photo_ids      uuid[] not null default '{}',
  occurred_at    timestamptz not null,
  received_at    timestamptz not null default now(),
  lat            numeric(9,6),
  lng            numeric(9,6),
  client_uuid    uuid not null unique,
  status         public.incident_status not null default 'mo',
  handled_by     uuid references public.users(id) on delete set null,
  handled_at     timestamptz,
  handled_note   text
);
create index if not exists idx_trip_incidents_open on public.trip_incidents(received_at desc) where status <> 'da_xu_ly';

create table if not exists public.trip_confirmations (
  id                  uuid primary key default uuid_generate_v4(),
  order_id            uuid not null references public.trip_orders(id),
  method              public.confirmation_method not null,
  signer_name         varchar(255),
  signer_title        varchar(255),
  signature_photo_id  uuid references public.trip_photos(id),
  paper_photo_id      uuid references public.trip_photos(id),
  confirmed_end_at    timestamptz,          -- giờ kết thúc khách xác nhận (căn cứ ngoài giờ — GĐ5)
  overtime_confirmed  boolean not null default false,
  rating              smallint check (rating between 1 and 5),
  comment             text,
  occurred_at         timestamptz not null,
  received_at         timestamptz not null default now(),
  lat                 numeric(9,6),
  lng                 numeric(9,6),
  client_uuid         uuid not null unique,
  review_status       public.confirmation_review not null,
  reviewed_by         uuid references public.users(id) on delete set null,
  reviewed_at         timestamptz,
  review_note         text,
  created_by          uuid references public.users(id) on delete set null,
  constraint ck_conf_evidence check (
       (method = 'ky_app' and signature_photo_id is not null and coalesce(trim(signer_name), '') <> '')
    or (method in ('phieu_giay','xac_nhan_sau') and paper_photo_id is not null))
);
create index if not exists idx_trip_conf_order on public.trip_confirmations(order_id);

-- ---------------------------------------------------------------------
-- 4. Hàm tiện ích
-- ---------------------------------------------------------------------
create or replace function public.tms_distance_m(lat1 numeric, lng1 numeric, lat2 numeric, lng2 numeric)
returns numeric language sql immutable as $$
  select case when lat1 is null or lng1 is null or lat2 is null or lng2 is null then null else
    round((2 * 6371000 * asin(sqrt(
      power(sin(radians((lat2 - lat1)::float8) / 2), 2)
      + cos(radians(lat1::float8)) * cos(radians(lat2::float8)) * power(sin(radians((lng2 - lng1)::float8) / 2), 2))))::numeric, 1)
  end;
$$;

-- Tổ lái của người đang đăng nhập trên lệnh (đang hiệu lực trước, rồi bản đã thay)
create or replace function public.tms__my_crew(p_order uuid)
returns public.trip_crew language sql stable security definer set search_path = public as $$
  select c.* from public.trip_crew c join public.trip_assignments a on a.id = c.assignment_id
   where a.order_id = p_order and c.driver_id = public.tms_current_driver_id() and c.status <> 'cancelled'
   order by (c.status = 'active') desc, lower(c.period) desc limit 1;
$$;

-- Cờ thời gian: giờ máy chạy nhanh / ngoài khung giờ lệnh
create or replace function public.tms__time_flag(p_order uuid, p_at timestamptz)
returns text language plpgsql stable security definer set search_path = public as $$
declare o public.trip_orders; v_tol numeric := public.tms_setting_num('device_clock_tolerance_min', 5);
begin
  select * into o from public.trip_orders where id = p_order;
  if p_at > now() + make_interval(mins => v_tol::int) then
    return format('Giờ máy nhanh hơn giờ máy chủ %s phút', round(extract(epoch from p_at - now()) / 60));
  end if;
  if p_at < o.planned_start - interval '3 hours' or p_at > coalesce(o.actual_end_at, o.planned_end) + interval '12 hours' then
    return 'Ngoài khung giờ của lệnh';
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------
-- 5. RPC LÁI XE (idempotent theo client_uuid)
-- ---------------------------------------------------------------------
-- 5a. Lệnh của tôi (kèm lịch trình, xe, trưởng đoàn) — đọc danh tính trưởng đoàn ghi nhật ký 1 lần / lệnh
create or replace function public.tms_driver_my_orders(p_from date, p_to date)
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare v_driver uuid := public.tms_current_driver_id(); r record; v_head record;
begin
  if v_driver is null then raise exception 'Tài khoản chưa gắn hồ sơ lái xe' using errcode = 'insufficient_privilege'; end if;
  for r in
    select distinct on (o.id) o.*, c.role as my_role, c.status as crew_status, c.period as crew_period, a.vehicle_id,
           v.plate_number, vt.name as vehicle_type_name
      from public.trip_crew c
      join public.trip_assignments a on a.id = c.assignment_id
      join public.trip_orders o on o.id = a.order_id
      join public.vehicles v on v.id = a.vehicle_id
      join public.vehicle_types vt on vt.id = v.vehicle_type_id
     where c.driver_id = v_driver and c.status <> 'cancelled' and o.deleted_at is null
       and o.planned_end >= (p_from::timestamp at time zone 'Asia/Ho_Chi_Minh')
       and o.planned_start < ((p_to + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh')
     order by o.id, (c.status = 'active') desc, lower(c.period) desc
  loop
    select g.full_name, g.phone, g.title into v_head
      from public.trip_order_requests x join public.trip_guests g on g.request_id = x.request_id and g.is_head
     where x.order_id = r.id limit 1;
    if v_head.full_name is not null and not exists (
         select 1 from public.tms_access_logs where user_id = auth.uid() and action = 'driver_view_head' and object_id = r.id) then
      insert into public.tms_access_logs (user_id, action, object_type, object_id) values (auth.uid(), 'driver_view_head', 'trip_orders', r.id);
    end if;
    return next jsonb_build_object(
      'id', r.id, 'code', r.code, 'status', r.status, 'planned_start', r.planned_start, 'planned_end', r.planned_end,
      'actual_start_at', r.actual_start_at, 'actual_end_at', r.actual_end_at, 'pax_count', r.pax_count,
      'my_role', r.my_role, 'crew_status', r.crew_status, 'vehicle_id', r.vehicle_id, 'plate_number', r.plate_number,
      'vehicle_type', r.vehicle_type_name, 'note', r.note,
      'confirmation_status', r.confirmation_status, 'confirmation_due_at', r.confirmation_due_at,
      'title', (select string_agg(q.title, ' + ') from public.trip_order_requests x join public.trip_requests q on q.id = x.request_id where x.order_id = r.id),
      'head', case when v_head.full_name is null then null else jsonb_build_object('name', v_head.full_name, 'phone', v_head.phone, 'title', v_head.title) end,
      'co_driver', (select d.full_name from public.trip_crew c2 join public.trip_assignments a2 on a2.id = c2.assignment_id
                     join public.drivers d on d.id = c2.driver_id
                    where a2.order_id = r.id and c2.status = 'active' and c2.driver_id <> v_driver limit 1),
      'stops', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'seq', s.seq, 'type', s.stop_type,
                     'name', coalesce(l.name, s.address), 'address', coalesce(l.address, s.address),
                     'lat', l.lat, 'lng', l.lng, 'planned_at', s.planned_at,
                     'checked_in', exists (select 1 from public.trip_events e where e.stop_id = s.id and e.event_type = 'check_in'))
                   order by s.seq)
                from public.trip_stops s left join public.locations l on l.id = s.location_id where s.order_id = r.id), '[]'::jsonb),
      'checklist_done', exists (select 1 from public.trip_events e where e.order_id = r.id and e.driver_id = v_driver and e.event_type = 'kiem_tra_xe'),
      'km_start', (select reading_km from public.odometer_readings where trip_ref = r.id and trip_point = 'dau' order by read_at limit 1),
      'km_end', (select reading_km from public.odometer_readings where trip_ref = r.id and trip_point = 'cuoi' order by read_at desc limit 1),
      'expense_total', (select coalesce(sum(amount), 0) from public.trip_expenses where order_id = r.id and deleted_at is null)
    );
  end loop;
end $$;

-- 5b. Ghi ảnh đã tải lên Storage (cờ: ảnh trùng lệnh khác, giờ máy)
create or replace function public.tms_driver_photo(p_order uuid, p_kind public.trip_photo_kind, p_path text, p_sha256 text,
  p_taken_at timestamptz, p_lat numeric, p_lng numeric, p_client_uuid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; c public.trip_crew; v_flag text; v_dup text;
begin
  select id into v_id from public.trip_photos where client_uuid = p_client_uuid;
  if found then return v_id; end if;
  c := public.tms__my_crew(p_order);
  if c.id is null and not (public.tms_has_role('khkd') or public.tms_can_dispatch(p_order)) then
    raise exception 'Bạn không được gán lệnh này' using errcode = 'insufficient_privilege';
  end if;
  if split_part(p_path, '/', 1) <> p_order::text then raise exception 'Đường dẫn ảnh không thuộc lệnh'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'tms-trip-photos' and name = p_path) then
    raise exception 'Chưa tải ảnh lên (không thấy file %)', p_path;
  end if;
  v_flag := public.tms__time_flag(p_order, p_taken_at);
  select o.code into v_dup from public.trip_photos p join public.trip_orders o on o.id = p.order_id
   where p.sha256 = p_sha256 and p.order_id <> p_order limit 1;
  if v_dup is not null then v_flag := concat_ws('; ', v_flag, 'Ảnh trùng với ảnh của lệnh ' || v_dup); end if;
  insert into public.trip_photos (order_id, driver_id, kind, storage_path, sha256, taken_at, lat, lng, client_uuid, flag, created_by)
  values (p_order, c.driver_id, p_kind, p_path, lower(p_sha256), p_taken_at, p_lat, p_lng, p_client_uuid, v_flag, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Nội bộ: ghi sự kiện (idempotent)
create or replace function public.tms__event(p_order uuid, p_type public.trip_event_type, p_at timestamptz, p_lat numeric, p_lng numeric,
  p_acc numeric, p_device text, p_data jsonb, p_client_uuid uuid, p_stop uuid default null, p_extra_flag text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; c public.trip_crew; v_dist numeric; v_flag text; s record;
begin
  select id into v_id from public.trip_events where client_uuid = p_client_uuid;
  if found then return v_id; end if;
  c := public.tms__my_crew(p_order);
  if c.id is null then raise exception 'Bạn không được gán lệnh này' using errcode = 'insufficient_privilege'; end if;
  v_flag := public.tms__time_flag(p_order, p_at);
  if p_stop is not null then
    select l.lat, l.lng into s from public.trip_stops t left join public.locations l on l.id = t.location_id
     where t.id = p_stop and t.order_id = p_order;
    if not found then raise exception 'Điểm dừng không thuộc lệnh'; end if;
    v_dist := public.tms_distance_m(p_lat, p_lng, s.lat, s.lng);
    if v_dist > public.tms_setting_num('checkin_max_distance_m', 500) then
      v_flag := concat_ws('; ', v_flag, format('Cách điểm dừng %s m', round(v_dist)));
    end if;
  end if;
  if p_lat is null and p_type in ('bat_dau','check_in','ket_thuc') then v_flag := concat_ws('; ', v_flag, 'Không có toạ độ GPS'); end if;
  v_flag := concat_ws('; ', v_flag, p_extra_flag);
  insert into public.trip_events (order_id, driver_id, event_type, stop_id, occurred_at, lat, lng, accuracy_m, distance_m, device_id, data, client_uuid, flag)
  values (p_order, c.driver_id, p_type, p_stop, p_at, p_lat, p_lng, p_acc, v_dist, p_device, p_data, p_client_uuid, nullif(v_flag, ''))
  returning id into v_id;
  return v_id;
end $$;

-- 5c. Nhận / từ chối lệnh
create or replace function public.tms_driver_respond(p_order uuid, p_accept boolean, p_reason text, p_at timestamptz,
  p_device text, p_client_uuid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.trip_crew; o public.trip_orders;
begin
  if exists (select 1 from public.trip_events where client_uuid = p_client_uuid) then return; end if;
  c := public.tms__my_crew(p_order);
  if c.id is null or c.status <> 'active' then raise exception 'Bạn không được gán lệnh này' using errcode = 'insufficient_privilege'; end if;
  select * into o from public.trip_orders where id = p_order for update;
  if p_accept then
    if o.status not in ('cho_gan','da_gan','da_nhan') then raise exception 'Lệnh ở trạng thái không nhận được'; end if;
    perform public.tms__event(p_order, 'nhan_lenh', p_at, null, null, null, p_device, null, p_client_uuid);
    if c.role = 'lai_chinh' and o.status = 'da_gan' then
      perform set_config('v75.tms_trip_rpc', '1', true);
      update public.trip_orders set status = 'da_nhan' where id = p_order;
      perform set_config('v75.tms_trip_rpc', '', true);
    end if;
  else
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải nhập lý do từ chối'; end if;
    if o.status not in ('cho_gan','da_gan','da_nhan') then raise exception 'Chuyến đã bắt đầu — báo Đội xe để đổi lái'; end if;
    perform public.tms__event(p_order, 'tu_choi', p_at, null, null, null, p_device, jsonb_build_object('reason', p_reason), p_client_uuid);
    update public.trip_crew set status = 'cancelled' where id = c.id;
    if c.role = 'lai_chinh' then
      update public.trip_crew set status = 'cancelled' where assignment_id = c.assignment_id and status = 'active';
      update public.trip_assignments set status = 'cancelled', end_reason = 'Lái chính từ chối: ' || p_reason, ended_at = now()
       where id = c.assignment_id;
      perform set_config('v75.tms_trip_rpc', '1', true);
      update public.trip_orders set status = 'cho_gan' where id = p_order;
      perform set_config('v75.tms_trip_rpc', '', true);
    end if;
  end if;
end $$;

-- 5d. Kiểm tra xe trước chuyến — p_items: [{"code":"phanh","ok":true,"note":""}, …]
create or replace function public.tms_driver_checklist(p_order uuid, p_items jsonb, p_photo_ids uuid[], p_at timestamptz,
  p_lat numeric, p_lng numeric, p_device text, p_client_uuid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_fail text;
begin
  select string_agg(tpl.y ->> 'label', ', ') into v_fail
    from jsonb_array_elements(p_items) it(x)
    join jsonb_array_elements((select value from public.tms_settings where key = 'pre_trip_checklist')) tpl(y)
      on tpl.y ->> 'code' = it.x ->> 'code'
   where not coalesce((it.x ->> 'ok')::boolean, false) and coalesce((tpl.y ->> 'critical')::boolean, false);
  return public.tms__event(p_order, 'kiem_tra_xe', p_at, p_lat, p_lng, null, p_device,
    jsonb_build_object('items', p_items, 'photo_ids', to_jsonb(p_photo_ids)), p_client_uuid, null,
    case when v_fail is not null then 'Lỗi hạng mục quan trọng: ' || v_fail end);
end $$;

-- Nội bộ: ghi số km của chuyến (ảnh đồng hồ bắt buộc)
create or replace function public.tms__trip_km(p_order uuid, p_point text, p_km numeric, p_photo uuid, p_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare v_vehicle uuid; v_path text; v_sha text;
begin
  if p_photo is null then raise exception 'Phải chụp ảnh đồng hồ km'; end if;
  select storage_path, sha256 into v_path, v_sha from public.trip_photos where id = p_photo and order_id = p_order;
  if not found then raise exception 'Ảnh đồng hồ không thuộc lệnh'; end if;
  -- Xe đang chạy đoạn chứa thời điểm ghi; không khớp đoạn nào thì lấy xe đang gán
  select a.vehicle_id into v_vehicle from public.trip_assignments a
   where a.order_id = p_order and a.status <> 'cancelled' and a.period @> p_at
   order by (a.status = 'active') desc limit 1;
  if v_vehicle is null then
    select vehicle_id into v_vehicle from public.trip_assignments where order_id = p_order and status = 'active';
  end if;
  if v_vehicle is null then raise exception 'Lệnh chưa có xe'; end if;
  if exists (select 1 from public.odometer_readings where trip_ref = p_order and trip_point = p_point and p_point <> 'ban_giao') then
    raise exception 'Đã ghi km % của chuyến', case p_point when 'dau' then 'đầu' else 'cuối' end;
  end if;
  insert into public.odometer_readings (vehicle_id, reading_km, read_at, source, trip_ref, trip_point, photo_path, photo_sha256)
  values (v_vehicle, p_km, least(p_at, now()), 'lai_xe', p_order, p_point, v_path, v_sha);
end $$;

-- 5e. Bắt đầu chuyến: km đầu + ảnh; da_gan/da_nhan → dang_chay
create or replace function public.tms_driver_start(p_order uuid, p_km numeric, p_photo uuid, p_at timestamptz,
  p_lat numeric, p_lng numeric, p_acc numeric, p_device text, p_client_uuid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.trip_crew; o public.trip_orders;
begin
  if exists (select 1 from public.trip_events where client_uuid = p_client_uuid) then return; end if;
  c := public.tms__my_crew(p_order);
  if c.id is null or c.status <> 'active' or c.role <> 'lai_chinh' then
    raise exception 'Chỉ lái chính đang được gán bắt đầu chuyến' using errcode = 'insufficient_privilege';
  end if;
  if c.cross_team_status = 'cho_duyet' then raise exception 'Đội gốc chưa duyệt cho bạn chạy lệnh này'; end if;
  select * into o from public.trip_orders where id = p_order for update;
  if o.status not in ('da_gan','da_nhan') then raise exception 'Lệnh chưa sẵn sàng hoặc đã bắt đầu'; end if;
  if coalesce((select (value #>> '{}')::boolean from public.tms_settings where key = 'require_pre_trip_checklist'), true)
     and not exists (select 1 from public.trip_events where order_id = p_order and driver_id = c.driver_id and event_type = 'kiem_tra_xe') then
    raise exception 'Chưa kiểm tra xe trước chuyến';
  end if;
  perform public.tms__trip_km(p_order, 'dau', p_km, p_photo, p_at);
  perform public.tms__event(p_order, 'bat_dau', p_at, p_lat, p_lng, p_acc, p_device, jsonb_build_object('km', p_km), p_client_uuid);
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set status = 'dang_chay', actual_start_at = least(p_at, now()) where id = p_order;
  perform set_config('v75.tms_trip_rpc', '', true);
end $$;

-- 5f. Check-in điểm dừng
create or replace function public.tms_driver_checkin(p_order uuid, p_stop uuid, p_at timestamptz, p_lat numeric, p_lng numeric,
  p_acc numeric, p_device text, p_client_uuid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if (public.tms__my_crew(p_order)).id is null then raise exception 'Bạn không được gán lệnh này' using errcode = 'insufficient_privilege'; end if;
  if (select status from public.trip_orders where id = p_order) <> 'dang_chay' then raise exception 'Chuyến chưa bắt đầu'; end if;
  return public.tms__event(p_order, 'check_in', p_at, p_lat, p_lng, p_acc, p_device, null, p_client_uuid, p_stop);
end $$;

-- 5g. Bàn giao giữa chừng (lái được thay ghi km lúc giao xe)
create or replace function public.tms_driver_handover_km(p_order uuid, p_km numeric, p_photo uuid, p_at timestamptz,
  p_lat numeric, p_lng numeric, p_device text, p_client_uuid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.trip_events where client_uuid = p_client_uuid) then return; end if;
  perform public.tms__trip_km(p_order, 'ban_giao', p_km, p_photo, p_at);
  perform public.tms__event(p_order, 'ban_giao', p_at, p_lat, p_lng, null, p_device, jsonb_build_object('km', p_km), p_client_uuid);
end $$;

-- 5h. Kết thúc chuyến: km cuối + ảnh; dang_chay → hoan_thanh; mở hạn bổ sung xác nhận
create or replace function public.tms_driver_end(p_order uuid, p_km numeric, p_photo uuid, p_at timestamptz,
  p_lat numeric, p_lng numeric, p_acc numeric, p_device text, p_client_uuid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.trip_crew; o public.trip_orders; v_end timestamptz := least(p_at, now());
begin
  if exists (select 1 from public.trip_events where client_uuid = p_client_uuid) then return; end if;
  c := public.tms__my_crew(p_order);
  if c.id is null or c.status <> 'active' or c.role <> 'lai_chinh' then
    raise exception 'Chỉ lái chính đang được gán kết thúc chuyến' using errcode = 'insufficient_privilege';
  end if;
  select * into o from public.trip_orders where id = p_order for update;
  if o.status <> 'dang_chay' then raise exception 'Chuyến chưa bắt đầu hoặc đã kết thúc'; end if;
  perform public.tms__trip_km(p_order, 'cuoi', p_km, p_photo, p_at);
  perform public.tms__event(p_order, 'ket_thuc', p_at, p_lat, p_lng, p_acc, p_device, jsonb_build_object('km', p_km), p_client_uuid);
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set status = 'hoan_thanh', actual_end_at = v_end,
         confirmation_due_at = v_end + make_interval(hours => public.tms_setting_num('confirm_grace_hours', 48)::int)
   where id = p_order;
  perform set_config('v75.tms_trip_rpc', '', true);
end $$;

-- 5i. Chi phí phát sinh (lái khai, sửa/xoá được khi còn chờ đối soát)
create or replace function public.tms_driver_expense(p_order uuid, p_type public.expense_type, p_amount numeric, p_quantity numeric,
  p_unit text, p_vendor text, p_tax_code text, p_invoice_no text, p_invoice_date date, p_paid_by text, p_photo_ids uuid[],
  p_note text, p_at timestamptz, p_client_uuid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; c public.trip_crew; v_flag text; v_dup text;
begin
  select id into v_id from public.trip_expenses where client_uuid = p_client_uuid;
  if found then return v_id; end if;
  c := public.tms__my_crew(p_order);
  if c.id is null then raise exception 'Bạn không được gán lệnh này' using errcode = 'insufficient_privilege'; end if;
  if (select status from public.trip_orders where id = p_order) not in ('da_nhan','dang_chay','hoan_thanh') then
    raise exception 'Chỉ khai chi phí khi chuyến đang chạy hoặc vừa kết thúc';
  end if;
  if coalesce(cardinality(p_photo_ids), 0) = 0 then raise exception 'Phải chụp ảnh chứng từ'; end if;
  if exists (select 1 from unnest(p_photo_ids) pid where not exists (
       select 1 from public.trip_photos where id = pid and order_id = p_order)) then
    raise exception 'Ảnh chứng từ không thuộc lệnh';
  end if;
  v_flag := public.tms__time_flag(p_order, p_at);
  if p_invoice_no is not null then
    select o.code into v_dup from public.trip_expenses e join public.trip_orders o on o.id = e.order_id
     where e.deleted_at is null and e.invoice_no = p_invoice_no and coalesce(e.seller_tax_code, '') = coalesce(p_tax_code, '')
     limit 1;
    if v_dup is not null then v_flag := concat_ws('; ', v_flag, 'Số hoá đơn đã khai ở lệnh ' || v_dup); end if;
  end if;
  if exists (select 1 from public.trip_photos p where p.id = any (p_photo_ids) and p.flag like '%Ảnh trùng%') then
    v_flag := concat_ws('; ', v_flag, 'Ảnh chứng từ trùng lệnh khác');
  end if;
  insert into public.trip_expenses (order_id, driver_id, expense_type, amount, quantity, unit, vendor_name, seller_tax_code,
    invoice_no, invoice_date, paid_by, photo_ids, note, occurred_at, client_uuid, flag)
  values (p_order, c.driver_id, p_type, p_amount, p_quantity, p_unit, p_vendor, p_tax_code, p_invoice_no, p_invoice_date,
    coalesce(p_paid_by, 'tien_mat'), p_photo_ids, p_note, p_at, p_client_uuid, nullif(v_flag, ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.tms_driver_expense_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.trip_expenses set deleted_at = now()
   where id = p_id and driver_id = public.tms_current_driver_id() and status = 'cho_doi_soat' and deleted_at is null;
  if not found then raise exception 'Không xoá được (đã đối soát hoặc không phải của bạn)'; end if;
end $$;

-- 5j. Báo sự cố
create or replace function public.tms_driver_incident(p_order uuid, p_type public.incident_type, p_description text,
  p_need_support boolean, p_photo_ids uuid[], p_at timestamptz, p_lat numeric, p_lng numeric, p_client_uuid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; c public.trip_crew;
begin
  select id into v_id from public.trip_incidents where client_uuid = p_client_uuid;
  if found then return v_id; end if;
  c := public.tms__my_crew(p_order);
  if c.id is null then raise exception 'Bạn không được gán lệnh này' using errcode = 'insufficient_privilege'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'Mô tả sự cố'; end if;
  insert into public.trip_incidents (order_id, driver_id, vehicle_id, incident_type, description, need_support, photo_ids,
    occurred_at, lat, lng, client_uuid)
  values (p_order, c.driver_id, (select vehicle_id from public.trip_assignments where id = c.assignment_id), p_type,
    p_description, coalesce(p_need_support, false), coalesce(p_photo_ids, '{}'), p_at, p_lat, p_lng, p_client_uuid)
  returning id into v_id;
  return v_id;
end $$;

-- 5k. Khách xác nhận: ký trên app (hợp lệ ngay) / chụp phiếu giấy / bổ sung sau (chờ kiểm tra)
create or replace function public.tms_confirm_trip(p_order uuid, p_method public.confirmation_method, p_signer_name text,
  p_signer_title text, p_signature_photo uuid, p_paper_photo uuid, p_confirmed_end_at timestamptz, p_overtime boolean,
  p_rating smallint, p_comment text, p_at timestamptz, p_lat numeric, p_lng numeric, p_client_uuid uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; c public.trip_crew; o public.trip_orders; v_review public.confirmation_review;
begin
  select id into v_id from public.trip_confirmations where client_uuid = p_client_uuid;
  if found then return v_id; end if;
  select * into o from public.trip_orders where id = p_order for update;
  c := public.tms__my_crew(p_order);
  if p_method = 'xac_nhan_sau' then
    if not public.tms_has_role('khkd') then raise exception 'Bổ sung xác nhận do KHKD thực hiện' using errcode = 'insufficient_privilege'; end if;
  elsif c.id is null then
    raise exception 'Bạn không được gán lệnh này' using errcode = 'insufficient_privilege';
  end if;
  if o.status not in ('dang_chay','hoan_thanh') then raise exception 'Chỉ xác nhận khi chuyến đang chạy hoặc đã kết thúc'; end if;
  if o.confirmation_status in ('da_xac_nhan','mien') then raise exception 'Chuyến đã có xác nhận hợp lệ'; end if;
  if (p_signature_photo is not null and not exists (select 1 from public.trip_photos where id = p_signature_photo and order_id = p_order and kind = 'chu_ky'))
     or (p_paper_photo is not null and not exists (select 1 from public.trip_photos where id = p_paper_photo and order_id = p_order and kind = 'phieu_xac_nhan')) then
    raise exception 'Ảnh chữ ký / phiếu không thuộc lệnh';
  end if;
  v_review := case when p_method = 'ky_app' then 'hop_le' else 'cho_kiem_tra' end;
  insert into public.trip_confirmations (order_id, method, signer_name, signer_title, signature_photo_id, paper_photo_id,
    confirmed_end_at, overtime_confirmed, rating, comment, occurred_at, lat, lng, client_uuid, review_status, created_by)
  values (p_order, p_method, nullif(trim(p_signer_name), ''), p_signer_title, p_signature_photo, p_paper_photo,
    p_confirmed_end_at, coalesce(p_overtime, false), p_rating, p_comment, p_at, p_lat, p_lng, p_client_uuid, v_review, auth.uid())
  returning id into v_id;
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set confirmation_status = case when v_review = 'hop_le' then 'da_xac_nhan' else 'cho_kiem_tra' end::public.order_confirmation_status
   where id = p_order;
  perform set_config('v75.tms_trip_rpc', '', true);
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 6. RPC CÁN BỘ
-- ---------------------------------------------------------------------
-- 6a. KHKD / BGĐ kiểm tra phiếu giấy / xác nhận bổ sung (không tự duyệt bản mình nhập)
create or replace function public.tms_confirmation_review(p_id uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare cf public.trip_confirmations;
begin
  if not (public.tms_has_role('khkd') or public.tms_has_role('bgd')) then
    raise exception 'Chỉ KHKD / BGĐ kiểm tra xác nhận' using errcode = 'insufficient_privilege';
  end if;
  select * into cf from public.trip_confirmations where id = p_id for update;
  if not found or cf.review_status <> 'cho_kiem_tra' then raise exception 'Xác nhận không ở trạng thái chờ kiểm tra'; end if;
  if cf.created_by = auth.uid() then raise exception 'Không tự duyệt xác nhận do mình nhập'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Nhập lý do không chấp nhận'; end if;
  update public.trip_confirmations set review_status = case when p_approve then 'hop_le' else 'bi_tu_choi' end::public.confirmation_review,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note where id = p_id;
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set confirmation_status = case when p_approve then 'da_xac_nhan' else 'cho_bo_sung' end::public.order_confirmation_status,
         confirmation_note = p_note where id = cf.order_id;
  perform set_config('v75.tms_trip_rpc', '', true);
end $$;

-- 6b. BGĐ miễn xác nhận (chuyến nội bộ, không có trưởng đoàn…)
create or replace function public.tms_confirmation_waive(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tms_has_role('bgd') then raise exception 'Chỉ BGĐ miễn xác nhận' using errcode = 'insufficient_privilege'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Nhập lý do miễn'; end if;
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set confirmation_status = 'mien', confirmation_note = p_reason
   where id = p_order and confirmation_status <> 'da_xac_nhan';
  perform set_config('v75.tms_trip_rpc', '', true);
end $$;

-- 6c. Đội xe / BDSC xử lý sự cố
create or replace function public.tms_incident_handle(p_id uuid, p_status public.incident_status, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare v_order uuid;
begin
  select order_id into v_order from public.trip_incidents where id = p_id;
  if not (public.tms_can_dispatch(v_order) or public.tms_has_role('bdsc') or public.tms_has_role('khkd')) then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  update public.trip_incidents set status = p_status, handled_by = auth.uid(), handled_at = now(),
         handled_note = concat_ws(E'\n', handled_note, p_note) where id = p_id;
end $$;

-- 6d. Việc hằng ngày: thêm "quá hạn bổ sung xác nhận" (thay bản 044)
create or replace function public.tms_daily_job()
returns integer language plpgsql security definer set search_path = public as $$
begin
  update public.service_contracts set status = 'expired'
   where status = 'active' and deleted_at is null and valid_to < public.tms_today();
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set confirmation_status = 'qua_han'
   where status = 'hoan_thanh' and confirmation_status in ('chua_co','cho_bo_sung') and confirmation_due_at < now();
  perform set_config('v75.tms_trip_rpc', '', true);
  return public.tms_generate_alerts();
end $$;

-- ---------------------------------------------------------------------
-- 7. RLS + Storage
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['trip_photos','trip_events','trip_expenses','trip_incidents','trip_confirmations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('drop policy if exists %s_read on public.%I', t, t);
    execute format('create policy %s_read on public.%I for select to authenticated
                    using (public.tms_is_staff() or public.tms_is_my_order(order_id))', t, t);
  end loop;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tms-trip-photos', 'tms-trip-photos', false, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists tms_trip_photos_insert on storage.objects;
create policy tms_trip_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'tms-trip-photos' and (
    public.tms_is_my_order(nullif(split_part(name, '/', 1), '')::uuid)
    or public.tms_has_role('khkd')));
drop policy if exists tms_trip_photos_read on storage.objects;
create policy tms_trip_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'tms-trip-photos' and (public.tms_is_staff()
         or public.tms_is_my_order(nullif(split_part(name, '/', 1), '')::uuid)));

-- Audit
do $$
declare t text;
begin
  foreach t in array array['trip_expenses','trip_incidents','trip_confirmations'] loop
    execute format('drop trigger if exists trg_audit_%s_ins on public.%I', t, t);
    execute format('create trigger trg_audit_%s_ins after insert on public.%I for each row execute function public.audit_row()', t, t);
    execute format('drop trigger if exists trg_audit_%s_upd on public.%I', t, t);
    execute format('create trigger trg_audit_%s_upd after update on public.%I for each row
                    when (old.* is distinct from new.*) execute function public.audit_row()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 8. Quyền gọi hàm
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.tms_driver_my_orders(date, date)',
    'public.tms_driver_photo(uuid, public.trip_photo_kind, text, text, timestamptz, numeric, numeric, uuid)',
    'public.tms_driver_respond(uuid, boolean, text, timestamptz, text, uuid)',
    'public.tms_driver_checklist(uuid, jsonb, uuid[], timestamptz, numeric, numeric, text, uuid)',
    'public.tms_driver_start(uuid, numeric, uuid, timestamptz, numeric, numeric, numeric, text, uuid)',
    'public.tms_driver_checkin(uuid, uuid, timestamptz, numeric, numeric, numeric, text, uuid)',
    'public.tms_driver_handover_km(uuid, numeric, uuid, timestamptz, numeric, numeric, text, uuid)',
    'public.tms_driver_end(uuid, numeric, uuid, timestamptz, numeric, numeric, numeric, text, uuid)',
    'public.tms_driver_expense(uuid, public.expense_type, numeric, numeric, text, text, text, text, date, text, uuid[], text, timestamptz, uuid)',
    'public.tms_driver_expense_delete(uuid)',
    'public.tms_driver_incident(uuid, public.incident_type, text, boolean, uuid[], timestamptz, numeric, numeric, uuid)',
    'public.tms_confirm_trip(uuid, public.confirmation_method, text, text, uuid, uuid, timestamptz, boolean, smallint, text, timestamptz, numeric, numeric, uuid)',
    'public.tms_confirmation_review(uuid, boolean, text)', 'public.tms_confirmation_waive(uuid, text)',
    'public.tms_incident_handle(uuid, public.incident_status, text)', 'public.tms_distance_m(numeric, numeric, numeric, numeric)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.tms__my_crew(uuid)', 'public.tms__time_flag(uuid, timestamptz)',
    'public.tms__event(uuid, public.trip_event_type, timestamptz, numeric, numeric, numeric, text, jsonb, uuid, uuid, text)',
    'public.tms__trip_km(uuid, text, numeric, uuid, timestamptz)', 'public.tms_daily_job()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
