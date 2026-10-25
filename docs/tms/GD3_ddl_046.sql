-- =====================================================================
-- 046 — TMS GĐ3: TIẾP NHẬN YÊU CẦU & ĐIỀU VẬN (bước 1–3)
-- Thiết kế: docs/tms/GD3_dieu_van.md
--
-- Nội dung:
--   - trip_requests (+ lines, guests) : phiếu yêu cầu / đơn đặt xe; NHIỆM VỤ / DỊCH VỤ
--   - trip_orders (+ order_requests, stops) : lệnh điều xe — 1 xe / lệnh, nhiều điểm dừng,
--                                             1 lệnh phục vụ được nhiều yêu cầu (ghép chuyến)
--   - trip_assignments / trip_crew : gán xe + lái chính/lái phụ; CHẶN trùng lịch bằng
--                                    exclusion constraint (tstzrange + btree_gist)
--   - tms_access_logs : nhật ký xem danh tính đoàn khách
--   - RPC kiểm tra + gán / đổi giữa chừng / duyệt điều chéo đội / huỷ / đổi giờ / timeline
--   - tms_fleet_status: thêm "Đang chạy"
-- Bảo mật: RLS mọi bảng, REVOKE anon; ghi gán xe CHỈ qua RPC; đoàn khách CHỈ qua RPC (có log).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. ENUM + tham số
-- ---------------------------------------------------------------------
do $$ begin create type public.trip_kind as enum ('nhiem_vu','dich_vu');
exception when duplicate_object then null; end $$;
do $$ begin create type public.trip_request_status as enum ('moi','da_lap_lenh','hoan_thanh','huy','tu_choi');
exception when duplicate_object then null; end $$;
do $$ begin create type public.request_channel as enum ('cong_van','dien_thoai','email','truc_tiep','khac');
exception when duplicate_object then null; end $$;
do $$ begin create type public.trip_order_status as enum ('nhap','cho_gan','da_gan','da_nhan','dang_chay','hoan_thanh','huy');
exception when duplicate_object then null; end $$;
do $$ begin create type public.trip_stop_type as enum ('don','tra','dung');
exception when duplicate_object then null; end $$;
do $$ begin create type public.assignment_status as enum ('active','replaced','cancelled');
exception when duplicate_object then null; end $$;
do $$ begin create type public.crew_role as enum ('lai_chinh','lai_phu');
exception when duplicate_object then null; end $$;
do $$ begin create type public.cross_team_status as enum ('cho_duyet','da_duyet','tu_choi');
exception when duplicate_object then null; end $$;

insert into public.tms_settings (key, value, description) values
  ('max_drive_minutes_day',      '600',  'Thời gian lái tối đa / ngày (phút) — Luật TTATGT 2024 Đ.64 (cần kiểm tra hiệu lực) — vượt thì CHẶN'),
  ('warn_drive_minutes_day',     '480',  'Cảnh báo khi dự kiến lái quá N phút / ngày'),
  ('max_drive_minutes_week',     '2880', 'Thời gian lái tối đa / tuần (phút) — 48 giờ (cần kiểm tra hiệu lực) — vượt thì CHẶN'),
  ('max_continuous_minutes',     '240',  'Lái liên tục tối đa (phút) — chặng dài hơn mà không có lái phụ thì CẢNH BÁO'),
  ('min_rest_hours_between',     '8',    '[GIẢ ĐỊNH] Nghỉ tối thiểu giữa 2 lệnh của 1 lái xe (giờ) — ít hơn thì CẢNH BÁO')
on conflict (key) do nothing;

create sequence if not exists public.trip_request_code_seq;
create sequence if not exists public.trip_order_code_seq;

-- ---------------------------------------------------------------------
-- 2. PHIẾU YÊU CẦU
-- ---------------------------------------------------------------------
create table if not exists public.trip_requests (
  id               uuid primary key default uuid_generate_v4(),
  code             varchar(20) not null unique default
                     'YC-' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYY') || '-' ||
                     lpad(nextval('public.trip_request_code_seq')::text, 5, '0'),
  trip_kind        public.trip_kind not null,
  customer_id      uuid not null references public.customers(id),
  contract_id      uuid references public.service_contracts(id),
  mission_id       uuid references public.missions(id),
  request_channel  public.request_channel not null default 'dien_thoai',
  document_no      varchar(100),            -- số công văn / email đề nghị
  received_at      timestamptz not null default now(),
  requester_name   varchar(255),
  requester_phone  varchar(20),
  title            varchar(255) not null,   -- tên hiển thị: "Đón đoàn ĐSQ Nhật" (KHÔNG ghi danh tính nhạy cảm)
  pax_count        smallint not null check (pax_count > 0),
  start_at         timestamptz not null,
  end_at           timestamptz not null,
  service_level    varchar(100),            -- mức phục vụ: lễ tân cao cấp / tiêu chuẩn …
  itinerary_note   text,
  is_confidential  boolean not null default false,
  status           public.trip_request_status not null default 'moi',
  cancel_reason    text,
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) on delete set null,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.users(id) on delete set null,
  deleted_at       timestamptz,
  constraint ck_trip_requests_time check (end_at > start_at),
  constraint ck_trip_requests_kind check (
       (trip_kind = 'nhiem_vu' and mission_id is not null and contract_id is null)
    or (trip_kind = 'dich_vu' and mission_id is null))
);
create index if not exists idx_trip_requests_time on public.trip_requests(start_at) where deleted_at is null;
create index if not exists idx_trip_requests_customer on public.trip_requests(customer_id);

create table if not exists public.trip_request_lines (
  id               uuid primary key default uuid_generate_v4(),
  request_id       uuid not null references public.trip_requests(id) on delete cascade,
  vehicle_type_id  uuid not null references public.vehicle_types(id),
  quantity         smallint not null check (quantity between 1 and 50),
  note             text,
  unique (request_id, vehicle_type_id)
);

-- Danh tính đoàn khách — KHÔNG cấp quyền bảng; đọc/ghi qua RPC (có nhật ký)
create table if not exists public.trip_guests (
  id           uuid primary key default uuid_generate_v4(),
  request_id   uuid not null references public.trip_requests(id) on delete cascade,
  full_name    varchar(255) not null,
  title        varchar(255),       -- chức danh
  nationality  varchar(100),
  phone        varchar(30),
  is_head      boolean not null default false,   -- trưởng đoàn (người ký xác nhận GĐ4)
  note         text,
  created_at   timestamptz not null default now(),
  created_by   uuid references public.users(id) on delete set null
);
create unique index if not exists uq_trip_guests_head on public.trip_guests(request_id) where is_head;

create table if not exists public.tms_access_logs (
  id           uuid primary key default uuid_generate_v4(),
  user_id      uuid,
  action       varchar(50) not null,     -- view_guests / edit_guests
  object_type  varchar(50) not null,
  object_id    uuid,
  detail       jsonb,
  ip_address   text,
  created_at   timestamptz not null default now()
);
create index if not exists idx_tms_access_logs_time on public.tms_access_logs(created_at desc);

-- ---------------------------------------------------------------------
-- 3. LỆNH ĐIỀU XE
-- ---------------------------------------------------------------------
create table if not exists public.trip_orders (
  id                   uuid primary key default uuid_generate_v4(),
  code                 varchar(20) not null unique default
                         'LDX-' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYY') || '-' ||
                         lpad(nextval('public.trip_order_code_seq')::text, 5, '0'),
  vehicle_type_id      uuid not null references public.vehicle_types(id),   -- loại xe yêu cầu
  team_department_id   uuid references public.departments(id),              -- đội thực hiện
  is_outsourced        boolean not null default false,                      -- thuê xe ngoài
  pax_count            smallint not null check (pax_count >= 0),
  planned_start        timestamptz not null,
  planned_end          timestamptz not null,
  est_driving_minutes  integer check (est_driving_minutes >= 0),   -- tổng thời gian lái dự kiến
  max_leg_minutes      integer check (max_leg_minutes >= 0),       -- chặng lái liên tục dài nhất
  status               public.trip_order_status not null default 'nhap',
  note                 text,
  cancel_reason        text,
  sent_at              timestamptz,
  sent_by              uuid references public.users(id) on delete set null,
  created_at           timestamptz not null default now(),
  created_by           uuid references public.users(id) on delete set null,
  updated_at           timestamptz not null default now(),
  updated_by           uuid references public.users(id) on delete set null,
  deleted_at           timestamptz,
  constraint ck_trip_orders_time check (planned_end > planned_start),
  constraint ck_trip_orders_team check (is_outsourced or team_department_id is not null)
);
create index if not exists idx_trip_orders_time on public.trip_orders(planned_start) where deleted_at is null;
create index if not exists idx_trip_orders_status on public.trip_orders(status);

-- 1 lệnh phục vụ 1..n yêu cầu (ghép chuyến); 1 yêu cầu cần 1..n lệnh (nhiều xe)
create table if not exists public.trip_order_requests (
  order_id    uuid not null references public.trip_orders(id) on delete cascade,
  request_id  uuid not null references public.trip_requests(id),
  pax_count   smallint not null default 0 check (pax_count >= 0),
  primary key (order_id, request_id)
);
create index if not exists idx_order_requests_request on public.trip_order_requests(request_id);

create table if not exists public.trip_stops (
  id                    uuid primary key default uuid_generate_v4(),
  order_id              uuid not null references public.trip_orders(id) on delete cascade,
  seq                   smallint not null check (seq > 0),
  stop_type             public.trip_stop_type not null default 'dung',
  location_id           uuid references public.locations(id),
  address               text,
  planned_at            timestamptz,
  note                  text,
  added_after_dispatch  boolean not null default false,   -- phát sinh sau khi đã giao lệnh
  created_at            timestamptz not null default now(),
  created_by            uuid references public.users(id) on delete set null,
  unique (order_id, seq),
  check (location_id is not null or coalesce(trim(address), '') <> '')
);

-- ---------------------------------------------------------------------
-- 4. GÁN XE + LÁI XE (chỉ ghi qua RPC)
-- ---------------------------------------------------------------------
create table if not exists public.trip_assignments (
  id                uuid primary key default uuid_generate_v4(),
  order_id          uuid not null references public.trip_orders(id),
  vehicle_id        uuid not null references public.vehicles(id),
  period            tstzrange not null,
  status            public.assignment_status not null default 'active',
  outsource_price   numeric(18,0) check (outsource_price >= 0),   -- giá thuê thoả thuận (xe ngoài)
  note              text,
  end_reason        text,
  assigned_by       uuid references public.users(id) on delete set null,
  assigned_at       timestamptz not null default now(),
  ended_by          uuid references public.users(id) on delete set null,
  ended_at          timestamptz,
  constraint ck_assign_period check (not isempty(period) and lower(period) is not null and upper(period) is not null),
  constraint ex_vehicle_busy exclude using gist (vehicle_id with =, period with &&) where (status = 'active')
);
create index if not exists idx_assignments_order on public.trip_assignments(order_id);

create table if not exists public.trip_crew (
  id                    uuid primary key default uuid_generate_v4(),
  assignment_id         uuid not null references public.trip_assignments(id),
  driver_id             uuid not null references public.drivers(id),
  role                  public.crew_role not null default 'lai_chinh',
  period                tstzrange not null,
  status                public.assignment_status not null default 'active',
  cross_team            boolean not null default false,
  cross_team_status     public.cross_team_status,
  cross_team_decided_by uuid references public.users(id) on delete set null,
  cross_team_decided_at timestamptz,
  cross_team_note       text,
  created_at            timestamptz not null default now(),
  constraint ck_crew_cross check (cross_team or cross_team_status is null),
  constraint ex_driver_busy exclude using gist (driver_id with =, period with &&) where (status = 'active')
);
create unique index if not exists uq_crew_role_active on public.trip_crew(assignment_id, role) where status = 'active';
create index if not exists idx_crew_driver on public.trip_crew(driver_id);

-- ---------------------------------------------------------------------
-- 5. TRIGGER
-- ---------------------------------------------------------------------
-- 5a. Hợp đồng phải của đúng khách
create or replace function public.tms_trip_requests_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.contract_id is not null and not exists (
       select 1 from public.service_contracts where id = new.contract_id and customer_id = new.customer_id) then
    raise exception 'Hợp đồng không thuộc khách hàng đã chọn' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status
     and coalesce(current_setting('v75.tms_trip_rpc', true), '') <> '1' then
    raise exception 'Đổi trạng thái yêu cầu phải qua chức năng Huỷ / Từ chối' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
drop trigger if exists trg_trip_requests_guard on public.trip_requests;
create trigger trg_trip_requests_guard before insert or update on public.trip_requests
  for each row execute function public.tms_trip_requests_guard();

-- 5b. Lệnh: trạng thái chỉ đổi qua RPC; sau khi giao lệnh chỉ sửa ghi chú / thời gian lái dự kiến
create or replace function public.tms_trip_orders_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('v75.tms_trip_rpc', true), '') = '1' then return new; end if;
  if new.status is distinct from old.status then
    raise exception 'Đổi trạng thái lệnh phải qua chức năng Giao lệnh / Gán / Huỷ' using errcode = 'insufficient_privilege';
  end if;
  if old.status not in ('nhap','cho_gan') and (
       new.planned_start is distinct from old.planned_start or new.planned_end is distinct from old.planned_end
    or new.vehicle_type_id is distinct from old.vehicle_type_id or new.team_department_id is distinct from old.team_department_id
    or new.is_outsourced is distinct from old.is_outsourced or new.pax_count is distinct from old.pax_count) then
    raise exception 'Lệnh đã gán xe — đổi giờ dùng "Đổi thời gian", đổi xe/lái dùng "Đổi xe/lái"'
      using errcode = 'insufficient_privilege';
  end if;
  if old.status = 'cho_gan' and (new.team_department_id is distinct from old.team_department_id
       or new.is_outsourced is distinct from old.is_outsourced) then
    raise exception 'Lệnh đã giao cho đội — muốn đổi đội hãy huỷ và lập lệnh mới' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
drop trigger if exists trg_trip_orders_guard on public.trip_orders;
create trigger trg_trip_orders_guard before update on public.trip_orders
  for each row execute function public.tms_trip_orders_guard();

-- 5c. Gắn yêu cầu vào lệnh ⇒ yêu cầu "đã lập lệnh"
create or replace function public.tms_order_request_link()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.trip_requests where id = new.request_id and status in ('huy','tu_choi','hoan_thanh')) then
    raise exception 'Yêu cầu đã huỷ / từ chối / hoàn thành' using errcode = 'check_violation';
  end if;
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_requests set status = 'da_lap_lenh' where id = new.request_id and status = 'moi';
  perform set_config('v75.tms_trip_rpc', '', true);
  return new;
end $$;
drop trigger if exists trg_order_request_link on public.trip_order_requests;
create trigger trg_order_request_link after insert on public.trip_order_requests
  for each row execute function public.tms_order_request_link();

-- 5d. Điểm dừng: đánh dấu phát sinh; khoá khi lệnh đã xong / huỷ
create or replace function public.tms_trip_stops_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status public.trip_order_status; v_order uuid;
begin
  if tg_op = 'DELETE' then v_order := old.order_id; else v_order := new.order_id; end if;
  select status into v_status from public.trip_orders where id = v_order;
  if v_status in ('hoan_thanh','huy') then
    raise exception 'Lệnh đã hoàn thành / huỷ — không sửa lịch trình' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now(); new.created_by := auth.uid();
    new.added_after_dispatch := v_status <> 'nhap';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_trip_stops_guard on public.trip_stops;
create trigger trg_trip_stops_guard before insert or update or delete on public.trip_stops
  for each row execute function public.tms_trip_stops_guard();

do $$
declare t text;
begin
  foreach t in array array['trip_requests','trip_orders'] loop
    execute format('drop trigger if exists trg_%s_touch on public.%I', t, t);
    execute format('create trigger trg_%s_touch before insert or update on public.%I
                    for each row execute function public.tms_touch()', t, t);
  end loop;
  foreach t in array array['trip_requests','trip_orders','trip_assignments','trip_crew','trip_stops'] loop
    execute format('drop trigger if exists trg_audit_%s_ins on public.%I', t, t);
    execute format('create trigger trg_audit_%s_ins after insert on public.%I for each row execute function public.audit_row()', t, t);
    execute format('drop trigger if exists trg_audit_%s_upd on public.%I', t, t);
    execute format('create trigger trg_audit_%s_upd after update on public.%I for each row
                    when (old.* is distinct from new.*) execute function public.audit_row()', t, t);
    execute format('drop trigger if exists trg_audit_%s_del on public.%I', t, t);
    execute format('create trigger trg_audit_%s_del after delete on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 6. HÀM QUYỀN / TIỆN ÍCH
-- ---------------------------------------------------------------------
create or replace function public.tms_is_my_order(p_order uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.trip_crew c join public.trip_assignments a on a.id = c.assignment_id
     where a.order_id = p_order and c.driver_id = public.tms_current_driver_id()
       and c.status <> 'cancelled');
$$;

create or replace function public.tms_order_is_confidential(p_order uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trip_order_requests r join public.trip_requests q on q.id = r.request_id
                  where r.order_id = p_order and q.is_confidential);
$$;

-- Lịch trình lệnh bảo mật: KHKD, BGĐ, Đội xe, lái xe được gán; lệnh thường: mọi cán bộ TMS + lái được gán
create or replace function public.tms_can_view_itinerary(p_order uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tms_is_my_order(p_order)
      or (public.tms_is_staff() and (not public.tms_order_is_confidential(p_order)
          or public.tms_has_role('khkd') or public.tms_has_role('bgd') or public.tms_has_role('doi_xe')));
$$;

-- Ai được gán xe cho lệnh: Đội xe của đội thực hiện; lệnh thuê ngoài: KHKD hoặc Đội xe
create or replace function public.tms_can_dispatch(p_order uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trip_orders o where o.id = p_order and (
            public.tms_has_role('doi_xe', o.team_department_id)
         or (o.is_outsourced and (public.tms_has_role('khkd') or public.tms_has_role('doi_xe')))));
$$;

-- Tải lái: chia đều thời gian lái dự kiến của mỗi lệnh cho các ngày lệnh trải qua
create or replace function public.tms_driver_load(p_driver uuid, p_start timestamptz, p_end timestamptz,
                                                   p_add_minutes numeric, p_exclude_order uuid)
returns table (max_day_minutes numeric, max_day date, max_week_minutes numeric, min_rest_hours numeric, rest_with text)
language sql stable security definer set search_path = public as $$
  with mine as (
    select o.code, lower(c.period) s, upper(c.period) e, coalesce(o.est_driving_minutes, 0)::numeric m
      from public.trip_crew c
      join public.trip_assignments a on a.id = c.assignment_id
      join public.trip_orders o on o.id = a.order_id
     where c.driver_id = p_driver and c.status = 'active'
       and o.id is distinct from p_exclude_order and o.status <> 'huy'
  ), alls as (
    select code, s, e, m from mine
    union all select 'MOI', p_start, p_end, coalesce(p_add_minutes, 0)
  ), days as (
    select a.code, d::date as day,
           a.m / (((a.e - interval '1 second') at time zone 'Asia/Ho_Chi_Minh')::date
                  - (a.s at time zone 'Asia/Ho_Chi_Minh')::date + 1) as per_day
      from alls a,
           generate_series((a.s at time zone 'Asia/Ho_Chi_Minh')::date,
                           ((a.e - interval '1 second') at time zone 'Asia/Ho_Chi_Minh')::date, interval '1 day') d
  ), new_days as (select day from days where code = 'MOI'),
  per_day as (select day, sum(per_day) mins from days group by day),
  per_week as (select date_trunc('week', day)::date wk, sum(per_day) mins from days group by 1)
  select
    (select max(mins) from per_day where day in (select day from new_days)),
    (select day from per_day where day in (select day from new_days) order by mins desc limit 1),
    (select max(mins) from per_week where wk in (select date_trunc('week', day)::date from new_days)),
    (select round(min(g) / 3600.0, 1) from (
        select extract(epoch from greatest(p_start - e, s - p_end)) g from mine
         where e <= p_start or s >= p_end) x),
    (select code from mine where e <= p_start or s >= p_end
      order by extract(epoch from greatest(p_start - e, s - p_end)) limit 1);
$$;

-- ---------------------------------------------------------------------
-- 7. KIỂM TRA GÁN (không ghi gì) — UI gọi để hiện trước khi bấm Gán
-- ---------------------------------------------------------------------
create or replace function public.tms_check_assignment(
  p_order uuid, p_vehicle uuid, p_driver uuid, p_co_driver uuid default null,
  p_start timestamptz default null, p_end timestamptz default null, p_exclude_assignment uuid default null)
returns table (ok boolean, blocks text[], warnings text[])
language plpgsql stable security definer set search_path = public as $$
declare
  o        public.trip_orders;
  v        public.vehicles;
  vt       public.vehicle_types;
  v_start  timestamptz;
  v_end    timestamptz;
  b        text[] := '{}';
  w        text[] := '{}';
  r        record;
  d        public.drivers;
  v_drv    uuid;
  v_seats  int;
  v_label  text;
  ld       record;
  v_maxday numeric := public.tms_setting_num('max_drive_minutes_day', 600);
  v_warnday numeric := public.tms_setting_num('warn_drive_minutes_day', 480);
  v_maxwk  numeric := public.tms_setting_num('max_drive_minutes_week', 2880);
  v_cont   numeric := public.tms_setting_num('max_continuous_minutes', 240);
  v_rest   numeric := public.tms_setting_num('min_rest_hours_between', 8);
begin
  if not public.tms_is_staff() then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  select * into o from public.trip_orders where id = p_order and deleted_at is null;
  if not found then return query select false, array['Không tìm thấy lệnh'], '{}'::text[]; return; end if;
  v_start := coalesce(p_start, o.planned_start);
  v_end   := coalesce(p_end, o.planned_end);

  -- Xe
  select * into v from public.vehicles where id = p_vehicle and deleted_at is null;
  if not found then return query select false, array['Không tìm thấy xe'], '{}'::text[]; return; end if;
  select * into vt from public.vehicle_types where id = v.vehicle_type_id;
  select c.blocks, c.warnings into r from public.tms_vehicle_can_assign(p_vehicle, v_start, v_end) c;
  b := b || r.blocks; w := w || r.warnings;
  for r in
    select o2.code, lower(a.period) s, upper(a.period) e from public.trip_assignments a join public.trip_orders o2 on o2.id = a.order_id
     where a.vehicle_id = p_vehicle and a.status = 'active' and a.period && tstzrange(v_start, v_end)
       and a.id is distinct from p_exclude_assignment and a.order_id <> p_order
  loop
    b := b || format('Xe đã có lệnh %s (%s – %s)', r.code,
      to_char(r.s at time zone 'Asia/Ho_Chi_Minh', 'DD/MM HH24:MI'), to_char(r.e at time zone 'Asia/Ho_Chi_Minh', 'DD/MM HH24:MI'));
  end loop;
  v_seats := coalesce(v.seat_count, vt.seat_count) - 1 - case when p_co_driver is not null then 1 else 0 end;
  if o.pax_count > v_seats then
    b := b || format('Xe chỉ chở được %s khách, lệnh có %s khách', v_seats, o.pax_count);
  end if;
  if vt.seat_count < (select seat_count from public.vehicle_types where id = o.vehicle_type_id) then
    w := w || ('Xe nhỏ hơn loại yêu cầu (' || (select name from public.vehicle_types where id = o.vehicle_type_id) || ')');
  end if;
  if o.is_outsourced and v.ownership = 'v75' then w := w || 'Lệnh thuê ngoài nhưng chọn xe V75'::text; end if;
  if not o.is_outsourced and v.ownership = 'thue_ngoai' then w := w || 'Dùng xe thuê ngoài cho lệnh của đội'::text; end if;
  if o.max_leg_minutes is not null and o.max_leg_minutes > v_cont and p_co_driver is null then
    w := w || format('Chặng lái liên tục %s phút > %s phút — cần lái phụ hoặc bố trí nghỉ', o.max_leg_minutes, v_cont);
  end if;
  if o.est_driving_minutes is null then w := w || 'Chưa nhập thời gian lái dự kiến — chưa kiểm được giờ lái'::text; end if;

  -- Lái xe
  foreach v_drv in array array_remove(array[p_driver, p_co_driver], null) loop
    select * into d from public.drivers where id = v_drv and deleted_at is null;
    if not found then b := b || 'Không tìm thấy lái xe'::text; continue; end if;
    v_label := d.full_name || case when v_drv = p_co_driver then ' (lái phụ)' else '' end;
    if p_co_driver is not null and p_driver = p_co_driver then b := b || 'Lái chính và lái phụ trùng nhau'::text; exit; end if;
    for r in select * from public.tms_driver_can_drive(v_drv, v.vehicle_type_id, (v_end at time zone 'Asia/Ho_Chi_Minh')::date) loop
      if not r.ok then b := b || (v_label || ': ' || r.reason); end if;
    end loop;
    for r in
      select o2.code, lower(c.period) s, upper(c.period) e
        from public.trip_crew c join public.trip_assignments a on a.id = c.assignment_id join public.trip_orders o2 on o2.id = a.order_id
       where c.driver_id = v_drv and c.status = 'active' and c.period && tstzrange(v_start, v_end)
         and c.assignment_id is distinct from p_exclude_assignment and a.order_id <> p_order
    loop
      b := b || format('%s đã có lệnh %s (%s – %s)', v_label, r.code,
        to_char(r.s at time zone 'Asia/Ho_Chi_Minh', 'DD/MM HH24:MI'), to_char(r.e at time zone 'Asia/Ho_Chi_Minh', 'DD/MM HH24:MI'));
    end loop;
    if d.employee_id is not null then
      for r in
        select from_date, to_date, status from public.leave_requests
         where employee_id = d.employee_id and status in ('approved','pending')
           and from_date <= (v_end at time zone 'Asia/Ho_Chi_Minh')::date
           and to_date >= (v_start at time zone 'Asia/Ho_Chi_Minh')::date
      loop
        if r.status = 'approved' then
          b := b || format('%s nghỉ phép %s – %s', v_label, to_char(r.from_date, 'DD/MM'), to_char(r.to_date, 'DD/MM'));
        else
          w := w || format('%s có đơn nghỉ chờ duyệt %s – %s', v_label, to_char(r.from_date, 'DD/MM'), to_char(r.to_date, 'DD/MM'));
        end if;
      end loop;
    end if;
    select * into ld from public.tms_driver_load(v_drv, v_start, v_end,
      case when v_drv = p_driver or p_co_driver is null then o.est_driving_minutes
           else o.est_driving_minutes / 2.0 end, p_order);
    if ld.max_day_minutes > v_maxday then
      b := b || format('%s: dự kiến lái %s giờ ngày %s (> %s giờ)', v_label, round(ld.max_day_minutes / 60, 1), to_char(ld.max_day, 'DD/MM'), round(v_maxday / 60, 1));
    elsif ld.max_day_minutes > v_warnday then
      w := w || format('%s: dự kiến lái %s giờ ngày %s', v_label, round(ld.max_day_minutes / 60, 1), to_char(ld.max_day, 'DD/MM'));
    end if;
    if ld.max_week_minutes > v_maxwk then
      b := b || format('%s: dự kiến lái %s giờ trong tuần (> %s giờ)', v_label, round(ld.max_week_minutes / 60, 1), round(v_maxwk / 60, 1));
    end if;
    if ld.min_rest_hours is not null and ld.min_rest_hours < v_rest then
      w := w || format('%s: chỉ nghỉ %s giờ trước/sau lệnh %s', v_label, ld.min_rest_hours, ld.rest_with);
    end if;
    if d.source = 'nha_xe' and v.ownership = 'thue_ngoai' and d.vendor_id <> v.vendor_id then
      w := w || (v_label || ': lái của nhà xe khác với xe');
    end if;
    if d.source = 'v75' and not o.is_outsourced and d.team_department_id is distinct from o.team_department_id then
      w := w || format('%s thuộc %s — điều chéo đội, cần đội gốc duyệt', v_label,
        coalesce((select name from public.departments where id = d.team_department_id), '?'));
    end if;
  end loop;

  return query select cardinality(b) = 0, b, w;
end $$;

-- ---------------------------------------------------------------------
-- 8. RPC NGHIỆP VỤ
-- ---------------------------------------------------------------------
-- 8a. KHKD giao lệnh cho đội (nhap → cho_gan)
create or replace function public.tms_order_send(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.trip_orders;
begin
  if not public.tms_has_role('khkd') then raise exception 'Chỉ KHKD giao lệnh' using errcode = 'insufficient_privilege'; end if;
  select * into o from public.trip_orders where id = p_order and deleted_at is null for update;
  if not found or o.status <> 'nhap' then raise exception 'Chỉ giao được lệnh đang soạn'; end if;
  if not exists (select 1 from public.trip_order_requests where order_id = p_order) then
    raise exception 'Lệnh chưa gắn phiếu yêu cầu';
  end if;
  if not exists (select 1 from public.trip_stops where order_id = p_order) then
    raise exception 'Lệnh chưa có điểm đón / trả';
  end if;
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set status = 'cho_gan', sent_at = now(), sent_by = auth.uid() where id = p_order;
  perform set_config('v75.tms_trip_rpc', '', true);
end $$;

-- Nội bộ: tạo assignment + crew cho khoảng thời gian; trả id assignment
create or replace function public.tms__insert_assignment(o public.trip_orders, p_vehicle uuid, p_driver uuid, p_co_driver uuid,
  p_from timestamptz, p_to timestamptz, p_price numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_drv uuid; d public.drivers; v_cross boolean;
  v_need_ok boolean := coalesce((select (value #>> '{}')::boolean from public.tms_settings where key = 'cross_team_requires_approval'), true);
begin
  insert into public.trip_assignments (order_id, vehicle_id, period, outsource_price, note, assigned_by)
  values (o.id, p_vehicle, tstzrange(p_from, p_to, '[)'), p_price, p_note, auth.uid())
  returning id into v_id;
  foreach v_drv in array array_remove(array[p_driver, p_co_driver], null) loop
    select * into d from public.drivers where id = v_drv;
    v_cross := d.source = 'v75' and not o.is_outsourced and d.team_department_id is distinct from o.team_department_id;
    insert into public.trip_crew (assignment_id, driver_id, role, period, cross_team, cross_team_status)
    values (v_id, v_drv, case when v_drv = p_driver then 'lai_chinh' else 'lai_phu' end::public.crew_role,
            tstzrange(p_from, p_to, '[)'), v_cross,
            case when v_cross then (case when v_need_ok then 'cho_duyet' else 'da_duyet' end)::public.cross_team_status end);
  end loop;
  return v_id;
exception
  when exclusion_violation then
    raise exception 'Trùng lịch: xe hoặc lái xe vừa được gán cho lệnh khác — tải lại và chọn lại' using errcode = 'exclusion_violation';
end $$;

create or replace function public.tms__refresh_order_status(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_status public.trip_order_status; v_has boolean; v_pending boolean;
begin
  select status into v_status from public.trip_orders where id = p_order;
  select exists (select 1 from public.trip_assignments where order_id = p_order and status = 'active') into v_has;
  select exists (select 1 from public.trip_crew c join public.trip_assignments a on a.id = c.assignment_id
                  where a.order_id = p_order and a.status = 'active' and c.status = 'active'
                    and c.cross_team_status = 'cho_duyet') into v_pending;
  perform set_config('v75.tms_trip_rpc', '1', true);
  if v_status in ('cho_gan','da_gan') then
    update public.trip_orders set status = case when v_has and not v_pending then 'da_gan' else 'cho_gan' end::public.trip_order_status
     where id = p_order;
  end if;
  perform set_config('v75.tms_trip_rpc', '', true);
end $$;

-- 8b. Gán xe + lái (cho_gan → da_gan, hoặc giữ cho_gan nếu chờ duyệt điều chéo)
create or replace function public.tms_assign(p_order uuid, p_vehicle uuid, p_driver uuid, p_co_driver uuid default null,
  p_outsource_price numeric default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare o public.trip_orders; c record; v_id uuid;
begin
  if not public.tms_can_dispatch(p_order) then
    raise exception 'Bạn không phải điều độ của đội thực hiện lệnh này' using errcode = 'insufficient_privilege';
  end if;
  select * into o from public.trip_orders where id = p_order and deleted_at is null for update;
  if o.status <> 'cho_gan' then raise exception 'Chỉ gán được lệnh đang chờ gán'; end if;
  if exists (select 1 from public.trip_assignments where order_id = p_order and status = 'active') then
    raise exception 'Lệnh đã có xe — dùng "Đổi xe/lái"';
  end if;
  select * into c from public.tms_check_assignment(p_order, p_vehicle, p_driver, p_co_driver);
  if not c.ok then raise exception 'Không gán được: %', array_to_string(c.blocks, '; ') using errcode = 'check_violation'; end if;
  v_id := public.tms__insert_assignment(o, p_vehicle, p_driver, p_co_driver, o.planned_start, o.planned_end, p_outsource_price, p_note);
  perform public.tms__refresh_order_status(p_order);
  return v_id;
end $$;

-- 8c. Đổi xe / đổi lái giữa chừng (từ thời điểm p_at; trước giờ chạy = thay toàn bộ)
create or replace function public.tms_reassign(p_order uuid, p_at timestamptz, p_vehicle uuid, p_driver uuid,
  p_co_driver uuid default null, p_reason text default null, p_outsource_price numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare o public.trip_orders; a public.trip_assignments; c record; v_from timestamptz; v_id uuid;
begin
  if not public.tms_can_dispatch(p_order) then
    raise exception 'Bạn không phải điều độ của đội thực hiện lệnh này' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Phải nhập lý do đổi xe / lái'; end if;
  select * into o from public.trip_orders where id = p_order and deleted_at is null for update;
  if o.status not in ('cho_gan','da_gan','da_nhan','dang_chay') then raise exception 'Lệnh ở trạng thái không đổi được'; end if;
  select * into a from public.trip_assignments where order_id = p_order and status = 'active';
  if not found then raise exception 'Lệnh chưa có xe — dùng "Gán"'; end if;
  v_from := greatest(coalesce(p_at, now()), o.planned_start);
  if v_from >= o.planned_end then raise exception 'Thời điểm đổi phải trước giờ kết thúc lệnh'; end if;
  select * into c from public.tms_check_assignment(p_order, p_vehicle, p_driver, p_co_driver, v_from, o.planned_end, a.id);
  if not c.ok then raise exception 'Không đổi được: %', array_to_string(c.blocks, '; ') using errcode = 'check_violation'; end if;

  if v_from <= lower(a.period) then
    update public.trip_assignments set status = 'cancelled', end_reason = p_reason, ended_by = auth.uid(), ended_at = now() where id = a.id;
    update public.trip_crew set status = 'cancelled' where assignment_id = a.id and status = 'active';
  else
    update public.trip_assignments set status = 'replaced', period = tstzrange(lower(period), v_from, '[)'),
           end_reason = p_reason, ended_by = auth.uid(), ended_at = now() where id = a.id;
    update public.trip_crew set status = 'replaced', period = tstzrange(lower(period), v_from, '[)')
     where assignment_id = a.id and status = 'active';
  end if;
  v_id := public.tms__insert_assignment(o, p_vehicle, p_driver, p_co_driver, v_from, o.planned_end,
                                        coalesce(p_outsource_price, a.outsource_price), p_reason);
  perform public.tms__refresh_order_status(p_order);
  return v_id;
end $$;

-- 8d. Đội gốc duyệt / từ chối điều chéo đội
create or replace function public.tms_cross_team_decide(p_crew uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.trip_crew; d public.drivers; v_order uuid;
begin
  select * into c from public.trip_crew where id = p_crew for update;
  if not found or c.cross_team_status is distinct from 'cho_duyet' or c.status <> 'active' then
    raise exception 'Không có yêu cầu điều chéo đang chờ';
  end if;
  select * into d from public.drivers where id = c.driver_id;
  if not public.tms_has_role('doi_xe', d.team_department_id) then
    raise exception 'Chỉ đội gốc của lái xe được duyệt' using errcode = 'insufficient_privilege';
  end if;
  select order_id into v_order from public.trip_assignments where id = c.assignment_id;
  update public.trip_crew set cross_team_status = case when p_approve then 'da_duyet' else 'tu_choi' end::public.cross_team_status,
         cross_team_decided_by = auth.uid(), cross_team_decided_at = now(), cross_team_note = p_note,
         status = case when p_approve then status else 'cancelled' end::public.assignment_status
   where id = p_crew;
  if not p_approve and c.role = 'lai_chinh' then
    update public.trip_assignments set status = 'cancelled', end_reason = 'Đội gốc từ chối điều chéo lái chính', ended_at = now()
     where id = c.assignment_id;
    update public.trip_crew set status = 'cancelled' where assignment_id = c.assignment_id and status = 'active';
  end if;
  perform public.tms__refresh_order_status(v_order);
end $$;

-- 8e. Đổi thời gian lệnh (phát sinh, đến sớm/muộn) — kéo theo xe + lái; trùng lịch thì báo
create or replace function public.tms_order_set_period(p_order uuid, p_start timestamptz, p_end timestamptz, p_reason text)
returns text[] language plpgsql security definer set search_path = public as $$
declare o public.trip_orders; a public.trip_assignments; c record; v_crew record; v_warn text[] := '{}';
begin
  select * into o from public.trip_orders where id = p_order and deleted_at is null for update;
  if not found then raise exception 'Không tìm thấy lệnh'; end if;
  if not (public.tms_has_role('khkd') or public.tms_can_dispatch(p_order)) then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  if o.status in ('hoan_thanh','huy') then raise exception 'Lệnh đã hoàn thành / huỷ'; end if;
  if o.status = 'dang_chay' and p_start <> o.planned_start then raise exception 'Chuyến đang chạy — chỉ đổi được giờ kết thúc'; end if;
  if p_end <= p_start then raise exception 'Giờ kết thúc phải sau giờ bắt đầu'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Phải nhập lý do'; end if;
  select * into a from public.trip_assignments where order_id = p_order and status = 'active';
  if found then
    for v_crew in select driver_id, role from public.trip_crew where assignment_id = a.id and status = 'active' and role = 'lai_chinh' loop
      select * into c from public.tms_check_assignment(p_order, a.vehicle_id, v_crew.driver_id,
        (select driver_id from public.trip_crew where assignment_id = a.id and status = 'active' and role = 'lai_phu'),
        greatest(p_start, lower(a.period)), p_end, a.id);
      if not c.ok then raise exception 'Không đổi được giờ: %', array_to_string(c.blocks, '; ') using errcode = 'check_violation'; end if;
      v_warn := c.warnings;
    end loop;
  end if;
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set planned_start = p_start, planned_end = p_end,
         note = concat_ws(E'\n', note, format('[%s] Đổi giờ: %s', to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'DD/MM HH24:MI'), p_reason))
   where id = p_order;
  perform set_config('v75.tms_trip_rpc', '', true);
  if a.id is not null then
    update public.trip_assignments set period = tstzrange(greatest(p_start, lower(period)), p_end, '[)')
     where id = a.id and greatest(p_start, lower(period)) < p_end;
    update public.trip_crew set period = tstzrange(greatest(p_start, lower(period)), p_end, '[)')
     where assignment_id = a.id and status = 'active';
  end if;
  return v_warn;
exception
  when exclusion_violation then
    raise exception 'Trùng lịch với lệnh khác của xe / lái xe' using errcode = 'exclusion_violation';
end $$;

-- 8f. Huỷ lệnh
create or replace function public.tms_order_cancel(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.trip_orders;
begin
  if not (public.tms_has_role('khkd') or public.tms_has_role('bgd')) then
    raise exception 'Chỉ KHKD / BGĐ huỷ lệnh' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Phải nhập lý do huỷ'; end if;
  select * into o from public.trip_orders where id = p_order and deleted_at is null for update;
  if o.status in ('hoan_thanh','huy') then raise exception 'Lệnh đã hoàn thành / huỷ'; end if;
  if o.status = 'dang_chay' then raise exception 'Chuyến đang chạy — dùng "Đổi thời gian" để kết thúc sớm'; end if;
  update public.trip_crew set status = 'cancelled' where status = 'active'
     and assignment_id in (select id from public.trip_assignments where order_id = p_order);
  update public.trip_assignments set status = 'cancelled', end_reason = p_reason, ended_by = auth.uid(), ended_at = now()
   where order_id = p_order and status = 'active';
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set status = 'huy', cancel_reason = p_reason where id = p_order;
  perform set_config('v75.tms_trip_rpc', '', true);
end $$;

-- 8g. Huỷ / từ chối yêu cầu — huỷ luôn lệnh chỉ phục vụ yêu cầu này; lệnh ghép thì gỡ yêu cầu ra
create or replace function public.tms_request_cancel(p_request uuid, p_reason text, p_reject boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not public.tms_has_role('khkd') then raise exception 'Chỉ KHKD' using errcode = 'insufficient_privilege'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Phải nhập lý do'; end if;
  for r in select order_id from public.trip_order_requests where request_id = p_request loop
    if (select count(*) from public.trip_order_requests where order_id = r.order_id) = 1 then
      if (select status from public.trip_orders where id = r.order_id) not in ('hoan_thanh','huy') then
        perform public.tms_order_cancel(r.order_id, 'Huỷ theo yêu cầu: ' || p_reason);
      end if;
    else
      delete from public.trip_order_requests where order_id = r.order_id and request_id = p_request;
    end if;
  end loop;
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_requests set status = case when p_reject then 'tu_choi' else 'huy' end::public.trip_request_status,
         cancel_reason = p_reason where id = p_request and status in ('moi','da_lap_lenh');
  if not found then raise exception 'Yêu cầu không ở trạng thái huỷ được'; end if;
  perform set_config('v75.tms_trip_rpc', '', true);
end $$;

-- 8h. Danh tính đoàn khách — đọc (KHKD, BGĐ; mỗi lần xem ghi nhật ký)
create or replace function public.tms_guest_list(p_request uuid)
returns setof public.trip_guests language plpgsql security definer set search_path = public as $$
begin
  if not (public.tms_has_role('khkd') or public.tms_has_role('bgd')) then
    raise exception 'Không có quyền xem danh tính đoàn khách' using errcode = 'insufficient_privilege';
  end if;
  insert into public.tms_access_logs (user_id, action, object_type, object_id, ip_address)
  values (auth.uid(), 'view_guests', 'trip_requests', p_request,
          nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip');
  return query select * from public.trip_guests where request_id = p_request order by is_head desc, full_name;
end $$;

-- 8i. Ghi danh sách đoàn (thay toàn bộ) — KHKD; ghi nhật ký
create or replace function public.tms_guest_save(p_request uuid, p_guests jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  if not public.tms_has_role('khkd') then raise exception 'Chỉ KHKD' using errcode = 'insufficient_privilege'; end if;
  if (select count(*) from jsonb_array_elements(p_guests) g where (g ->> 'is_head')::boolean) > 1 then
    raise exception 'Chỉ 1 trưởng đoàn';
  end if;
  delete from public.trip_guests where request_id = p_request;
  insert into public.trip_guests (request_id, full_name, title, nationality, phone, is_head, note, created_by)
  select p_request, trim(g ->> 'full_name'), g ->> 'title', g ->> 'nationality', g ->> 'phone',
         coalesce((g ->> 'is_head')::boolean, false), g ->> 'note', auth.uid()
    from jsonb_array_elements(p_guests) g where coalesce(trim(g ->> 'full_name'), '') <> '';
  get diagnostics v_n = row_count;
  insert into public.tms_access_logs (user_id, action, object_type, object_id, detail)
  values (auth.uid(), 'edit_guests', 'trip_requests', p_request, jsonb_build_object('count', v_n));
  return v_n;
end $$;

-- 8j. Timeline xe × ngày (che tên đoàn bảo mật với người không được xem)
create or replace function public.tms_timeline(p_from date, p_to date)
returns table (vehicle_id uuid, assignment_id uuid, order_id uuid, order_code text, order_status public.trip_order_status,
               trip_kind text, title text, start_at timestamptz, end_at timestamptz, drivers text,
               team_department_id uuid, pending_cross boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tms_is_staff() then raise exception 'Không có quyền' using errcode = 'insufficient_privilege'; end if;
  return query
  with rng as (select tstzrange((p_from::timestamp) at time zone 'Asia/Ho_Chi_Minh',
                                ((p_to + 1)::timestamp) at time zone 'Asia/Ho_Chi_Minh', '[)') r)
  select a.vehicle_id, a.id, o.id, o.code::text, o.status,
         (select string_agg(distinct q.trip_kind::text, ',') from public.trip_order_requests x join public.trip_requests q on q.id = x.request_id where x.order_id = o.id),
         case when public.tms_can_view_itinerary(o.id)
              then (select string_agg(q.title, ' + ') from public.trip_order_requests x join public.trip_requests q on q.id = x.request_id where x.order_id = o.id)
              else 'Đoàn (bảo mật)' end,
         lower(a.period), upper(a.period),
         (select string_agg(d.full_name || case when c.role = 'lai_phu' then ' (phụ)' else '' end, ', ')
            from public.trip_crew c join public.drivers d on d.id = c.driver_id where c.assignment_id = a.id and c.status <> 'cancelled'),
         o.team_department_id,
         exists (select 1 from public.trip_crew c where c.assignment_id = a.id and c.status = 'active' and c.cross_team_status = 'cho_duyet')
    from public.trip_assignments a join public.trip_orders o on o.id = a.order_id, rng
   where a.status in ('active','replaced') and a.period && rng.r and o.deleted_at is null
  union all
  select null, null, o.id, o.code::text, o.status,
         (select string_agg(distinct q.trip_kind::text, ',') from public.trip_order_requests x join public.trip_requests q on q.id = x.request_id where x.order_id = o.id),
         case when public.tms_can_view_itinerary(o.id)
              then (select string_agg(q.title, ' + ') from public.trip_order_requests x join public.trip_requests q on q.id = x.request_id where x.order_id = o.id)
              else 'Đoàn (bảo mật)' end,
         o.planned_start, o.planned_end, null, o.team_department_id, false
    from public.trip_orders o, rng
   where o.status in ('nhap','cho_gan') and o.deleted_at is null and tstzrange(o.planned_start, o.planned_end) && rng.r
     and not exists (select 1 from public.trip_assignments a where a.order_id = o.id and a.status = 'active');
end $$;

-- 8k. Trạng thái đội xe: thêm "Đang chạy" (thay bản 044)
create or replace function public.tms_fleet_status()
returns table (vehicle_id uuid, availability text, current_km numeric, blocks text[], warnings text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tms_is_staff() then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  return query
  select v.id,
         case when v.status <> 'dang_su_dung' then 'ngung'
              when v.tech_status <> 'san_sang' then v.tech_status::text
              when exists (select 1 from public.tms_vehicle_doc_expiry(v.id, 'dang_kiem') d
                            where d.expiry < public.tms_today()) then 'cho_dang_kiem'
              when not c.ok then 'bi_chan'
              when exists (select 1 from public.trip_assignments a join public.trip_orders o on o.id = a.order_id
                            where a.vehicle_id = v.id and a.status = 'active' and a.period @> now()
                              and o.status in ('da_gan','da_nhan','dang_chay')) then 'dang_chay'
              else 'san_sang' end,
         public.tms_vehicle_current_km(v.id), c.blocks, c.warnings
    from public.vehicles v
    cross join lateral public.tms_vehicle_can_assign(v.id, now(), now()) c
   where v.deleted_at is null;
end $$;

-- ---------------------------------------------------------------------
-- 9. RLS
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['trip_requests','trip_request_lines','trip_guests','tms_access_logs','trip_orders',
                           'trip_order_requests','trip_stops','trip_assignments','trip_crew'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select, insert, update on public.trip_requests, public.trip_orders to authenticated;
grant select, insert, update, delete on public.trip_request_lines, public.trip_order_requests, public.trip_stops to authenticated;
grant select on public.trip_assignments, public.trip_crew, public.tms_access_logs to authenticated;
grant usage on sequence public.trip_request_code_seq, public.trip_order_code_seq to authenticated;
-- trip_guests: KHÔNG cấp gì — chỉ qua tms_guest_list / tms_guest_save

drop policy if exists treq_read on public.trip_requests;
create policy treq_read on public.trip_requests for select to authenticated using (public.tms_is_staff());
drop policy if exists treq_write on public.trip_requests;
create policy treq_write on public.trip_requests for all to authenticated
  using (public.tms_has_role('khkd')) with check (public.tms_has_role('khkd'));

drop policy if exists treql_read on public.trip_request_lines;
create policy treql_read on public.trip_request_lines for select to authenticated using (public.tms_is_staff());
drop policy if exists treql_write on public.trip_request_lines;
create policy treql_write on public.trip_request_lines for all to authenticated
  using (public.tms_has_role('khkd')) with check (public.tms_has_role('khkd'));

drop policy if exists tord_read on public.trip_orders;
create policy tord_read on public.trip_orders for select to authenticated
  using (public.tms_is_staff() or public.tms_is_my_order(id));
drop policy if exists tord_insert on public.trip_orders;
create policy tord_insert on public.trip_orders for insert to authenticated
  with check (public.tms_has_role('khkd') and status = 'nhap');
drop policy if exists tord_update on public.trip_orders;
create policy tord_update on public.trip_orders for update to authenticated
  using (public.tms_has_role('khkd') or public.tms_can_dispatch(id))
  with check (public.tms_has_role('khkd') or public.tms_can_dispatch(id));

drop policy if exists tordreq_read on public.trip_order_requests;
create policy tordreq_read on public.trip_order_requests for select to authenticated
  using (public.tms_is_staff() or public.tms_is_my_order(order_id));
drop policy if exists tordreq_write on public.trip_order_requests;
create policy tordreq_write on public.trip_order_requests for all to authenticated
  using (public.tms_has_role('khkd')) with check (public.tms_has_role('khkd'));

drop policy if exists tstop_read on public.trip_stops;
create policy tstop_read on public.trip_stops for select to authenticated using (public.tms_can_view_itinerary(order_id));
drop policy if exists tstop_write on public.trip_stops;
create policy tstop_write on public.trip_stops for all to authenticated
  using (public.tms_has_role('khkd') or public.tms_can_dispatch(order_id))
  with check (public.tms_has_role('khkd') or public.tms_can_dispatch(order_id));

drop policy if exists tassign_read on public.trip_assignments;
create policy tassign_read on public.trip_assignments for select to authenticated
  using (public.tms_is_staff() or public.tms_is_my_order(order_id));
drop policy if exists tcrew_read on public.trip_crew;
create policy tcrew_read on public.trip_crew for select to authenticated
  using (public.tms_is_staff() or driver_id = public.tms_current_driver_id());

drop policy if exists taccess_read on public.tms_access_logs;
create policy taccess_read on public.tms_access_logs for select to authenticated
  using (public.tms_has_role('bgd') or public.tms_has_role('tchc'));

-- ---------------------------------------------------------------------
-- 10. Quyền gọi hàm
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.tms_is_my_order(uuid)', 'public.tms_order_is_confidential(uuid)', 'public.tms_can_view_itinerary(uuid)',
    'public.tms_can_dispatch(uuid)',
    'public.tms_check_assignment(uuid, uuid, uuid, uuid, timestamptz, timestamptz, uuid)',
    'public.tms_order_send(uuid)', 'public.tms_assign(uuid, uuid, uuid, uuid, numeric, text)',
    'public.tms_reassign(uuid, timestamptz, uuid, uuid, uuid, text, numeric)',
    'public.tms_cross_team_decide(uuid, boolean, text)', 'public.tms_order_set_period(uuid, timestamptz, timestamptz, text)',
    'public.tms_order_cancel(uuid, text)', 'public.tms_request_cancel(uuid, text, boolean)',
    'public.tms_guest_list(uuid)', 'public.tms_guest_save(uuid, jsonb)', 'public.tms_timeline(date, date)',
    'public.tms_fleet_status()']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.tms_driver_load(uuid, timestamptz, timestamptz, numeric, uuid)',
    'public.tms__insert_assignment(public.trip_orders, uuid, uuid, uuid, timestamptz, timestamptz, numeric, text)',
    'public.tms__refresh_order_status(uuid)', 'public.tms_trip_requests_guard()', 'public.tms_trip_orders_guard()',
    'public.tms_order_request_link()', 'public.tms_trip_stops_guard()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
