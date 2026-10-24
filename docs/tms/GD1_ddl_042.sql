-- =====================================================================
-- 042 — TMS GĐ1: DANH MỤC NỀN (bản thiết kế — ĐÃ ÁP thành supabase/migrations/042_tms_master_data.sql)
-- =====================================================================
-- Ca làm sẽ chép file này sang supabase/migrations/042_tms_master_data.sql.
-- Thiết kế: docs/tms/GD1_danh_muc_nen.md
--
-- Nội dung:
--   - Cờ đội xe trên departments (không tạo bảng đội mới)
--   - Phân quyền TMS: tms_user_roles + hàm tms_has_role / tms_is_staff
--   - Tham số: tms_settings
--   - Khách hàng, nhiệm vụ/dự toán, hợp đồng, bảng giá theo phiên bản
--   - Địa điểm, tuyến, điểm dừng, trạm thu phí, phí theo nhóm xe
--   - Hạng bằng (Luật 2024 + hạng cũ) + bảng "bằng nào lái được hạng nào"
--   - Loại xe, nhà xe, xe (V75 + thuê ngoài), lái xe (V75 + nhà xe)
--   - RPC: kích hoạt/lưu trữ bảng giá, đổi đội xe, kiểm tra lái được loại xe
-- Bảo mật: mọi bảng bật RLS, REVOKE anon; RPC không cấp cho anon/public.
-- Không DELETE cứng: xoá mềm bằng deleted_at.
-- =====================================================================

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------
-- 1. ENUM
-- ---------------------------------------------------------------------
do $$ begin
  create type public.tms_role as enum ('khkd','doi_xe','bdsc','kttc','tchc','bgd');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.customer_type as enum
    ('co_quan_bo','co_quan_nha_nuoc','co_quan_dai_dien_nn','to_chuc_quoc_te',
     'doanh_nghiep','ca_nhan','khac');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.customer_status as enum ('active','inactive');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.mission_status as enum ('draft','active','closed');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.contract_status as enum ('draft','active','expired','terminated');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.price_list_status as enum ('draft','active','archived');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.price_item_type as enum
    ('trip','km','day','half_day','hour','extra_km','overtime_hour','night_hour',
     'waiting_hour','overnight','holiday','weekend');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.location_type as enum
    ('san_bay','ga','khach_san','co_quan','dai_su_quan','di_tich','benh_vien','khac');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.fuel_type as enum ('xang','dau','dien','hybrid');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.vehicle_ownership as enum ('v75','thue_ngoai');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.vehicle_status as enum ('dang_su_dung','tam_ngung','thanh_ly');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.vendor_status as enum ('active','suspended','terminated');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.driver_source as enum ('v75','nha_xe');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.driver_status as enum ('dang_lai','tam_dung','nghi');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.license_regime as enum ('luat_2024','truoc_2025');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. HÀM CHUNG: created_by/updated_by/updated_at
-- ---------------------------------------------------------------------
create or replace function public.tms_touch()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 3. ĐỘI XE = departments có cờ
-- ---------------------------------------------------------------------
alter table public.departments
  add column if not exists is_fleet_team boolean not null default false;
update public.departments set is_fleet_team = true
 where code in ('DX_NGHIADO','DX_NGOQUYEN');

-- ---------------------------------------------------------------------
-- 4. PHÂN QUYỀN TMS + THAM SỐ
-- ---------------------------------------------------------------------
create table if not exists public.tms_user_roles (
  id            uuid primary key default uuid_generate_v4(),
  user_id       uuid not null references public.users(id) on delete cascade,
  role          public.tms_role not null,
  department_id uuid references public.departments(id),   -- phạm vi đội (doi_xe); NULL = toàn TT
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.users(id) on delete set null,
  deleted_at    timestamptz
);
create unique index if not exists uq_tms_user_roles
  on public.tms_user_roles (user_id, role, department_id) nulls not distinct
  where deleted_at is null;

create table if not exists public.tms_settings (
  id          uuid primary key default uuid_generate_v4(),
  key         text not null unique,
  value       jsonb not null,
  description text,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.users(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.users(id) on delete set null
);
insert into public.tms_settings (key, value, description) values
  ('doc_warning_days',           '[30,15,7]', 'Số ngày cảnh báo trước hạn giấy tờ/bằng lái'),
  ('cross_team_requires_approval','true',     'Điều lái xe chéo đội phải được đội gốc duyệt'),
  ('vat_rate_default',           '10',        '[GIẢ ĐỊNH] Thuế GTGT dịch vụ vận tải hành khách (%) — cần kiểm tra hiệu lực chính sách giảm thuế'),
  ('price_list_needs_bgd',       'true',      'Bảng giá phải được BGĐ kích hoạt')
on conflict (key) do nothing;

-- Hàm quyền (SECURITY DEFINER để không đệ quy RLS)
create or replace function public.tms_has_role(r public.tms_role, dept uuid default null)
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_admin_he_thong() or exists (
    select 1 from public.tms_user_roles t
      join public.users u on u.id = t.user_id
     where t.user_id = auth.uid() and u.is_active and t.deleted_at is null
       and t.role = r
       and (dept is null or t.department_id is null or t.department_id = dept)
  );
$$;

create or replace function public.tms_is_staff()
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_admin_he_thong() or exists (
    select 1 from public.tms_user_roles t
      join public.users u on u.id = t.user_id
     where t.user_id = auth.uid() and u.is_active and t.deleted_at is null
  );
$$;

-- ---------------------------------------------------------------------
-- 5. KHÁCH HÀNG, NHIỆM VỤ, HỢP ĐỒNG, BẢNG GIÁ
-- ---------------------------------------------------------------------
create table if not exists public.customers (
  id             uuid primary key default uuid_generate_v4(),
  code           varchar(20)  not null unique,
  name           varchar(255) not null,
  short_name     varchar(100),
  customer_type  public.customer_type not null,
  tax_code       varchar(14) check (tax_code ~ '^[0-9]{10}(-[0-9]{3})?$'),
  address        text,
  phone          varchar(20),
  email          varchar(255),
  contact_name   varchar(255),
  contact_phone  varchar(20),
  billing_name   varchar(255),   -- tên xuất hoá đơn (nếu khác name)
  billing_address text,
  status         public.customer_status not null default 'active',
  note           text,
  created_at     timestamptz not null default now(),
  created_by     uuid references public.users(id) on delete set null,
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.users(id) on delete set null,
  deleted_at     timestamptz
);
create unique index if not exists uq_customers_tax
  on public.customers (tax_code) where tax_code is not null and deleted_at is null;

create table if not exists public.missions (
  id             uuid primary key default uuid_generate_v4(),
  code           varchar(30)  not null unique,
  name           varchar(500) not null,
  decision_no    varchar(100),          -- số văn bản giao nhiệm vụ / dự toán
  decision_date  date,
  issuer         varchar(255),          -- cơ quan giao (VD Văn phòng Bộ)
  customer_id    uuid references public.customers(id),
  fiscal_year    smallint not null check (fiscal_year between 2020 and 2100),
  budget_amount  numeric(18,0) check (budget_amount >= 0),
  valid_from     date,
  valid_to       date,
  status         public.mission_status not null default 'draft',
  note           text,
  created_at     timestamptz not null default now(),
  created_by     uuid references public.users(id) on delete set null,
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.users(id) on delete set null,
  deleted_at     timestamptz,
  check (valid_to is null or valid_from is null or valid_to >= valid_from)
);

create table if not exists public.service_contracts (
  id               uuid primary key default uuid_generate_v4(),
  code             varchar(30) not null unique,
  customer_id      uuid not null references public.customers(id),
  contract_no      varchar(100) not null,
  signed_date      date,
  valid_from       date not null,
  valid_to         date,
  payment_term_days smallint check (payment_term_days between 0 and 365),
  vat_rate         numeric(5,2) check (vat_rate between 0 and 100),
  file_path        text,          -- Storage: bản scan hợp đồng
  file_sha256      char(64),
  status           public.contract_status not null default 'draft',
  note             text,
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) on delete set null,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.users(id) on delete set null,
  deleted_at       timestamptz,
  check (valid_to is null or valid_to >= valid_from),
  unique (customer_id, contract_no)
);
create index if not exists idx_contracts_customer on public.service_contracts(customer_id);

create table if not exists public.price_lists (
  id              uuid primary key default uuid_generate_v4(),
  code            varchar(30) not null unique,
  name            varchar(255) not null,
  contract_id     uuid references public.service_contracts(id),  -- NULL = bảng giá chung
  effective_from  date not null,
  effective_to    date,
  status          public.price_list_status not null default 'draft',
  approved_by     uuid references public.users(id) on delete set null,
  approved_at     timestamptz,
  note            text,
  created_at      timestamptz not null default now(),
  created_by      uuid references public.users(id) on delete set null,
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.users(id) on delete set null,
  deleted_at      timestamptz,
  check (effective_to is null or effective_to >= effective_from),
  -- Hai bảng giá ĐANG HIỆU LỰC của cùng 1 hợp đồng (hoặc cùng là bảng chung)
  -- không được chồng ngày
  constraint ex_price_lists_overlap exclude using gist (
    (coalesce(contract_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    daterange(effective_from, effective_to, '[]') with &&
  ) where (status = 'active' and deleted_at is null)
);

create table if not exists public.price_list_items (
  id               uuid primary key default uuid_generate_v4(),
  price_list_id    uuid not null references public.price_lists(id) on delete cascade,
  vehicle_type_id  uuid,          -- FK thêm sau khi tạo vehicle_types; NULL = mọi loại xe
  route_id         uuid,          -- FK thêm sau; NULL = không theo tuyến
  item_type        public.price_item_type not null,
  amount           numeric(18,0) check (amount >= 0),     -- đơn giá VND
  percent          numeric(5,2)  check (percent between 0 and 500), -- phụ phí %
  included_km      numeric(8,1)  check (included_km >= 0),  -- km đã gồm trong giá chuyến/ngày
  included_hours   numeric(5,1)  check (included_hours >= 0),
  note             text,
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) on delete set null,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.users(id) on delete set null,
  check ((amount is null) <> (percent is null)),
  check (percent is null or item_type in ('holiday','weekend','night_hour','overtime_hour'))
);
create unique index if not exists uq_price_items
  on public.price_list_items (price_list_id, vehicle_type_id, route_id, item_type) nulls not distinct;

-- ---------------------------------------------------------------------
-- 6. ĐỊA ĐIỂM, TUYẾN, TRẠM THU PHÍ
-- ---------------------------------------------------------------------
create table if not exists public.locations (
  id             uuid primary key default uuid_generate_v4(),
  code           varchar(30) not null unique,
  name           varchar(255) not null,
  location_type  public.location_type not null default 'khac',
  address        text,
  province       varchar(100),
  lat            numeric(9,6) check (lat between -90 and 90),
  lng            numeric(9,6) check (lng between -180 and 180),
  note           text,
  created_at     timestamptz not null default now(),
  created_by     uuid references public.users(id) on delete set null,
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.users(id) on delete set null,
  deleted_at     timestamptz
);

create table if not exists public.routes (
  id                      uuid primary key default uuid_generate_v4(),
  code                    varchar(30) not null unique,
  name                    varchar(255) not null,
  origin_location_id      uuid not null references public.locations(id),
  destination_location_id uuid not null references public.locations(id),
  standard_km             numeric(8,1) not null check (standard_km > 0),  -- km định mức 1 chiều
  standard_minutes        integer check (standard_minutes > 0),
  is_round_trip           boolean not null default false,
  note                    text,
  created_at              timestamptz not null default now(),
  created_by              uuid references public.users(id) on delete set null,
  updated_at              timestamptz not null default now(),
  updated_by              uuid references public.users(id) on delete set null,
  deleted_at              timestamptz
);

create table if not exists public.route_stops (
  id           uuid primary key default uuid_generate_v4(),
  route_id     uuid not null references public.routes(id) on delete cascade,
  seq          smallint not null check (seq > 0),
  location_id  uuid not null references public.locations(id),
  unique (route_id, seq)
);

create table if not exists public.toll_stations (
  id          uuid primary key default uuid_generate_v4(),
  code        varchar(30) not null unique,
  name        varchar(255) not null,
  road        varchar(100),          -- VD CT.05 Hà Nội – Hải Phòng
  operator    varchar(255),
  is_etc      boolean not null default true,   -- thu phí không dừng
  lat         numeric(9,6),
  lng         numeric(9,6),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.users(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.users(id) on delete set null,
  deleted_at  timestamptz
);

create table if not exists public.toll_station_fees (
  id               uuid primary key default uuid_generate_v4(),
  toll_station_id  uuid not null references public.toll_stations(id) on delete cascade,
  toll_class       smallint not null check (toll_class between 1 and 5),
  fee              numeric(18,0) not null check (fee >= 0),
  effective_from   date not null,
  unique (toll_station_id, toll_class, effective_from)
);

create table if not exists public.route_toll_stations (
  id               uuid primary key default uuid_generate_v4(),
  route_id         uuid not null references public.routes(id) on delete cascade,
  toll_station_id  uuid not null references public.toll_stations(id),
  seq              smallint not null check (seq > 0),
  unique (route_id, toll_station_id)
);

-- ---------------------------------------------------------------------
-- 7. HẠNG BẰNG LÁI — cần kiểm tra hiệu lực:
--    Luật TTATGT đường bộ 2024 (36/2024/QH15) Điều 57, Điều 89;
--    Thông tư 35/2024/TT-BGTVT (đào tạo, sát hạch, cấp GPLX, đổi hạng).
-- ---------------------------------------------------------------------
create table if not exists public.license_classes (
  id              uuid primary key default uuid_generate_v4(),
  code            varchar(10) not null unique,   -- 'B','D1'… ; hạng cũ có hậu tố _CU
  name            varchar(100) not null,
  regime          public.license_regime not null,
  max_passengers  smallint,          -- số chỗ tối đa KHÔNG kể người lái (NULL = không giới hạn)
  description     text,
  sort_order      smallint not null default 0
);

-- holder lái được các xe yêu cầu hạng covered (gồm cả chính nó)
create table if not exists public.license_class_coverage (
  holder_class_id  uuid not null references public.license_classes(id) on delete cascade,
  covered_class_id uuid not null references public.license_classes(id) on delete cascade,
  primary key (holder_class_id, covered_class_id)
);

insert into public.license_classes (code, name, regime, max_passengers, description, sort_order) values
  ('B',    'Hạng B',  'luat_2024', 8,    'Ô tô chở người đến 8 chỗ (không kể lái)', 10),
  ('C1',   'Hạng C1', 'luat_2024', 8,    'Ô tô tải 3,5–7,5 tấn; gồm hạng B', 20),
  ('C',    'Hạng C',  'luat_2024', 8,    'Ô tô tải trên 7,5 tấn; gồm B, C1', 30),
  ('D1',   'Hạng D1', 'luat_2024', 16,   'Ô tô chở người trên 8 đến 16 chỗ (không kể lái); gồm B, C1, C', 40),
  ('D2',   'Hạng D2', 'luat_2024', 29,   'Ô tô chở người trên 16 đến 29 chỗ (không kể lái); gồm B, C1, C, D1', 50),
  ('D',    'Hạng D',  'luat_2024', null, 'Ô tô chở người trên 29 chỗ, xe giường nằm; gồm B, C1, C, D1, D2', 60),
  ('B1_CU','Hạng B1 (cũ)', 'truoc_2025', 8, 'Bằng cũ — quy đổi sang B', 110),
  ('B2_CU','Hạng B2 (cũ)', 'truoc_2025', 8, 'Bằng cũ — quy đổi sang B và C1', 120),
  ('C_CU', 'Hạng C (cũ)',  'truoc_2025', 8, 'Bằng cũ — quy đổi sang C', 130),
  ('D_CU', 'Hạng D (cũ)',  'truoc_2025', 29,'Bằng cũ (10–30 chỗ kể lái) — quy đổi sang D2', 140),
  ('E_CU', 'Hạng E (cũ)',  'truoc_2025', null,'Bằng cũ (trên 30 chỗ) — quy đổi sang D', 150)
on conflict (code) do nothing;

insert into public.license_class_coverage (holder_class_id, covered_class_id)
select h.id, c.id
  from (values
    ('B',    array['B']),
    ('C1',   array['B','C1']),
    ('C',    array['B','C1','C']),
    ('D1',   array['B','C1','C','D1']),
    ('D2',   array['B','C1','C','D1','D2']),
    ('D',    array['B','C1','C','D1','D2','D']),
    ('B1_CU',array['B']),
    ('B2_CU',array['B','C1']),
    ('C_CU', array['B','C1','C']),
    ('D_CU', array['B','C1','C','D1','D2']),
    ('E_CU', array['B','C1','C','D1','D2','D'])
  ) m(holder, covered)
  join public.license_classes h on h.code = m.holder
  join public.license_classes c on c.code = any (m.covered)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 8. LOẠI XE, NHÀ XE, XE
-- ---------------------------------------------------------------------
create table if not exists public.vehicle_types (
  id                        uuid primary key default uuid_generate_v4(),
  code                      varchar(20) not null unique,
  name                      varchar(100) not null,
  seat_count                smallint not null check (seat_count between 2 and 60),  -- kể cả lái
  required_license_class_id uuid not null references public.license_classes(id),
  toll_class                smallint not null check (toll_class between 1 and 5),
  sort_order                smallint not null default 0,
  note                      text,
  created_at                timestamptz not null default now(),
  created_by                uuid references public.users(id) on delete set null,
  updated_at                timestamptz not null default now(),
  updated_by                uuid references public.users(id) on delete set null,
  deleted_at                timestamptz
);
insert into public.vehicle_types (code, name, seat_count, required_license_class_id, toll_class, sort_order)
select v.code, v.name, v.seats, lc.id, v.toll, v.ord
  from (values
    ('XE_CON', 'Xe con 4–5 chỗ', 5,  'B',  1, 10),
    ('XE_7C',  'Xe 7 chỗ',       7,  'B',  1, 20),
    ('XE_16C', 'Xe 16 chỗ',      16, 'D1', 2, 30),
    ('XE_29C', 'Xe 29 chỗ',      29, 'D2', 2, 40),
    ('XE_45C', 'Xe 45 chỗ',      45, 'D',  3, 50)
  ) v(code, name, seats, lic, toll, ord)
  join public.license_classes lc on lc.code = v.lic
on conflict (code) do nothing;

alter table public.price_list_items
  drop constraint if exists fk_price_items_vehicle_type,
  add constraint fk_price_items_vehicle_type
    foreign key (vehicle_type_id) references public.vehicle_types(id);
alter table public.price_list_items
  drop constraint if exists fk_price_items_route,
  add constraint fk_price_items_route
    foreign key (route_id) references public.routes(id);

create table if not exists public.vendors (
  id                 uuid primary key default uuid_generate_v4(),
  code               varchar(20)  not null unique,
  name               varchar(255) not null,
  tax_code           varchar(14) check (tax_code ~ '^[0-9]{10}(-[0-9]{3})?$'),
  address            text,
  contact_name       varchar(255),
  phone              varchar(20),
  email              varchar(255),
  bank_account       varchar(30),
  bank_name          varchar(100),
  framework_contract_no varchar(100),
  framework_valid_to date,
  status             public.vendor_status not null default 'active',
  note               text,
  created_at         timestamptz not null default now(),
  created_by         uuid references public.users(id) on delete set null,
  updated_at         timestamptz not null default now(),
  updated_by         uuid references public.users(id) on delete set null,
  deleted_at         timestamptz
);
create unique index if not exists uq_vendors_tax
  on public.vendors (tax_code) where tax_code is not null and deleted_at is null;

create table if not exists public.vehicles (
  id                 uuid primary key default uuid_generate_v4(),
  code               varchar(20) not null unique,          -- mã nội bộ, VD XE-001
  plate_number       varchar(20) not null,                 -- hiển thị: 29A-123.45
  plate_normalized   varchar(20) generated always as
                       (upper(regexp_replace(plate_number, '[^0-9A-Za-z]', '', 'g'))) stored,
  vehicle_type_id    uuid not null references public.vehicle_types(id),
  ownership          public.vehicle_ownership not null,
  team_department_id uuid references public.departments(id),  -- đội (xe V75)
  vendor_id          uuid references public.vendors(id),       -- nhà xe (xe thuê)
  brand              varchar(50),
  model              varchar(100),
  manufacture_year   smallint check (manufacture_year between 1980 and 2100),
  color              varchar(30),
  vin                varchar(30),          -- số khung
  engine_no          varchar(30),          -- số máy
  seat_count         smallint check (seat_count between 2 and 60),  -- NULL = theo loại xe
  fuel_type          public.fuel_type not null,
  tank_capacity_l    numeric(6,1) check (tank_capacity_l > 0),
  battery_kwh        numeric(6,1) check (battery_kwh > 0),
  gps_device_id      varchar(50),          -- mã thiết bị GSHT (nhập km GPS từ Excel)
  etc_tag_no         varchar(30),          -- mã thẻ thu phí không dừng
  in_service_date    date,
  status             public.vehicle_status not null default 'dang_su_dung',
  photo_path         text,
  note               text,
  created_at         timestamptz not null default now(),
  created_by         uuid references public.users(id) on delete set null,
  updated_at         timestamptz not null default now(),
  updated_by         uuid references public.users(id) on delete set null,
  deleted_at         timestamptz,
  constraint ck_vehicles_plate check (plate_normalized ~ '^[0-9]{2}[A-Z]{1,2}[0-9]{0,1}[0-9]{4,5}$'),
  constraint ck_vehicles_owner check ((ownership = 'v75' and team_department_id is not null and vendor_id is null)
      or (ownership = 'thue_ngoai' and vendor_id is not null and team_department_id is null)),
  -- Xe V75 phải khai dung tích bình / pin (GĐ5 chặn đổ vượt bình)
  constraint ck_vehicles_capacity check (ownership = 'thue_ngoai'
      or (fuel_type in ('xang','dau') and tank_capacity_l is not null)
      or (fuel_type = 'dien' and battery_kwh is not null)
      or (fuel_type = 'hybrid' and tank_capacity_l is not null and battery_kwh is not null))
);
create unique index if not exists uq_vehicles_plate
  on public.vehicles (plate_normalized) where deleted_at is null;
create index if not exists idx_vehicles_team   on public.vehicles(team_department_id);
create index if not exists idx_vehicles_vendor on public.vehicles(vendor_id);
create index if not exists idx_vehicles_type   on public.vehicles(vehicle_type_id);

-- ---------------------------------------------------------------------
-- 9. LÁI XE (V75 + nhà xe)
-- ---------------------------------------------------------------------
create table if not exists public.drivers (
  id                  uuid primary key default uuid_generate_v4(),
  code                varchar(20) not null unique,          -- VD LX-001, LXN-001
  source              public.driver_source not null,
  employee_id         uuid unique references public.employees(id),
  vendor_id           uuid references public.vendors(id),
  -- V75: 3 cột dưới tự đồng bộ từ employees (trigger), không nhập tay
  full_name           varchar(255) not null,
  phone               varchar(20),
  team_department_id  uuid references public.departments(id),
  id_number           varchar(12) check (id_number ~ '^[0-9]{9,12}$'),  -- CCCD lái nhà xe
  license_no          varchar(20),
  license_class_id    uuid references public.license_classes(id),
  license_issued_date date,
  license_expiry_date date,
  license_issuer      varchar(255),
  license_photo_path  text,
  license_photo_sha256 char(64),
  health_check_date   date,
  health_check_expiry date,
  status              public.driver_status not null default 'dang_lai',
  note                text,
  created_at          timestamptz not null default now(),
  created_by          uuid references public.users(id) on delete set null,
  updated_at          timestamptz not null default now(),
  updated_by          uuid references public.users(id) on delete set null,
  deleted_at          timestamptz,
  constraint ck_drivers_source check ((source = 'v75' and employee_id is not null and vendor_id is null and id_number is null)
      or (source = 'nha_xe' and vendor_id is not null and employee_id is null and team_department_id is null)),
  check (license_expiry_date is null or license_issued_date is null
      or license_expiry_date > license_issued_date)
);
create unique index if not exists uq_drivers_license
  on public.drivers (license_no) where license_no is not null and deleted_at is null;
create index if not exists idx_drivers_team   on public.drivers(team_department_id);
create index if not exists idx_drivers_vendor on public.drivers(vendor_id);

-- ---------------------------------------------------------------------
-- 10. TRIGGER NGHIỆP VỤ
-- ---------------------------------------------------------------------
-- 10a. Xe V75 phải thuộc phòng là đội xe; đổi đội chỉ qua RPC
create or replace function public.tms_vehicles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.ownership = 'v75' and not exists (
       select 1 from public.departments where id = new.team_department_id and is_fleet_team) then
    raise exception 'Xe V75 phải thuộc một đội xe' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE'
     and new.team_department_id is distinct from old.team_department_id
     and coalesce(current_setting('v75.tms_team_change', true), '') <> '1' then
    raise exception 'Đổi đội xe phải dùng chức năng "Đổi đội" (có lý do, ghi nhật ký)'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

-- 10b. Lái V75: đồng bộ tên/SĐT/đội từ employees; nhân viên nghỉ ⇒ lái xe "nghi"
create or replace function public.tms_drivers_sync_from_employee()
returns trigger language plpgsql security definer set search_path = public as $$
declare e record;
begin
  if new.source = 'v75' then
    select ho_ten, so_dien_thoai, department_id, status into e
      from public.employees where id = new.employee_id;
    new.full_name := e.ho_ten;
    new.phone := e.so_dien_thoai;
    new.team_department_id := e.department_id;
    if e.status <> 'dang_lam_viec' then new.status := 'nghi'; end if;
  end if;
  return new;
end $$;

create or replace function public.tms_employee_to_driver()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.drivers d
     set full_name = new.ho_ten,
         phone = new.so_dien_thoai,
         team_department_id = new.department_id,
         status = case when new.status <> 'dang_lam_viec' then 'nghi'::public.driver_status
                       else d.status end
   where d.employee_id = new.id;
  return new;
end $$;

-- 10c. Bảng giá: chỉ sửa khi draft (status đổi qua RPC)
create or replace function public.tms_price_lists_guard()
returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status
     and coalesce(current_setting('v75.tms_price_rpc', true), '') <> '1' then
    raise exception 'Đổi trạng thái bảng giá phải qua chức năng Kích hoạt/Lưu trữ'
      using errcode = 'insufficient_privilege';
  end if;
  if old.status <> 'draft'
     and coalesce(current_setting('v75.tms_price_rpc', true), '') <> '1' then
    raise exception 'Bảng giá đã kích hoạt/lưu trữ — không được sửa, hãy tạo phiên bản mới'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

create or replace function public.tms_price_items_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status public.price_list_status;
begin
  select status into v_status from public.price_lists
   where id = coalesce(new.price_list_id, old.price_list_id);
  if v_status <> 'draft' then
    raise exception 'Bảng giá đã kích hoạt/lưu trữ — không được sửa đơn giá'
      using errcode = 'insufficient_privilege';
  end if;
  return coalesce(new, old);
end $$;

-- Gắn trigger touch + nghiệp vụ + audit
do $$
declare t text;
begin
  foreach t in array array[
    'tms_user_roles','tms_settings','customers','missions','service_contracts',
    'price_lists','price_list_items','locations','routes','toll_stations',
    'vehicle_types','vendors','vehicles','drivers']
  loop
    execute format('drop trigger if exists trg_%s_touch on public.%I', t, t);
    execute format('create trigger trg_%s_touch before insert or update on public.%I
                    for each row execute function public.tms_touch()', t, t);
  end loop;

  foreach t in array array[
    'tms_user_roles','tms_settings','customers','missions','service_contracts',
    'price_lists','price_list_items','vendors','vehicles','drivers']
  loop
    execute format('drop trigger if exists trg_audit_%s_ins on public.%I', t, t);
    execute format('create trigger trg_audit_%s_ins after insert on public.%I
                    for each row execute function public.audit_row()', t, t);
    execute format('drop trigger if exists trg_audit_%s_upd on public.%I', t, t);
    execute format('create trigger trg_audit_%s_upd after update on public.%I
                    for each row when (old.* is distinct from new.*)
                    execute function public.audit_row()', t, t);
    execute format('drop trigger if exists trg_audit_%s_del on public.%I', t, t);
    execute format('create trigger trg_audit_%s_del after delete on public.%I
                    for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

drop trigger if exists trg_vehicles_guard on public.vehicles;
create trigger trg_vehicles_guard before insert or update on public.vehicles
  for each row execute function public.tms_vehicles_guard();

drop trigger if exists trg_drivers_sync on public.drivers;
create trigger trg_drivers_sync before insert or update on public.drivers
  for each row execute function public.tms_drivers_sync_from_employee();

drop trigger if exists trg_employees_to_driver on public.employees;
create trigger trg_employees_to_driver after update of ho_ten, so_dien_thoai, department_id, status
  on public.employees for each row execute function public.tms_employee_to_driver();

drop trigger if exists trg_price_lists_guard on public.price_lists;
create trigger trg_price_lists_guard before update on public.price_lists
  for each row execute function public.tms_price_lists_guard();

drop trigger if exists trg_price_items_guard on public.price_list_items;
create trigger trg_price_items_guard before insert or update or delete on public.price_list_items
  for each row execute function public.tms_price_items_guard();

-- ---------------------------------------------------------------------
-- 11. HÀM PHỤ (cần có bảng drivers)
-- ---------------------------------------------------------------------
create or replace function public.tms_current_driver_id()
returns uuid language sql security definer stable set search_path = public as $$
  select d.id from public.drivers d
   where d.employee_id = public.current_employee_id() and d.deleted_at is null;
$$;

-- ---------------------------------------------------------------------
-- 12. RLS
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'tms_user_roles','tms_settings','customers','missions','service_contracts',
    'price_lists','price_list_items','locations','routes','route_stops',
    'toll_stations','toll_station_fees','route_toll_stations','license_classes',
    'license_class_coverage','vehicle_types','vendors','vehicles','drivers']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on table public.%I to authenticated', t);
  end loop;
end $$;
-- Bảng con không có deleted_at: cho xoá dòng (sửa danh sách điểm dừng/trạm/đơn giá)
grant delete on table public.route_stops, public.route_toll_stations,
  public.toll_station_fees, public.price_list_items, public.license_class_coverage
  to authenticated;

-- 12a. Phân quyền TMS & tham số
drop policy if exists tms_roles_read on public.tms_user_roles;
create policy tms_roles_read on public.tms_user_roles for select to authenticated
  using (user_id = auth.uid() or public.tms_has_role('tchc'));
drop policy if exists tms_roles_write on public.tms_user_roles;
create policy tms_roles_write on public.tms_user_roles for all to authenticated
  using (public.tms_has_role('tchc')) with check (public.tms_has_role('tchc'));

drop policy if exists tms_settings_read on public.tms_settings;
create policy tms_settings_read on public.tms_settings for select to authenticated
  using (public.tms_is_staff());
drop policy if exists tms_settings_write on public.tms_settings;
create policy tms_settings_write on public.tms_settings for update to authenticated
  using (public.tms_has_role('tchc')) with check (public.tms_has_role('tchc'));

-- 12b. Danh mục kinh doanh: cán bộ TMS đọc, KHKD ghi (KTTC sửa khách hàng/nhà xe)
drop policy if exists customers_read on public.customers;
create policy customers_read on public.customers for select to authenticated
  using (public.tms_is_staff());
drop policy if exists customers_ins on public.customers;
create policy customers_ins on public.customers for insert to authenticated
  with check (public.tms_has_role('khkd'));
drop policy if exists customers_upd on public.customers;
create policy customers_upd on public.customers for update to authenticated
  using (public.tms_has_role('khkd') or public.tms_has_role('kttc'))
  with check (public.tms_has_role('khkd') or public.tms_has_role('kttc'));

drop policy if exists missions_read on public.missions;
create policy missions_read on public.missions for select to authenticated
  using (public.tms_is_staff());
drop policy if exists missions_write on public.missions;
create policy missions_write on public.missions for all to authenticated
  using (public.tms_has_role('khkd')) with check (public.tms_has_role('khkd'));

drop policy if exists contracts_read on public.service_contracts;
create policy contracts_read on public.service_contracts for select to authenticated
  using (public.tms_is_staff());
drop policy if exists contracts_write on public.service_contracts;
create policy contracts_write on public.service_contracts for all to authenticated
  using (public.tms_has_role('khkd')) with check (public.tms_has_role('khkd'));

drop policy if exists price_lists_read on public.price_lists;
create policy price_lists_read on public.price_lists for select to authenticated
  using (public.tms_is_staff());
drop policy if exists price_lists_ins on public.price_lists;
create policy price_lists_ins on public.price_lists for insert to authenticated
  with check (public.tms_has_role('khkd') and status = 'draft');
drop policy if exists price_lists_upd on public.price_lists;
create policy price_lists_upd on public.price_lists for update to authenticated
  using (public.tms_has_role('khkd')) with check (public.tms_has_role('khkd'));

drop policy if exists price_items_read on public.price_list_items;
create policy price_items_read on public.price_list_items for select to authenticated
  using (public.tms_is_staff());
drop policy if exists price_items_write on public.price_list_items;
create policy price_items_write on public.price_list_items for all to authenticated
  using (public.tms_has_role('khkd')) with check (public.tms_has_role('khkd'));

drop policy if exists vendors_read on public.vendors;
create policy vendors_read on public.vendors for select to authenticated
  using (public.tms_is_staff());
drop policy if exists vendors_ins on public.vendors;
create policy vendors_ins on public.vendors for insert to authenticated
  with check (public.tms_has_role('khkd'));
drop policy if exists vendors_upd on public.vendors;
create policy vendors_upd on public.vendors for update to authenticated
  using (public.tms_has_role('khkd') or public.tms_has_role('kttc'))
  with check (public.tms_has_role('khkd') or public.tms_has_role('kttc'));

-- 12c. Danh mục dùng chung (lái xe cũng cần đọc): địa điểm, tuyến, trạm, hạng bằng, loại xe
do $$
declare t text;
begin
  foreach t in array array['locations','routes','route_stops','toll_stations',
                           'toll_station_fees','route_toll_stations',
                           'license_classes','license_class_coverage','vehicle_types']
  loop
    execute format('drop policy if exists %s_read on public.%I', t, t);
    execute format('create policy %s_read on public.%I for select to authenticated
                    using (public.tms_is_staff() or public.tms_current_driver_id() is not null)', t, t);
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['locations','routes','route_stops','toll_stations',
                           'toll_station_fees','route_toll_stations']
  loop
    execute format('drop policy if exists %s_write on public.%I', t, t);
    execute format('create policy %s_write on public.%I for all to authenticated
                    using (public.tms_has_role(''khkd'') or public.tms_has_role(''doi_xe''))
                    with check (public.tms_has_role(''khkd'') or public.tms_has_role(''doi_xe''))', t, t);
  end loop;
end $$;

drop policy if exists license_classes_write on public.license_classes;
create policy license_classes_write on public.license_classes for all to authenticated
  using (public.tms_has_role('tchc')) with check (public.tms_has_role('tchc'));
drop policy if exists license_class_coverage_write on public.license_class_coverage;
create policy license_class_coverage_write on public.license_class_coverage for all to authenticated
  using (public.tms_has_role('tchc')) with check (public.tms_has_role('tchc'));

drop policy if exists vehicle_types_write on public.vehicle_types;
create policy vehicle_types_write on public.vehicle_types for all to authenticated
  using (public.tms_has_role('bdsc') or public.tms_has_role('tchc'))
  with check (public.tms_has_role('bdsc') or public.tms_has_role('tchc'));

-- 12d. Xe: cán bộ TMS + lái xe đọc; BDSC ghi; KHKD/Đội xe tạo nhanh xe thuê ngoài
drop policy if exists vehicles_read on public.vehicles;
create policy vehicles_read on public.vehicles for select to authenticated
  using (public.tms_is_staff() or public.tms_current_driver_id() is not null);
drop policy if exists vehicles_ins on public.vehicles;
create policy vehicles_ins on public.vehicles for insert to authenticated
  with check (public.tms_has_role('bdsc')
           or (ownership = 'thue_ngoai' and (public.tms_has_role('khkd') or public.tms_has_role('doi_xe'))));
drop policy if exists vehicles_upd on public.vehicles;
create policy vehicles_upd on public.vehicles for update to authenticated
  using (public.tms_has_role('bdsc')
      or (ownership = 'thue_ngoai' and (public.tms_has_role('khkd') or public.tms_has_role('doi_xe'))))
  with check (public.tms_has_role('bdsc')
      or (ownership = 'thue_ngoai' and (public.tms_has_role('khkd') or public.tms_has_role('doi_xe'))));

-- 12e. Lái xe: cán bộ TMS đọc, lái xe đọc hồ sơ mình;
--      TCHC ghi mọi lái; Đội xe ghi lái V75 của đội mình; KHKD/Đội xe ghi lái nhà xe
drop policy if exists drivers_read on public.drivers;
create policy drivers_read on public.drivers for select to authenticated
  using (public.tms_is_staff() or id = public.tms_current_driver_id());
drop policy if exists drivers_ins on public.drivers;
create policy drivers_ins on public.drivers for insert to authenticated
  with check (public.tms_has_role('tchc')
           or (source = 'nha_xe' and (public.tms_has_role('khkd') or public.tms_has_role('doi_xe'))));
drop policy if exists drivers_upd on public.drivers;
create policy drivers_upd on public.drivers for update to authenticated
  using (public.tms_has_role('tchc')
      or (source = 'v75' and public.tms_has_role('doi_xe', team_department_id))
      or (source = 'nha_xe' and (public.tms_has_role('khkd') or public.tms_has_role('doi_xe'))))
  with check (public.tms_has_role('tchc')
      or (source = 'v75' and public.tms_has_role('doi_xe', team_department_id))
      or (source = 'nha_xe' and (public.tms_has_role('khkd') or public.tms_has_role('doi_xe'))));

-- ---------------------------------------------------------------------
-- 13. RPC
-- ---------------------------------------------------------------------
-- 13a. BGĐ kích hoạt bảng giá; tự đóng bảng giá cũ đang mở (effective_to NULL)
create or replace function public.tms_price_list_activate(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pl public.price_lists;
begin
  if not public.tms_has_role('bgd') then
    raise exception 'Chỉ Ban Giám đốc được kích hoạt bảng giá' using errcode = 'insufficient_privilege';
  end if;
  select * into pl from public.price_lists where id = p_id and deleted_at is null for update;
  if not found then raise exception 'Không tìm thấy bảng giá'; end if;
  if pl.status <> 'draft' then raise exception 'Chỉ kích hoạt được bảng giá đang soạn'; end if;
  if not exists (select 1 from public.price_list_items where price_list_id = p_id) then
    raise exception 'Bảng giá chưa có đơn giá nào';
  end if;
  perform set_config('v75.tms_price_rpc', '1', true);
  update public.price_lists
     set effective_to = pl.effective_from - 1
   where status = 'active' and deleted_at is null
     and coalesce(contract_id, '00000000-0000-0000-0000-000000000000'::uuid)
       = coalesce(pl.contract_id, '00000000-0000-0000-0000-000000000000'::uuid)
     and effective_to is null and effective_from < pl.effective_from;
  update public.price_lists
     set status = 'active', approved_by = auth.uid(), approved_at = now()
   where id = p_id;
  perform set_config('v75.tms_price_rpc', '', true);
end $$;

create or replace function public.tms_price_list_archive(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tms_has_role('bgd') then
    raise exception 'Chỉ Ban Giám đốc được lưu trữ bảng giá' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('v75.tms_price_rpc', '1', true);
  update public.price_lists set status = 'archived' where id = p_id and status = 'active';
  if not found then raise exception 'Chỉ lưu trữ được bảng giá đang hiệu lực'; end if;
  perform set_config('v75.tms_price_rpc', '', true);
end $$;

-- 13b. Đổi đội xe (BGĐ hoặc TCHC), bắt buộc lý do
create or replace function public.tms_vehicle_change_team(p_vehicle uuid, p_team uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_old uuid;
begin
  if not (public.tms_has_role('bgd') or public.tms_has_role('tchc')) then
    raise exception 'Không có quyền đổi đội xe' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Phải nhập lý do đổi đội'; end if;
  select team_department_id into v_old from public.vehicles
   where id = p_vehicle and ownership = 'v75' and deleted_at is null for update;
  if not found then raise exception 'Không tìm thấy xe V75'; end if;
  perform set_config('v75.tms_team_change', '1', true);
  update public.vehicles set team_department_id = p_team where id = p_vehicle;
  perform set_config('v75.tms_team_change', '', true);
  insert into public.activity_logs (user_id, action, entity_type, entity_id, old_value, new_value, description)
  values (auth.uid(), 'tms.vehicle_change_team', 'vehicles', p_vehicle,
          jsonb_build_object('team_department_id', v_old),
          jsonb_build_object('team_department_id', p_team), p_reason);
end $$;

-- 13c. Lái xe có lái được loại xe vào ngày p_on không (GĐ3 gọi khi gán)
create or replace function public.tms_driver_can_drive(p_driver uuid, p_vehicle_type uuid,
                                                       p_on date default current_date)
returns table (ok boolean, reason text)
language plpgsql security definer stable set search_path = public as $$
declare d public.drivers; v_req uuid;
begin
  if not (public.tms_is_staff()) then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  select * into d from public.drivers where id = p_driver and deleted_at is null;
  if not found then return query select false, 'Không tìm thấy lái xe'; return; end if;
  select required_license_class_id into v_req from public.vehicle_types where id = p_vehicle_type;
  if d.status <> 'dang_lai' then
    return query select false, 'Lái xe đang ở trạng thái ' || d.status::text; return;
  end if;
  if d.license_class_id is null or d.license_expiry_date is null then
    return query select false, 'Chưa khai báo bằng lái'; return;
  end if;
  if d.license_expiry_date < p_on then
    return query select false, 'Bằng lái hết hạn ngày ' || to_char(d.license_expiry_date, 'DD/MM/YYYY'); return;
  end if;
  if not exists (select 1 from public.license_class_coverage
                  where holder_class_id = d.license_class_id and covered_class_id = v_req) then
    return query select false, 'Hạng bằng không đủ cho loại xe'; return;
  end if;
  return query select true, null::text;
end $$;

-- 13d. Vai trò TMS của tôi (frontend dựng menu)
create or replace function public.tms_my_roles()
returns table (role public.tms_role, department_id uuid, is_driver boolean)
language sql security definer stable set search_path = public as $$
  select t.role, t.department_id, public.tms_current_driver_id() is not null
    from public.tms_user_roles t
   where t.user_id = auth.uid() and t.deleted_at is null
  union all
  select null, null, true
   where public.tms_current_driver_id() is not null
     and not exists (select 1 from public.tms_user_roles t
                      where t.user_id = auth.uid() and t.deleted_at is null);
$$;

-- Chặn anon/public gọi hàm
revoke all on function public.tms_has_role(public.tms_role, uuid) from public, anon;
revoke all on function public.tms_is_staff() from public, anon;
revoke all on function public.tms_current_driver_id() from public, anon;
revoke all on function public.tms_price_list_activate(uuid) from public, anon;
revoke all on function public.tms_price_list_archive(uuid) from public, anon;
revoke all on function public.tms_vehicle_change_team(uuid, uuid, text) from public, anon;
revoke all on function public.tms_driver_can_drive(uuid, uuid, date) from public, anon;
revoke all on function public.tms_my_roles() from public, anon;
revoke all on function public.tms_touch() from public, anon;
revoke all on function public.tms_vehicles_guard() from public, anon;
revoke all on function public.tms_drivers_sync_from_employee() from public, anon;
revoke all on function public.tms_employee_to_driver() from public, anon;
revoke all on function public.tms_price_lists_guard() from public, anon;
revoke all on function public.tms_price_items_guard() from public, anon;
grant execute on function public.tms_has_role(public.tms_role, uuid) to authenticated;
grant execute on function public.tms_is_staff() to authenticated;
grant execute on function public.tms_current_driver_id() to authenticated;
grant execute on function public.tms_price_list_activate(uuid) to authenticated;
grant execute on function public.tms_price_list_archive(uuid) to authenticated;
grant execute on function public.tms_vehicle_change_team(uuid, uuid, text) to authenticated;
grant execute on function public.tms_driver_can_drive(uuid, uuid, date) to authenticated;
grant execute on function public.tms_my_roles() to authenticated;
