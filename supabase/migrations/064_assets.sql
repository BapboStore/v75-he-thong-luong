-- =====================================================================
-- 064 — Module 10: QUẢN LÝ TÀI SẢN & KIỂM KÊ HẰNG NĂM (v0.51.0)
-- Thiết kế: docs/tai-san/THIET_KE.md
--
-- Căn cứ: Thông tư 141/2025/TT-BTC (hiệu lực 01/01/2026, thay TT 23/2023).
--
-- Nội dung:
--   - 3 khối quản lý (asset_units) ánh xạ từ phòng ban hiện có
--   - asset_user_roles: vai trò tài sản (không sửa enum user_role)
--   - asset_categories / assets / asset_vehicle_details / asset_files
--   - asset_movements: ghi tăng, bàn giao, điều chuyển, đổi nguyên giá, ghi giảm
--   - asset_service_logs: báo hỏng, bảo dưỡng, sửa chữa, nâng cấp
--   - asset_dep_years / asset_dep_entries: hao mòn, khấu hao theo năm
--   - asset_inv_*: đợt kiểm kê 5 bước, snapshot, phiếu quét, ký chốt 2 cấp
-- Xe: KHÔNG nhập lại dữ liệu kỹ thuật của Vận tải (vehicles, vehicle_documents,
-- odometer_readings, repair_orders) — asset_vehicle_details nối qua vehicle_id,
-- tự nối theo biển số; cột riêng chỉ dùng khi xe chưa có trong danh mục Vận tải.
-- Bảo mật: RLS mọi bảng, REVOKE anon; nghiệp vụ chỉ ghi qua RPC.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. ENUM
-- ---------------------------------------------------------------------
do $$ begin create type public.asset_role as enum ('bgd','quan_tri','truong_phong','can_bo'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_kind as enum ('tscd_hh','tscd_vh','ccdc'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_funding as enum ('nsnn','quy_ptsn','dich_vu','vien_tro_dieu_chuyen','khac'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_origin as enum ('so_cu','mua_moi','thua_kiem_ke','nhan_dieu_chuyen'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_status as enum ('dang_dung','nam_xuong','tam_ngung','cho_thanh_ly','da_giam'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_dep_mode as enum ('hao_mon','khau_hao','hon_hop','khong_tinh'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_move_type as enum ('ghi_tang','ban_giao','dieu_chuyen','doi_nguyen_gia','ghi_giam'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_move_status as enum ('cho_duyet','da_duyet','tu_choi','huy'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_inv_status as enum ('chuan_bi','dang_kiem_ke','doi_soat','da_khoa','huy'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_inv_result as enum ('tot','cong_tac','nam_xuong','sai_vi_tri','hong','khong_thay'); exception when duplicate_object then null; end $$;
do $$ begin create type public.asset_inv_settle as enum ('giu_lai','cho_quyet_dinh','ghi_giam'); exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. KHỐI QUẢN LÝ + VAI TRÒ
-- ---------------------------------------------------------------------
create table if not exists public.asset_units (
  code        text primary key check (code ~ '^[A-Z]{3,10}$'),
  name        text not null,
  short_name  text not null,
  sort_order  int not null default 0
);
insert into public.asset_units (code, name, short_name, sort_order) values
  ('TCHCKT', 'Phòng Tổ chức Hành chính Kế toán', 'TCHC-KT', 1),
  ('KHDV',   'Phòng Kế hoạch Điều vận',          'KH-ĐV',   2),
  ('KTDV',   'Phòng Kỹ thuật Dịch vụ',           'KT-DV',   3)
on conflict (code) do nothing;

-- Phòng ban hiện có trong hệ thống → khối quản lý tài sản
create table if not exists public.asset_unit_departments (
  department_id uuid primary key references public.departments(id) on delete cascade,
  unit_code     text not null references public.asset_units(code)
);
insert into public.asset_unit_departments (department_id, unit_code)
select d.id, m.u from public.departments d
  join (values ('TCHC_VP','TCHCKT'),('TCHC_BV','TCHCKT'),('KTTC','TCHCKT'),
               ('KHKD','KHDV'),('QL_DOIXE','KHDV'),('DX_NGHIADO','KHDV'),('DX_NGOQUYEN','KHDV'),
               ('TKT_SC','KTDV')) m(c, u) on m.c = d.code
on conflict (department_id) do nothing;

create table if not exists public.asset_user_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  role        public.asset_role not null,
  unit_code   text references public.asset_units(code),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references public.users(id) on delete set null,
  check ((role in ('truong_phong','can_bo')) = (unit_code is not null))
);
create unique index if not exists uq_asset_user_roles on public.asset_user_roles(user_id, role, coalesce(unit_code, ''));

-- p_strict = chỉ tính vai trò cấp đích danh (dùng cho KÝ CHỐT và PHÊ DUYỆT).
-- Mặc định: admin hệ thống có quyền quản trị nghiệp vụ, KHÔNG tự có quyền ký thay.
create or replace function public.asset_has_role(p_role public.asset_role, p_unit text default null)
returns boolean language sql stable security definer set search_path = public as $$
  select (p_role = 'quan_tri' and coalesce(public.is_admin_he_thong(), false)) or exists (
    select 1 from public.asset_user_roles r join public.users u on u.id = r.user_id
     where r.user_id = auth.uid() and u.is_active and r.role = p_role
       and (p_unit is null or r.unit_code is null or r.unit_code = p_unit));
$$;
create or replace function public.asset_is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.is_admin_he_thong(), false) or exists (
    select 1 from public.asset_user_roles r join public.users u on u.id = r.user_id
     where r.user_id = auth.uid() and u.is_active);
$$;
-- Người của khối (trưởng phòng hoặc cán bộ theo dõi tài sản)
create or replace function public.asset_in_unit(p_unit text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.asset_has_role('truong_phong', p_unit) or public.asset_has_role('can_bo', p_unit);
$$;

-- ---------------------------------------------------------------------
-- 3. DANH MỤC LOẠI TÀI SẢN
-- ---------------------------------------------------------------------
create table if not exists public.asset_categories (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code ~ '^[A-Z0-9]{2,8}$'),
  name          text not null check (length(trim(name)) between 1 and 200),
  group_name    text not null,
  kind          public.asset_kind not null default 'tscd_hh',
  default_unit  text references public.asset_units(code),
  uom           text not null default 'cái',
  life_years    numeric(5,2) check (life_years > 0),
  rate_percent  numeric(6,3) check (rate_percent >= 0 and rate_percent <= 100),
  legal_ref     text,
  is_vehicle    boolean not null default false,
  needs_tech    boolean not null default false,   -- hỏng phải có KT-DV xác nhận kỹ thuật
  is_active     boolean not null default true,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now()
);
comment on column public.asset_categories.life_years is 'Thời gian sử dụng để tính hao mòn — Phụ lục I TT 141/2025/TT-BTC; NULL = phải khai theo từng tài sản';

insert into public.asset_categories (code, name, group_name, kind, default_unit, uom, life_years, rate_percent, legal_ref, is_vehicle, needs_tech, sort_order) values
  ('NHA1',  'Nhà, công trình cấp đặc biệt, cấp I', 'Nhà cửa, vật kiến trúc & hạ tầng', 'tscd_hh','TCHCKT','nhà',80,1.25,'PL I mục I',false,false,10),
  ('NHA2',  'Nhà, công trình cấp II',              'Nhà cửa, vật kiến trúc & hạ tầng', 'tscd_hh','TCHCKT','nhà',50,2,'PL I mục I',false,false,11),
  ('NHA3',  'Nhà, công trình cấp III',             'Nhà cửa, vật kiến trúc & hạ tầng', 'tscd_hh','TCHCKT','nhà',25,4,'PL I mục I',false,false,12),
  ('NHA4',  'Nhà, nhà xưởng cấp IV',               'Nhà cửa, vật kiến trúc & hạ tầng', 'tscd_hh','TCHCKT','nhà',15,6.67,'PL I mục I',false,false,13),
  ('VKT1',  'Bãi đỗ xe, kho, bể chứa, công trình điện', 'Nhà cửa, vật kiến trúc & hạ tầng', 'tscd_hh','TCHCKT','công trình',20,5,'PL I mục II',false,false,14),
  ('VKT2',  'Cổng, tường rào, vật kiến trúc khác', 'Nhà cửa, vật kiến trúc & hạ tầng', 'tscd_hh','TCHCKT','công trình',10,10,'PL I mục II',false,false,15),
  ('PCCC',  'Hệ thống PCCC',                       'Nhà cửa, vật kiến trúc & hạ tầng', 'tscd_hh','TCHCKT','hệ thống',5,20,'PL I mục V (máy móc, thiết bị khác)',false,true,16),
  ('MPD',   'Máy phát điện dự phòng',              'Nhà cửa, vật kiến trúc & hạ tầng', 'tscd_hh','TCHCKT','máy',5,20,'PL I mục V (máy móc, thiết bị khác)',false,true,17),
  ('MBOM',  'Máy bơm nước',                        'Nhà cửa, vật kiến trúc & hạ tầng', 'tscd_hh','TCHCKT','máy',8,12.5,'PL I mục V',false,true,18),
  ('MTB',   'Máy tính để bàn',                     'Thiết bị văn phòng & CNTT', 'tscd_hh','TCHCKT','bộ',7,14.29,'PL I mục V',false,false,20),
  ('LAP',   'Laptop, máy tính bảng',               'Thiết bị văn phòng & CNTT', 'tscd_hh','TCHCKT','chiếc',7,14.29,'PL I mục V',false,false,21),
  ('MIN',   'Máy in, photocopy, scan, hủy tài liệu','Thiết bị văn phòng & CNTT', 'tscd_hh','TCHCKT','chiếc',7,14.29,'PL I mục V',false,false,22),
  ('DTCD',  'Điện thoại cố định',                  'Thiết bị văn phòng & CNTT', 'ccdc','TCHCKT','chiếc',7,14.29,'PL I mục V',false,false,23),
  ('TVMC',  'Tivi, máy chiếu, màn hình',           'Thiết bị văn phòng & CNTT', 'tscd_hh','TCHCKT','chiếc',5,20,'PL I mục V (máy móc, thiết bị khác)',false,false,24),
  ('MANG',  'Thiết bị mạng, máy chủ',              'Thiết bị văn phòng & CNTT', 'tscd_hh','TCHCKT','chiếc',5,20,'PL I mục V (máy móc, thiết bị khác)',false,false,25),
  ('CAM',   'Camera an ninh, máy chấm công',       'Thiết bị văn phòng & CNTT', 'tscd_hh','TCHCKT','chiếc',5,20,'PL I mục V (máy móc, thiết bị khác)',false,false,26),
  ('BGLV',  'Bàn ghế làm việc, họp, tiếp khách',   'Nội thất & dụng cụ dùng chung', 'ccdc','TCHCKT','bộ',10,10,'PL I mục V',false,false,30),
  ('KET',   'Két sắt',                             'Nội thất & dụng cụ dùng chung', 'ccdc','TCHCKT','chiếc',10,10,'PL I mục V',false,false,31),
  ('TUHS',  'Tủ hồ sơ, tài liệu',                  'Nội thất & dụng cụ dùng chung', 'ccdc','TCHCKT','chiếc',8,12.5,'PL I mục V',false,false,32),
  ('DHKK',  'Điều hòa không khí',                  'Nội thất & dụng cụ dùng chung', 'tscd_hh','TCHCKT','bộ',8,12.5,'PL I mục V',false,false,33),
  ('BGHT',  'Bàn ghế hội trường, phòng ăn',        'Nội thất & dụng cụ dùng chung', 'ccdc','TCHCKT','bộ',8,12.5,'PL I mục V',false,false,34),
  ('GDUNG', 'Quạt, tủ lạnh, cây nước nóng lạnh',   'Nội thất & dụng cụ dùng chung', 'ccdc','TCHCKT','chiếc',5,20,'PL I mục V (máy móc, thiết bị khác)',false,false,35),
  ('XLT',   'Xe ô tô lễ tân, đối ngoại',           'Phương tiện vận tải', 'tscd_hh','KHDV','xe',15,6.67,'PL I mục III',true,true,40),
  ('XDV',   'Xe ô tô kinh doanh dịch vụ vận tải',  'Phương tiện vận tải', 'tscd_hh','KHDV','xe',15,6.67,'PL I mục III',true,true,41),
  ('XCT',   'Xe ô tô phục vụ công tác chung',      'Phương tiện vận tải', 'tscd_hh','KHDV','xe',15,6.67,'PL I mục III',true,true,42),
  ('PTK',   'Phương tiện vận tải khác',            'Phương tiện vận tải', 'tscd_hh','KHDV','chiếc',10,10,'PL I mục IV',false,true,43),
  ('GSHT',  'Giám sát hành trình, camera hành trình','Thiết bị theo xe', 'ccdc','KHDV','chiếc',5,20,'PL I mục V (máy móc, thiết bị khác)',false,true,44),
  ('BDAM',  'Bộ đàm liên lạc',                     'Thiết bị theo xe', 'ccdc','KHDV','chiếc',5,20,'PL I mục V (máy móc, thiết bị khác)',false,false,45),
  ('TBXE',  'Bình chữa cháy mini, đồ nghề theo xe','Thiết bị theo xe', 'ccdc','KHDV','bộ',5,20,'PL I mục V (máy móc, thiết bị khác)',false,false,46),
  ('CNAU',  'Cầu nâng ô tô',                       'Máy móc, thiết bị xưởng', 'tscd_hh','KTDV','chiếc',5,20,'PL I mục V (máy móc chuyên dùng khác)',false,true,50),
  ('MCD',   'Máy chẩn đoán, ra vào lốp, cân bằng động','Máy móc, thiết bị xưởng', 'tscd_hh','KTDV','máy',5,20,'PL I mục V (máy móc chuyên dùng khác)',false,true,51),
  ('MXU',   'Máy nén khí, hàn, rửa xe, kích, hút bụi','Máy móc, thiết bị xưởng', 'tscd_hh','KTDV','máy',5,20,'PL I mục V (máy móc chuyên dùng khác)',false,true,52),
  ('DCKT',  'Dụng cụ kỹ thuật, thiết bị đo lường', 'Dụng cụ & vật tư kỹ thuật', 'ccdc','KTDV','bộ',5,20,'PL I mục V (máy móc chuyên dùng khác)',false,true,53),
  ('VTL',   'Lốp, ắc quy, linh kiện giá trị cao',  'Dụng cụ & vật tư kỹ thuật', 'ccdc','KTDV','chiếc',null,null,'Theo dõi theo ngày lắp và km',false,true,54),
  ('PMEM',  'Phần mềm, bản quyền',                 'Tài sản vô hình', 'tscd_vh','TCHCKT','bản',null,null,'Khoản 2 Điều 13: theo quy định của Bộ chủ quản',false,false,60),
  ('QSDD',  'Quyền sử dụng đất',                   'Tài sản vô hình', 'tscd_vh','TCHCKT','thửa',null,0,'Điểm a khoản 3 Điều 11: không tính hao mòn',false,false,61),
  ('KHAC',  'Tài sản hữu hình khác',               'Khác', 'tscd_hh','TCHCKT','cái',8,12.5,'PL I mục VI',false,false,90)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------
-- 4. TÀI SẢN
-- ---------------------------------------------------------------------
create table if not exists public.assets (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  qr_token        text not null unique default substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 12),
  name            text not null check (length(trim(name)) between 1 and 250),
  category_id     uuid not null references public.asset_categories(id),
  kind            public.asset_kind not null,
  unit_code       text not null references public.asset_units(code),
  location        text,
  holder_employee_id uuid references public.employees(id) on delete set null,
  quantity        numeric(12,2) not null default 1 check (quantity > 0),
  uom             text not null default 'cái',
  brand           text, model text, serial_no text, country text,
  made_year       int check (made_year between 1950 and 2100),
  origin          public.asset_origin not null default 'so_cu',
  funding         public.asset_funding not null default 'nsnn',
  acquired_date   date,
  in_use_date     date,
  original_cost   numeric(18,0) not null default 0 check (original_cost >= 0),   -- tổng nguyên giá cả dòng
  -- Hao mòn/khấu hao
  dep_mode        public.asset_dep_mode not null default 'hao_mon',
  life_years      numeric(5,2) check (life_years > 0),
  rate_percent    numeric(6,3) check (rate_percent >= 0 and rate_percent <= 100),
  business_percent numeric(5,2) not null default 0 check (business_percent between 0 and 100),
  opening_accum   numeric(18,0) check (opening_accum >= 0),  -- hao mòn luỹ kế đến 31/12 opening_year
  opening_year    int check (opening_year between 1990 and 2100),
  is_transition   boolean not null default false,  -- K1 Điều 18 TT 141: thời gian/tỷ lệ đổi so với TT 23/2023
  life_extended   boolean not null default false,  -- đã nâng cấp theo dự án (K6 Điều 14)
  status          public.asset_status not null default 'dang_dung',
  status_note     text,
  reduced_date    date,
  added_session_id uuid,
  note            text,
  created_at      timestamptz not null default now(),
  created_by      uuid references public.users(id) on delete set null,
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.users(id) on delete set null,
  check (opening_accum is null or opening_year is not null),
  check (opening_accum is null or opening_accum <= original_cost)
);
create index if not exists idx_assets_unit on public.assets(unit_code, status);
create index if not exists idx_assets_category on public.assets(category_id);
create index if not exists idx_assets_holder on public.assets(holder_employee_id) where holder_employee_id is not null;

create table if not exists public.asset_vehicle_details (
  asset_id          uuid primary key references public.assets(id) on delete cascade,
  vehicle_id        uuid unique references public.vehicles(id) on delete set null,
  plate_number      text not null,
  plate_normalized  text generated always as (upper(regexp_replace(plate_number, '[^0-9A-Za-z]', '', 'g'))) stored unique,
  vin               text, engine_no text,
  seat_count        int check (seat_count between 2 and 60),
  dk_expiry         date,   -- hạn đăng kiểm
  tnds_expiry       date,   -- hạn bảo hiểm TNDS
  vc_expiry         date,   -- hạn bảo hiểm vật chất
  fuel_norm         numeric(6,2) check (fuel_norm > 0),
  odometer_km       numeric(10,1) check (odometer_km >= 0),
  odometer_at       date
);

create table if not exists public.asset_files (
  id            uuid primary key default gen_random_uuid(),
  asset_id      uuid not null references public.assets(id) on delete cascade,
  doc_type      text not null check (doc_type in ('dang_ky_xe','dang_kiem','hoa_don','quyet_dinh','bien_ban','anh','khac')),
  file_name     text not null check (length(trim(file_name)) between 1 and 255),
  storage_path  text not null unique,
  file_size     bigint,
  uploaded_by   uuid default auth.uid() references public.users(id) on delete set null,
  uploaded_at   timestamptz not null default now()
);
create index if not exists idx_asset_files on public.asset_files(asset_id);

-- ---------------------------------------------------------------------
-- 5. KIỂM KÊ (tạo trước để biến động tham chiếu)
-- ---------------------------------------------------------------------
create table if not exists public.asset_inv_sessions (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  name         text not null check (length(trim(name)) between 1 and 200),
  year         int not null check (year between 2020 and 2100),
  count_date   date not null,                    -- ngày chốt số liệu (thường 31/12)
  start_date   date not null, end_date date not null,
  decision_no  text, decision_date date,
  status       public.asset_inv_status not null default 'chuan_bi',
  note         text, cancel_reason text,
  snapshot_at  timestamptz, locked_at timestamptz,
  created_at   timestamptz not null default now(),
  created_by   uuid references public.users(id) on delete set null,
  check (end_date >= start_date)
);
create unique index if not exists uq_asset_inv_active on public.asset_inv_sessions((1))
  where status in ('chuan_bi','dang_kiem_ke','doi_soat');

create table if not exists public.asset_inv_members (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null references public.asset_inv_sessions(id) on delete cascade,
  user_id      uuid references public.users(id) on delete set null,
  full_name    text not null check (length(trim(full_name)) between 1 and 120),
  position     text,
  duty         text not null default 'uy_vien' check (duty in ('chu_tich','to_truong','thu_ky','uy_vien')),
  unit_code    text references public.asset_units(code),   -- NULL = kiểm kê cả 3 khối
  sort_order   int not null default 0
);
create unique index if not exists uq_asset_inv_member on public.asset_inv_members(session_id, user_id) where user_id is not null;

create table if not exists public.asset_inv_snapshots (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references public.asset_inv_sessions(id) on delete cascade,
  asset_id       uuid not null references public.assets(id),
  is_added       boolean not null default false,   -- tài sản ghi tăng trong đợt, chốt lúc khoá kỳ
  unit_code      text not null references public.asset_units(code),
  code text not null, name text not null, category_name text not null, group_name text not null,
  kind public.asset_kind not null, uom text not null, quantity numeric(12,2) not null,
  original_cost numeric(18,0) not null, accum numeric(18,0) not null,
  funding public.asset_funding not null, origin public.asset_origin not null,
  location text, holder_name text, plate_number text,
  is_vehicle boolean not null, needs_tech boolean not null,
  asset_status public.asset_status not null,
  pre_mark       public.asset_inv_result check (pre_mark in ('cong_tac','nam_xuong')),
  pre_mark_note  text,
  pre_mark_by    uuid references public.users(id) on delete set null,
  unique (session_id, asset_id)
);
create index if not exists idx_asset_inv_snap on public.asset_inv_snapshots(session_id, unit_code);

create table if not exists public.asset_inv_records (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references public.asset_inv_sessions(id) on delete cascade,
  asset_id      uuid not null references public.assets(id),
  result        public.asset_inv_result not null,
  counted_qty   numeric(12,2) not null check (counted_qty >= 0),
  found_location text,
  odometer_km   numeric(10,1) check (odometer_km >= 0),
  odometer_warn text,
  photo_path    text,
  note          text,
  via_qr        boolean not null default false,
  counted_by    uuid references public.users(id) on delete set null,
  counted_at    timestamptz not null default now(),
  tech_ok       boolean,          -- KT-DV: true = xác nhận hỏng, false = còn dùng được
  tech_note     text, tech_by uuid references public.users(id) on delete set null, tech_at timestamptz,
  settle        public.asset_inv_settle, settle_note text,
  settle_by     uuid references public.users(id) on delete set null, settle_at timestamptz,
  unique (session_id, asset_id)
);

create table if not exists public.asset_inv_signatures (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references public.asset_inv_sessions(id) on delete cascade,
  unit_code     text references public.asset_units(code),   -- NULL = Ban Giám đốc khoá kỳ
  user_id       uuid not null references public.users(id),
  signer_name   text not null,
  signed_at     timestamptz not null default now(),
  client_ip     text, user_agent text,
  totals        jsonb not null,
  data_hash     text not null,
  revoked_at    timestamptz, revoked_by uuid references public.users(id) on delete set null, revoke_reason text
);
create unique index if not exists uq_asset_inv_sign on public.asset_inv_signatures(session_id, coalesce(unit_code, '')) where revoked_at is null;

alter table public.assets drop constraint if exists assets_added_session_fk;
alter table public.assets add constraint assets_added_session_fk foreign key (added_session_id) references public.asset_inv_sessions(id) on delete set null;

-- ---------------------------------------------------------------------
-- 6. BIẾN ĐỘNG + BẢO DƯỠNG/SỬA CHỮA + HAO MÒN
-- ---------------------------------------------------------------------
create sequence if not exists public.asset_move_seq;
create table if not exists public.asset_movements (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,
  asset_id       uuid not null references public.assets(id) on delete cascade,
  move_type      public.asset_move_type not null,
  status         public.asset_move_status not null default 'cho_duyet',
  from_unit      text references public.asset_units(code),
  to_unit        text references public.asset_units(code),
  from_holder    uuid references public.employees(id) on delete set null,
  to_holder      uuid references public.employees(id) on delete set null,
  old_cost       numeric(18,0), new_cost numeric(18,0) check (new_cost >= 0),
  extend_life    boolean not null default false,
  reduce_kind    text check (reduce_kind in ('thanh_ly','dieu_chuyen_ngoai','mat_huy_hoai','khac')),
  decision_no    text, decision_date date,
  effective_date date not null default (now() at time zone 'Asia/Ho_Chi_Minh')::date,
  reason         text,
  session_id     uuid references public.asset_inv_sessions(id) on delete set null,
  tech_by        uuid references public.users(id) on delete set null, tech_at timestamptz, tech_note text,
  requested_by   uuid references public.users(id) on delete set null,
  requested_at   timestamptz not null default now(),
  decided_by     uuid references public.users(id) on delete set null,
  decided_at     timestamptz, decide_note text
);
create index if not exists idx_asset_moves_asset on public.asset_movements(asset_id, requested_at desc);
create unique index if not exists uq_asset_moves_pending on public.asset_movements(asset_id, move_type) where status = 'cho_duyet';

create table if not exists public.asset_service_logs (
  id            uuid primary key default gen_random_uuid(),
  asset_id      uuid not null references public.assets(id) on delete cascade,
  kind          text not null check (kind in ('bao_hong','bao_duong','sua_chua','nang_cap')),
  status        text not null default 'moi' check (status in ('moi','dang_xu_ly','xong','huy')),
  log_date      date not null default (now() at time zone 'Asia/Ho_Chi_Minh')::date,
  description   text not null check (length(trim(description)) between 1 and 2000),
  cost          numeric(18,0) check (cost >= 0),
  vendor        text, odometer_km numeric(10,1) check (odometer_km >= 0),
  next_due_date date,
  result_note   text,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.users(id) on delete set null
);
create index if not exists idx_asset_service on public.asset_service_logs(asset_id, log_date desc);

create table if not exists public.asset_dep_years (
  year       int primary key check (year between 2020 and 2100),
  id         uuid not null default gen_random_uuid() unique,
  status     text not null default 'nhap' check (status in ('nhap','da_chot')),
  calculated_at timestamptz, calculated_by uuid references public.users(id) on delete set null,
  closed_at  timestamptz, closed_by uuid references public.users(id) on delete set null,
  reopen_reason text
);
create table if not exists public.asset_dep_entries (
  year        int not null references public.asset_dep_years(year) on delete cascade,
  asset_id    uuid not null references public.assets(id),
  unit_code   text not null, code text not null, name text not null, category_name text not null,
  kind        public.asset_kind not null, funding public.asset_funding not null,
  dep_mode    public.asset_dep_mode not null,
  cost        numeric(18,0) not null,
  rate_percent numeric(8,4), life_years numeric(5,2),
  accum_begin numeric(18,0) not null,
  hao_mon     numeric(18,0) not null default 0,
  khau_hao    numeric(18,0) not null default 0,
  accum_end   numeric(18,0) not null,
  residual    numeric(18,0) not null,
  note        text,
  issue       text,          -- thiếu dữ liệu: phải bổ sung trước khi chốt
  primary key (year, asset_id)
);

-- ---------------------------------------------------------------------
-- 7. HÀM PHỤ
-- ---------------------------------------------------------------------
create or replace function public.asset__today() returns date language sql stable as $$
  select (now() at time zone 'Asia/Ho_Chi_Minh')::date $$;

create or replace function public.asset__user_name(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(e.ho_ten, 'Tài khoản ' || right(u.cccd, 4))
    from public.users u left join public.employees e on e.id = u.employee_id where u.id = p $$;

create or replace function public.asset__active_session() returns public.asset_inv_sessions
language sql stable security definer set search_path = public as $$
  select * from public.asset_inv_sessions where status in ('dang_kiem_ke','doi_soat') limit 1 $$;

create or replace function public.asset__unit_signed(p_session uuid, p_unit text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.asset_inv_signatures
                  where session_id = p_session and unit_code = p_unit and revoked_at is null) $$;

create or replace function public.asset__accum(p_asset uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select e.accum_end from public.asset_dep_entries e join public.asset_dep_years y on y.year = e.year
      where e.asset_id = p_asset and y.status = 'da_chot' order by e.year desc limit 1),
    (select a.opening_accum from public.assets a where a.id = p_asset), 0) $$;

create or replace function public.asset_inv_is_member(p_session uuid, p_unit text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.asset_inv_members m join public.users u on u.id = m.user_id
                  where m.session_id = p_session and m.user_id = auth.uid() and u.is_active
                    and (p_unit is null or m.unit_code is null or m.unit_code = p_unit)) $$;

-- Xem tài sản: BGĐ, quản trị, KT-DV xem hết; khối khác xem tài sản khối mình;
-- người giữ xem tài sản mình giữ; tổ kiểm kê xem trong thời gian đợt đang mở.
create or replace function public.asset_can_read(p_unit text, p_holder uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.asset_has_role('bgd') or public.asset_has_role('quan_tri')
      or public.asset_in_unit('KTDV') or public.asset_in_unit(p_unit)
      or (p_holder is not null and p_holder = public.current_employee_id())
      or exists (select 1 from public.asset_inv_sessions s
                  where s.status in ('dang_kiem_ke','doi_soat') and public.asset_inv_is_member(s.id, p_unit)) $$;

create or replace function public.asset_can_read_id(p_asset uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.asset_can_read(a.unit_code, a.holder_employee_id) from public.assets a where a.id = p_asset), false) $$;

create or replace function public.asset__uuid(p text) returns uuid language plpgsql immutable as $$
begin return p::uuid; exception when others then return null; end $$;

-- ---------------------------------------------------------------------
-- 8. TRIGGER
-- ---------------------------------------------------------------------
-- 8a. Bảo vệ số liệu tài sản: khối, trạng thái giảm, nguyên giá đã vào sổ chỉ đổi qua biến động
create or replace function public.assets_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  s public.asset_inv_sessions;
  v_rpc boolean := coalesce(current_setting('v75.asset_rpc', true), '') = '1';
  v_dep boolean;
begin
  s := public.asset__active_session();
  if tg_op = 'INSERT' then
    new.created_at := now(); new.created_by := auth.uid();
    new.updated_at := now(); new.updated_by := auth.uid();
    if new.status = 'da_giam' then raise exception 'Không thêm tài sản ở trạng thái đã giảm.' using errcode = '22023'; end if;
    new.added_session_id := s.id;
    if s.id is not null and public.asset__unit_signed(s.id, new.unit_code) then
      raise exception 'Phòng này đã ký chốt kiểm kê. Thu hồi chữ ký trước khi ghi tăng thêm.' using errcode = '55000';
    end if;
    return new;
  end if;
  new.created_at := old.created_at; new.created_by := old.created_by; new.qr_token := old.qr_token;
  new.added_session_id := old.added_session_id;
  new.updated_at := now(); new.updated_by := auth.uid();
  if v_rpc then return new; end if;

  if new.status is distinct from old.status and (new.status = 'da_giam' or old.status = 'da_giam') then
    raise exception 'Ghi giảm tài sản phải qua phiếu Ghi giảm được duyệt.' using errcode = '42501';
  end if;
  if old.status = 'da_giam' then raise exception 'Tài sản đã ghi giảm, không sửa được.' using errcode = '55000'; end if;

  if (new.unit_code, new.original_cost, new.quantity, new.kind, new.name, new.code)
     is distinct from (old.unit_code, old.original_cost, old.quantity, old.kind, old.name, old.code) then
    if s.id is not null and (public.asset__unit_signed(s.id, old.unit_code) or public.asset__unit_signed(s.id, new.unit_code)) then
      raise exception 'Phòng này đã ký chốt kiểm kê, không sửa được số liệu sổ sách.' using errcode = '55000';
    end if;
  end if;
  select exists (select 1 from public.asset_dep_entries e join public.asset_dep_years y on y.year = e.year
                  where e.asset_id = old.id and y.status = 'da_chot') into v_dep;
  if (new.opening_accum, new.opening_year) is distinct from (old.opening_accum, old.opening_year) then
    if v_dep then raise exception 'Sổ hao mòn đã chốt: không sửa hao mòn luỹ kế đầu kỳ.' using errcode = '55000'; end if;
    if s.id is not null and old.added_session_id is distinct from s.id then
      raise exception 'Đang trong đợt kiểm kê: bổ sung hao mòn đầu kỳ sau khi khoá kỳ.' using errcode = '55000';
    end if;
  end if;
  if (new.unit_code, new.original_cost, new.quantity) is distinct from (old.unit_code, old.original_cost, old.quantity)
     and (v_dep or exists (select 1 from public.asset_inv_snapshots sn join public.asset_inv_sessions ss on ss.id = sn.session_id
                            where sn.asset_id = old.id and ss.status <> 'huy')) then
    raise exception 'Tài sản đã vào kỳ kiểm kê hoặc sổ hao mòn đã chốt: đổi phòng, nguyên giá, số lượng phải lập phiếu biến động.' using errcode = '55000';
  end if;
  return new;
end $$;
drop trigger if exists trg_assets_guard on public.assets;
create trigger trg_assets_guard before insert or update on public.assets
  for each row execute function public.assets_guard();

-- 8b. Tự nối xe với danh mục Vận tải theo biển số (cả 2 chiều)
create or replace function public.asset_vehicle_link() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.vehicle_id is null then
    select v.id into new.vehicle_id from public.vehicles v
     where v.plate_normalized = upper(regexp_replace(new.plate_number, '[^0-9A-Za-z]', '', 'g'))
       and v.deleted_at is null and v.ownership = 'v75'
       and not exists (select 1 from public.asset_vehicle_details d where d.vehicle_id = v.id and d.asset_id <> new.asset_id);
  end if;
  return new;
end $$;
drop trigger if exists trg_asset_vehicle_link on public.asset_vehicle_details;
create trigger trg_asset_vehicle_link before insert or update on public.asset_vehicle_details
  for each row execute function public.asset_vehicle_link();

create or replace function public.asset_vehicle_link_back() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.ownership = 'v75' and new.deleted_at is null then
    update public.asset_vehicle_details set vehicle_id = new.id
     where vehicle_id is null and plate_normalized = new.plate_normalized;
  end if;
  return null;
end $$;
drop trigger if exists trg_vehicles_asset_link on public.vehicles;
create trigger trg_vehicles_asset_link after insert or update of plate_number on public.vehicles
  for each row execute function public.asset_vehicle_link_back();

-- 8c. Kỳ kiểm kê đã khoá thì không ai sửa được (kể cả service role)
create or replace function public.asset_inv_locked_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_s uuid; v_st public.asset_inv_status;
begin
  if tg_table_name = 'asset_inv_sessions' then
    if old.status = 'da_khoa' then
      raise exception 'Kỳ kiểm kê đã khoá, không sửa hoặc xoá được.' using errcode = '55000';
    end if;
  else
    v_s := case when tg_op = 'INSERT' then new.session_id else old.session_id end;
    select status into v_st from public.asset_inv_sessions where id = v_s;
    if v_st = 'da_khoa' then
      raise exception 'Kỳ kiểm kê đã khoá, không sửa hoặc xoá được.' using errcode = '55000';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
do $$
declare t text;
begin
  execute 'drop trigger if exists trg_inv_lock on public.asset_inv_sessions';
  execute 'create trigger trg_inv_lock before update or delete on public.asset_inv_sessions for each row execute function public.asset_inv_locked_guard()';
  foreach t in array array['asset_inv_members','asset_inv_snapshots','asset_inv_records','asset_inv_signatures'] loop
    execute format('drop trigger if exists trg_inv_lock on public.%I', t);
    execute format('create trigger trg_inv_lock before insert or update or delete on public.%I for each row execute function public.asset_inv_locked_guard()', t);
  end loop;
end $$;

-- 8d. Năm hao mòn đã chốt thì không sửa
create or replace function public.asset_dep_locked_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_y int;
begin
  v_y := case when tg_op = 'INSERT' then new.year else old.year end;
  if exists (select 1 from public.asset_dep_years where year = v_y and status = 'da_chot') then
    raise exception 'Số liệu hao mòn năm % đã chốt.', v_y using errcode = '55000';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_dep_lock on public.asset_dep_entries;
create trigger trg_dep_lock before insert or update or delete on public.asset_dep_entries
  for each row execute function public.asset_dep_locked_guard();

-- 8e. Nhật ký (activity_logs)
do $$
declare t text;
begin
  foreach t in array array['asset_user_roles','asset_categories','assets','asset_files','asset_movements',
                           'asset_service_logs','asset_dep_years','asset_inv_sessions','asset_inv_records','asset_inv_signatures'] loop
    execute format('drop trigger if exists trg_audit_%s_ins on public.%I', t, t);
    execute format('create trigger trg_audit_%s_ins after insert on public.%I for each row execute function public.audit_row()', t, t);
    execute format('drop trigger if exists trg_audit_%s_upd on public.%I', t, t);
    execute format('create trigger trg_audit_%s_upd after update on public.%I for each row when (old.* is distinct from new.*) execute function public.audit_row()', t, t);
    execute format('drop trigger if exists trg_audit_%s_del on public.%I', t, t);
    execute format('create trigger trg_audit_%s_del after delete on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 9. RPC: QUYỀN, DANH BẠ, DANH SÁCH
-- ---------------------------------------------------------------------
create or replace function public.asset_my_context() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'is_admin', coalesce(public.is_admin_he_thong(), false),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('role', r.role, 'unit_code', r.unit_code))
                         from public.asset_user_roles r where r.user_id = auth.uid()), '[]'::jsonb),
    'is_member', exists (select 1 from public.asset_inv_sessions s
                          where s.status in ('dang_kiem_ke','doi_soat') and public.asset_inv_is_member(s.id)),
    'is_holder', exists (select 1 from public.assets a
                          where a.holder_employee_id = public.current_employee_id() and a.status <> 'da_giam')) $$;

create or replace function public.asset_people()
returns table (employee_id uuid, user_id uuid, ho_ten text, chuc_vu text, dept_name text, unit_code text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.asset_is_staff() then raise exception 'Không có quyền.' using errcode = '42501'; end if;
  return query
    select e.id, u.id, e.ho_ten::text, e.chuc_vu::text, d.name::text, ud.unit_code
      from public.employees e
      left join public.users u on u.employee_id = e.id and u.is_active
      left join public.departments d on d.id = e.department_id
      left join public.asset_unit_departments ud on ud.department_id = e.department_id
     where e.status = 'dang_lam_viec'
     order by e.ho_ten;
end $$;

create or replace function public.asset_roles_list()
returns table (id uuid, user_id uuid, ho_ten text, dept_name text, role public.asset_role, unit_code text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.asset_is_staff() then raise exception 'Không có quyền.' using errcode = '42501'; end if;
  return query
    select r.id, r.user_id, public.asset__user_name(r.user_id), d.name::text, r.role, r.unit_code
      from public.asset_user_roles r join public.users u on u.id = r.user_id
      left join public.departments d on d.id = u.department_id order by r.role, r.unit_code;
end $$;

-- Danh sách tài sản kèm giá trị còn lại + số liệu xe (ưu tiên dữ liệu Vận tải khi đã nối)
create or replace function public.asset_list()
returns table (
  id uuid, code text, qr_token text, name text, category_id uuid, category_code text, category_name text, group_name text,
  kind public.asset_kind, unit_code text, location text, holder_employee_id uuid, holder_name text,
  quantity numeric, uom text, brand text, model text, serial_no text, country text, made_year int,
  origin public.asset_origin, funding public.asset_funding, acquired_date date, in_use_date date,
  original_cost numeric, accum numeric, residual numeric,
  dep_mode public.asset_dep_mode, life_years numeric, rate_percent numeric, business_percent numeric,
  opening_accum numeric, opening_year int, is_transition boolean, life_extended boolean,
  status public.asset_status, status_note text, reduced_date date, note text, created_at timestamptz,
  is_vehicle boolean, needs_tech boolean, vehicle_id uuid, plate_number text, vin text, engine_no text, seat_count int,
  dk_expiry date, tnds_expiry date, vc_expiry date, fuel_norm numeric, odometer_km numeric, next_service_date date)
language sql stable security definer set search_path = public as $$
  select a.id, a.code, a.qr_token, a.name, a.category_id, c.code, c.name, c.group_name,
         a.kind, a.unit_code, a.location, a.holder_employee_id, e.ho_ten::text,
         a.quantity, a.uom, coalesce(a.brand, v.brand::text), coalesce(a.model, v.model::text), a.serial_no, a.country, coalesce(a.made_year, v.manufacture_year::int),
         a.origin, a.funding, a.acquired_date, a.in_use_date,
         a.original_cost, x.accum, a.original_cost - x.accum,
         a.dep_mode, a.life_years, a.rate_percent, a.business_percent, a.opening_accum, a.opening_year, a.is_transition, a.life_extended,
         a.status, a.status_note, a.reduced_date, a.note, a.created_at,
         c.is_vehicle, c.needs_tech, vd.vehicle_id, vd.plate_number, coalesce(vd.vin, v.vin::text), coalesce(vd.engine_no, v.engine_no::text),
         coalesce(vd.seat_count, v.seat_count::int),
         case when vd.vehicle_id is null then vd.dk_expiry   else coalesce((select expiry from public.tms_vehicle_doc_expiry(vd.vehicle_id, 'dang_kiem')), vd.dk_expiry) end,
         case when vd.vehicle_id is null then vd.tnds_expiry else coalesce((select expiry from public.tms_vehicle_doc_expiry(vd.vehicle_id, 'bh_tnds')), vd.tnds_expiry) end,
         case when vd.vehicle_id is null then vd.vc_expiry   else coalesce((select expiry from public.tms_vehicle_doc_expiry(vd.vehicle_id, 'bh_vat_chat')), vd.vc_expiry) end,
         vd.fuel_norm,
         greatest(vd.odometer_km, case when vd.vehicle_id is not null then public.tms_vehicle_current_km(vd.vehicle_id) end),
         (select l.next_due_date from public.asset_service_logs l where l.asset_id = a.id and l.status = 'xong' and l.next_due_date is not null
           order by l.log_date desc, l.created_at desc limit 1)
    from public.assets a
    join public.asset_categories c on c.id = a.category_id
    left join public.employees e on e.id = a.holder_employee_id
    left join public.asset_vehicle_details vd on vd.asset_id = a.id
    left join public.vehicles v on v.id = vd.vehicle_id
    cross join lateral (select least(public.asset__accum(a.id), a.original_cost) as accum) x
   where public.asset_can_read(a.unit_code, a.holder_employee_id)
   order by a.code $$;

-- ---------------------------------------------------------------------
-- 10. RPC: GHI TĂNG / SỬA HỒ SƠ
-- ---------------------------------------------------------------------
create or replace function public.asset_next_code(p_category uuid) returns text
language sql volatile security definer set search_path = public as $$
  select c.code || '-' || lpad((coalesce(max(substring(a.code from '-([0-9]+)$')::int), 0) + 1)::text, 4, '0')
    from public.asset_categories c
    left join public.assets a on a.code ~ ('^' || c.code || '-[0-9]{4}$')
   where c.id = p_category group by c.code $$;

-- p: các cột của assets; p->'vehicle': các cột asset_vehicle_details. Không có id = ghi tăng.
create or replace function public.asset_save(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  r public.assets; c public.asset_categories; vj jsonb := p->'vehicle'; v_new boolean;
begin
  if not public.asset_has_role('quan_tri') then
    raise exception 'Chỉ Phòng TCHC-KT (quản trị tài sản) được lập hồ sơ tài sản.' using errcode = '42501';
  end if;
  v_new := v_id is null;
  if v_new then
    r := jsonb_populate_record(null::public.assets, '{}'::jsonb);
  else
    select * into r from public.assets where id = v_id for update;
    if not found then raise exception 'Không tìm thấy tài sản.' using errcode = 'P0002'; end if;
  end if;
  r := jsonb_populate_record(r, p - array['id','vehicle','qr_token','added_session_id','created_at','created_by','updated_at','updated_by','reduced_date']);
  select * into c from public.asset_categories where id = r.category_id;
  if not found then raise exception 'Chưa chọn loại tài sản.' using errcode = '22023'; end if;
  r.name := trim(r.name);
  r.kind := coalesce(r.kind, c.kind); r.unit_code := coalesce(r.unit_code, c.default_unit);
  r.uom := coalesce(nullif(trim(r.uom), ''), c.uom); r.quantity := coalesce(r.quantity, 1);
  r.original_cost := coalesce(r.original_cost, 0);
  r.origin := coalesce(r.origin, 'so_cu'); r.funding := coalesce(r.funding, 'nsnn');
  r.status := coalesce(r.status, 'dang_dung');
  r.business_percent := coalesce(r.business_percent, 0);
  r.is_transition := coalesce(r.is_transition, false); r.life_extended := coalesce(r.life_extended, false);
  r.dep_mode := coalesce(r.dep_mode, 'hao_mon');
  if r.kind = 'ccdc' then r.dep_mode := 'khong_tinh'; end if;
  if r.dep_mode in ('hao_mon','hon_hop') then
    r.life_years := coalesce(r.life_years, c.life_years); r.rate_percent := coalesce(r.rate_percent, c.rate_percent);
  end if;
  if c.is_vehicle and coalesce(trim(vj->>'plate_number'), '') = ''
     and not exists (select 1 from public.asset_vehicle_details where asset_id = v_id) then
    raise exception 'Xe ô tô phải có biển kiểm soát.' using errcode = '22023';
  end if;

  if v_new then
    perform pg_advisory_xact_lock(hashtext('asset_code'));
    r.code := coalesce(nullif(upper(trim(r.code)), ''), public.asset_next_code(r.category_id));
    insert into public.assets (code, name, category_id, kind, unit_code, location, holder_employee_id, quantity, uom, brand, model, serial_no, country,
      made_year, origin, funding, acquired_date, in_use_date, original_cost, dep_mode, life_years, rate_percent, business_percent,
      opening_accum, opening_year, is_transition, life_extended, status, status_note, note)
    values (r.code, r.name, r.category_id, r.kind, r.unit_code, r.location, r.holder_employee_id, r.quantity, r.uom, r.brand, r.model, r.serial_no, r.country,
      r.made_year, r.origin, r.funding, r.acquired_date, r.in_use_date, r.original_cost, r.dep_mode, r.life_years, r.rate_percent, r.business_percent,
      r.opening_accum, r.opening_year, r.is_transition, r.life_extended, r.status, r.status_note, r.note)
    returning * into r;
    v_id := r.id;
    if r.origin <> 'so_cu' then
      insert into public.asset_movements (code, asset_id, move_type, status, to_unit, to_holder, new_cost, effective_date, reason, session_id, requested_by, decided_by, decided_at, decision_no)
      values ('GT-' || lpad(nextval('public.asset_move_seq')::text, 5, '0'), v_id, 'ghi_tang', 'da_duyet', r.unit_code, r.holder_employee_id, r.original_cost,
              coalesce(r.in_use_date, public.asset__today()), r.note, r.added_session_id, auth.uid(), auth.uid(), now(), nullif(p->>'decision_no', ''));
    end if;
  else
    update public.assets set code = upper(trim(r.code)), name = r.name, category_id = r.category_id, kind = r.kind, unit_code = r.unit_code, location = r.location,
      quantity = r.quantity, uom = r.uom, brand = r.brand, model = r.model, serial_no = r.serial_no, country = r.country, made_year = r.made_year,
      origin = r.origin, funding = r.funding, acquired_date = r.acquired_date, in_use_date = r.in_use_date, original_cost = r.original_cost,
      dep_mode = r.dep_mode, life_years = r.life_years, rate_percent = r.rate_percent, business_percent = r.business_percent,
      opening_accum = r.opening_accum, opening_year = r.opening_year, is_transition = r.is_transition,
      status = r.status, status_note = r.status_note, note = r.note
     where id = v_id;
  end if;

  if c.is_vehicle and vj is not null and jsonb_typeof(vj) = 'object' and coalesce(trim(vj->>'plate_number'), '') <> '' then
    insert into public.asset_vehicle_details (asset_id, plate_number, vin, engine_no, seat_count, dk_expiry, tnds_expiry, vc_expiry, fuel_norm, odometer_km, odometer_at)
    values (v_id, trim(vj->>'plate_number'), nullif(vj->>'vin', ''), nullif(vj->>'engine_no', ''), nullif(vj->>'seat_count', '')::int,
            nullif(vj->>'dk_expiry', '')::date, nullif(vj->>'tnds_expiry', '')::date, nullif(vj->>'vc_expiry', '')::date,
            nullif(vj->>'fuel_norm', '')::numeric, nullif(vj->>'odometer_km', '')::numeric, public.asset__today())
    on conflict (asset_id) do update set plate_number = excluded.plate_number, vin = excluded.vin, engine_no = excluded.engine_no,
      seat_count = excluded.seat_count, dk_expiry = excluded.dk_expiry, tnds_expiry = excluded.tnds_expiry, vc_expiry = excluded.vc_expiry,
      fuel_norm = excluded.fuel_norm, odometer_km = coalesce(excluded.odometer_km, asset_vehicle_details.odometer_km),
      odometer_at = case when excluded.odometer_km is distinct from asset_vehicle_details.odometer_km then excluded.odometer_at else asset_vehicle_details.odometer_at end;
  end if;
  return v_id;
end $$;

-- Xoá hồ sơ nhập nhầm: chỉ khi chưa phát sinh kiểm kê/hao mòn chốt/biến động khác ghi tăng
create or replace function public.asset_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.asset_has_role('quan_tri') then raise exception 'Không có quyền.' using errcode = '42501'; end if;
  if exists (select 1 from public.asset_inv_snapshots where asset_id = p_id)
     or exists (select 1 from public.asset_inv_records where asset_id = p_id)
     or exists (select 1 from public.asset_dep_entries e join public.asset_dep_years y on y.year = e.year where e.asset_id = p_id and y.status = 'da_chot')
     or exists (select 1 from public.asset_movements where asset_id = p_id and move_type <> 'ghi_tang') then
    raise exception 'Tài sản đã phát sinh kiểm kê, hao mòn hoặc biến động: phải lập phiếu Ghi giảm, không xoá.' using errcode = '55000';
  end if;
  delete from public.asset_dep_entries where asset_id = p_id;
  delete from public.assets where id = p_id;
end $$;

-- KH-ĐV / KT-DV cập nhật km, hạn giấy tờ xe chưa nối Vận tải; nằm xưởng / ra xưởng
create or replace function public.asset_vehicle_update(p_asset uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare a public.assets; d public.asset_vehicle_details; v_km numeric := nullif(p->>'odometer_km', '')::numeric;
begin
  select * into a from public.assets where id = p_asset and status <> 'da_giam' for update;
  if not found then raise exception 'Không tìm thấy tài sản.' using errcode = 'P0002'; end if;
  if not (public.asset_has_role('quan_tri') or public.asset_in_unit('KTDV') or public.asset_in_unit(a.unit_code)) then
    raise exception 'Không có quyền cập nhật xe này.' using errcode = '42501';
  end if;
  select * into d from public.asset_vehicle_details where asset_id = p_asset for update;
  if not found then raise exception 'Tài sản này không phải xe.' using errcode = '22023'; end if;
  if v_km is not null and d.odometer_km is not null and v_km < d.odometer_km then
    raise exception 'Số km % nhỏ hơn lần ghi trước (% km).', v_km, d.odometer_km using errcode = '22023';
  end if;
  update public.asset_vehicle_details set
    odometer_km = coalesce(v_km, odometer_km), odometer_at = case when v_km is not null then public.asset__today() else odometer_at end,
    dk_expiry   = case when p ? 'dk_expiry'   then nullif(p->>'dk_expiry', '')::date   else dk_expiry end,
    tnds_expiry = case when p ? 'tnds_expiry' then nullif(p->>'tnds_expiry', '')::date else tnds_expiry end,
    vc_expiry   = case when p ? 'vc_expiry'   then nullif(p->>'vc_expiry', '')::date   else vc_expiry end
   where asset_id = p_asset;
end $$;

create or replace function public.asset_set_status(p_asset uuid, p_status public.asset_status, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.assets;
begin
  select * into a from public.assets where id = p_asset for update;
  if not found or a.status = 'da_giam' then raise exception 'Không tìm thấy tài sản đang quản lý.' using errcode = 'P0002'; end if;
  if p_status = 'da_giam' then raise exception 'Ghi giảm phải qua phiếu được duyệt.' using errcode = '42501'; end if;
  if not (public.asset_has_role('quan_tri') or public.asset_in_unit('KTDV') or public.asset_in_unit(a.unit_code)) then
    raise exception 'Không có quyền đổi trạng thái tài sản này.' using errcode = '42501';
  end if;
  if p_status = 'cho_thanh_ly' and not (public.asset_has_role('quan_tri') or public.asset_in_unit('KTDV')) then
    raise exception 'Chỉ KT-DV hoặc TCHC-KT chuyển tài sản sang chờ thanh lý.' using errcode = '42501';
  end if;
  if p_status <> 'dang_dung' and coalesce(trim(p_note), '') = '' then raise exception 'Phải ghi lý do.' using errcode = '22023'; end if;
  update public.assets set status = p_status, status_note = nullif(trim(p_note), '') where id = p_asset;
end $$;

-- ---------------------------------------------------------------------
-- 11. RPC: BIẾN ĐỘNG
-- ---------------------------------------------------------------------
create or replace function public.asset__move_apply(p_move uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.asset_movements;
begin
  select * into m from public.asset_movements where id = p_move;
  perform set_config('v75.asset_rpc', '1', true);
  if m.move_type = 'ban_giao' then
    update public.assets set holder_employee_id = m.to_holder where id = m.asset_id;
  elsif m.move_type = 'dieu_chuyen' then
    update public.assets set unit_code = m.to_unit, holder_employee_id = m.to_holder, location = null where id = m.asset_id;
  elsif m.move_type = 'doi_nguyen_gia' then
    update public.assets set original_cost = m.new_cost, life_extended = life_extended or m.extend_life where id = m.asset_id;
  elsif m.move_type = 'ghi_giam' then
    update public.assets set status = 'da_giam', reduced_date = m.effective_date, status_note = m.reason, holder_employee_id = null where id = m.asset_id;
  end if;
  perform set_config('v75.asset_rpc', '', true);
end $$;

-- Đề xuất biến động. Bàn giao người giữ trong phòng: áp dụng ngay (có lưu vết).
create or replace function public.asset_move_request(p_asset uuid, p_type public.asset_move_type, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a public.assets; s public.asset_inv_sessions; v_id uuid; v_prefix text;
  v_to_unit text := nullif(p->>'to_unit', ''); v_to_holder uuid := nullif(p->>'to_holder', '')::uuid;
  v_cost numeric := nullif(p->>'new_cost', '')::numeric; v_reason text := nullif(trim(p->>'reason'), '');
  v_kt boolean := public.asset_has_role('quan_tri');
begin
  select * into a from public.assets where id = p_asset for update;
  if not found or a.status = 'da_giam' then raise exception 'Không tìm thấy tài sản đang quản lý.' using errcode = 'P0002'; end if;
  s := public.asset__active_session();
  if p_type = 'ban_giao' then
    if not (v_kt or public.asset_in_unit(a.unit_code)) then raise exception 'Chỉ phòng đang quản lý tài sản được bàn giao người giữ.' using errcode = '42501'; end if;
    if v_to_holder is not distinct from a.holder_employee_id then raise exception 'Người giữ không thay đổi.' using errcode = '22023'; end if;
    v_prefix := 'BG-';
  elsif p_type = 'dieu_chuyen' then
    if not (v_kt or public.asset_has_role('truong_phong', a.unit_code)) then raise exception 'Trưởng phòng đang quản lý tài sản mới được đề xuất điều chuyển.' using errcode = '42501'; end if;
    if v_to_unit is null or v_to_unit = a.unit_code then raise exception 'Chọn phòng nhận khác phòng hiện tại.' using errcode = '22023'; end if;
    if v_reason is null then raise exception 'Phải ghi lý do điều chuyển.' using errcode = '22023'; end if;
    v_prefix := 'DC-';
  elsif p_type = 'doi_nguyen_gia' then
    if not (v_kt or public.asset_in_unit('KTDV')) then raise exception 'Chỉ TCHC-KT hoặc KT-DV đề xuất thay đổi nguyên giá.' using errcode = '42501'; end if;
    if v_cost is null or v_cost = a.original_cost then raise exception 'Nhập nguyên giá mới khác nguyên giá hiện tại.' using errcode = '22023'; end if;
    if v_cost < public.asset__accum(a.id) then raise exception 'Nguyên giá mới nhỏ hơn hao mòn luỹ kế: cần đánh giá lại riêng.' using errcode = '22023'; end if;
    if v_reason is null then raise exception 'Phải ghi căn cứ thay đổi nguyên giá (Điều 9 TT 141/2025).' using errcode = '22023'; end if;
    v_prefix := 'NG-';
  elsif p_type = 'ghi_giam' then
    if not (v_kt or public.asset_has_role('truong_phong', a.unit_code)) then raise exception 'Trưởng phòng quản lý tài sản hoặc TCHC-KT mới được lập phiếu ghi giảm.' using errcode = '42501'; end if;
    if v_reason is null or nullif(p->>'reduce_kind', '') is null then raise exception 'Phải chọn hình thức và ghi lý do ghi giảm.' using errcode = '22023'; end if;
    v_prefix := 'GG-';
  else
    raise exception 'Ghi tăng thực hiện ở hồ sơ tài sản.' using errcode = '22023';
  end if;
  if s.id is not null and p_type in ('dieu_chuyen','doi_nguyen_gia') then
    raise exception 'Đang trong đợt kiểm kê: tạm dừng điều chuyển giữa các phòng và đổi nguyên giá đến khi khoá kỳ.' using errcode = '55000';
  end if;

  insert into public.asset_movements (code, asset_id, move_type, from_unit, to_unit, from_holder, to_holder, old_cost, new_cost, extend_life,
      reduce_kind, decision_no, decision_date, effective_date, reason, session_id, requested_by)
  values (v_prefix || lpad(nextval('public.asset_move_seq')::text, 5, '0'), p_asset, p_type, a.unit_code,
      case when p_type = 'dieu_chuyen' then v_to_unit else a.unit_code end, a.holder_employee_id, v_to_holder, a.original_cost,
      case when p_type = 'doi_nguyen_gia' then v_cost end, coalesce((p->>'extend_life')::boolean, false),
      case when p_type = 'ghi_giam' then p->>'reduce_kind' end, nullif(trim(p->>'decision_no'), ''), nullif(p->>'decision_date', '')::date,
      coalesce(nullif(p->>'effective_date', '')::date, public.asset__today()), v_reason,
      case when p_type = 'ghi_giam' then s.id end, auth.uid())
  returning id into v_id;

  if p_type = 'ban_giao' then
    perform public.asset__move_apply(v_id);
    update public.asset_movements set status = 'da_duyet', decided_by = auth.uid(), decided_at = now() where id = v_id;
  end if;
  return v_id;
end $$;

-- KT-DV xác nhận tình trạng kỹ thuật trên phiếu ghi giảm (xe, thiết bị kỹ thuật)
create or replace function public.asset_move_tech_confirm(p_move uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.asset_in_unit('KTDV') then raise exception 'Chỉ Phòng KT-DV xác nhận kỹ thuật.' using errcode = '42501'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Phải ghi kết luận kỹ thuật.' using errcode = '22023'; end if;
  update public.asset_movements set tech_by = auth.uid(), tech_at = now(), tech_note = trim(p_note)
   where id = p_move and move_type = 'ghi_giam' and status = 'cho_duyet';
  if not found then raise exception 'Phiếu không còn chờ duyệt.' using errcode = '55000'; end if;
end $$;

create or replace function public.asset_move_decide(p_move uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.asset_movements; a public.assets; s public.asset_inv_sessions; v_need boolean;
begin
  select * into m from public.asset_movements where id = p_move for update;
  if not found or m.status <> 'cho_duyet' then raise exception 'Phiếu không còn chờ duyệt.' using errcode = '55000'; end if;
  -- Điều chuyển: BGĐ hoặc TCHC-KT; đổi nguyên giá, ghi giảm: chỉ BGĐ
  if not (public.asset_has_role('bgd') or (m.move_type = 'dieu_chuyen' and public.asset_has_role('quan_tri'))) then
    raise exception 'Bạn không có quyền duyệt loại phiếu này.' using errcode = '42501';
  end if;
  if m.requested_by = auth.uid() then raise exception 'Người lập phiếu không tự duyệt phiếu của mình.' using errcode = '42501'; end if;
  if not p_approve then
    if coalesce(trim(p_note), '') = '' then raise exception 'Phải ghi lý do từ chối.' using errcode = '22023'; end if;
    update public.asset_movements set status = 'tu_choi', decided_by = auth.uid(), decided_at = now(), decide_note = trim(p_note) where id = p_move;
    return;
  end if;
  select * into a from public.assets where id = m.asset_id for update;
  if a.status = 'da_giam' then raise exception 'Tài sản đã ghi giảm trước đó.' using errcode = '55000'; end if;
  s := public.asset__active_session();
  if s.id is not null then
    if m.move_type in ('dieu_chuyen','doi_nguyen_gia') then raise exception 'Đang trong đợt kiểm kê: duyệt phiếu này sau khi khoá kỳ.' using errcode = '55000'; end if;
    if public.asset__unit_signed(s.id, a.unit_code) then raise exception 'Phòng quản lý tài sản đã ký chốt kiểm kê. Thu hồi chữ ký trước khi duyệt ghi giảm.' using errcode = '55000'; end if;
  end if;
  if m.move_type = 'dieu_chuyen' and a.unit_code <> m.from_unit then raise exception 'Tài sản đã đổi phòng sau khi lập phiếu.' using errcode = '55000'; end if;
  if m.move_type = 'doi_nguyen_gia' and a.original_cost <> m.old_cost then raise exception 'Nguyên giá đã thay đổi sau khi lập phiếu.' using errcode = '55000'; end if;
  if m.move_type = 'ghi_giam' then
    select needs_tech into v_need from public.asset_categories where id = a.category_id;
    if v_need and m.tech_at is null and m.reduce_kind in ('thanh_ly','khac') then
      raise exception 'Cần Phòng KT-DV xác nhận tình trạng kỹ thuật trước khi duyệt.' using errcode = '55000';
    end if;
  end if;
  update public.asset_movements set status = 'da_duyet', decided_by = auth.uid(), decided_at = now(), decide_note = nullif(trim(p_note), ''),
         session_id = case when m.move_type = 'ghi_giam' then s.id else session_id end
   where id = p_move;
  perform public.asset__move_apply(p_move);
end $$;

create or replace function public.asset_move_cancel(p_move uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.asset_movements set status = 'huy', decided_by = auth.uid(), decided_at = now()
   where id = p_move and status = 'cho_duyet' and (requested_by = auth.uid() or public.asset_has_role('quan_tri'));
  if not found then raise exception 'Chỉ huỷ được phiếu đang chờ do mình lập.' using errcode = '42501'; end if;
end $$;

create or replace function public.asset_move_list(p_asset uuid default null)
returns table (id uuid, code text, asset_id uuid, asset_code text, asset_name text, unit_code text, needs_tech boolean,
  move_type public.asset_move_type, status public.asset_move_status, from_unit text, to_unit text, from_holder_name text, to_holder_name text,
  old_cost numeric, new_cost numeric, reduce_kind text, decision_no text, decision_date date, effective_date date, reason text, session_id uuid,
  tech_name text, tech_at timestamptz, tech_note text, requested_by uuid, requested_name text, requested_at timestamptz,
  decided_name text, decided_at timestamptz, decide_note text)
language sql stable security definer set search_path = public as $$
  select m.id, m.code, a.id, a.code, a.name, a.unit_code, c.needs_tech, m.move_type, m.status, m.from_unit, m.to_unit, f.ho_ten::text, t.ho_ten::text,
         m.old_cost, m.new_cost, m.reduce_kind, m.decision_no, m.decision_date, m.effective_date, m.reason, m.session_id,
         public.asset__user_name(m.tech_by), m.tech_at, m.tech_note, m.requested_by, public.asset__user_name(m.requested_by), m.requested_at,
         public.asset__user_name(m.decided_by), m.decided_at, m.decide_note
    from public.asset_movements m join public.assets a on a.id = m.asset_id join public.asset_categories c on c.id = a.category_id
    left join public.employees f on f.id = m.from_holder left join public.employees t on t.id = m.to_holder
   where (p_asset is null or m.asset_id = p_asset)
     and (public.asset_can_read(a.unit_code, a.holder_employee_id) or public.asset_in_unit(m.from_unit))
   order by (m.status = 'cho_duyet') desc, m.requested_at desc limit 1000 $$;

-- ---------------------------------------------------------------------
-- 12. RPC: BÁO HỎNG / BẢO DƯỠNG / SỬA CHỮA
-- ---------------------------------------------------------------------
create or replace function public.asset_service_save(p_id uuid, p_asset uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.assets; v_id uuid; v_kind text := p->>'kind'; v_staff boolean;
begin
  select * into a from public.assets where id = p_asset;
  if not found or a.status = 'da_giam' then raise exception 'Không tìm thấy tài sản đang quản lý.' using errcode = 'P0002'; end if;
  v_staff := public.asset_has_role('quan_tri') or public.asset_in_unit('KTDV');
  if p_id is null then
    if not (v_staff or (v_kind = 'bao_hong' and public.asset_can_read_id(p_asset))) then
      raise exception 'Chỉ KT-DV hoặc TCHC-KT ghi phiếu bảo dưỡng, sửa chữa; người giữ tài sản chỉ gửi báo hỏng.' using errcode = '42501';
    end if;
    insert into public.asset_service_logs (asset_id, kind, status, log_date, description, cost, vendor, odometer_km, next_due_date, result_note, created_by)
    values (p_asset, v_kind, case when v_staff then coalesce(p->>'status', 'moi') else 'moi' end,
            case when v_staff then coalesce(nullif(p->>'log_date', '')::date, public.asset__today()) else public.asset__today() end,
            p->>'description', case when v_staff then nullif(p->>'cost', '')::numeric end, case when v_staff then nullif(p->>'vendor', '') end,
            nullif(p->>'odometer_km', '')::numeric, case when v_staff then nullif(p->>'next_due_date', '')::date end,
            case when v_staff then nullif(p->>'result_note', '') end, auth.uid())
    returning id into v_id;
  else
    if not v_staff then raise exception 'Chỉ KT-DV hoặc TCHC-KT xử lý phiếu.' using errcode = '42501'; end if;
    update public.asset_service_logs set kind = v_kind, status = p->>'status', log_date = coalesce(nullif(p->>'log_date', '')::date, log_date),
      description = p->>'description', cost = nullif(p->>'cost', '')::numeric, vendor = nullif(p->>'vendor', ''),
      odometer_km = nullif(p->>'odometer_km', '')::numeric, next_due_date = nullif(p->>'next_due_date', '')::date,
      result_note = nullif(p->>'result_note', ''), updated_at = now(), updated_by = auth.uid()
     where id = p_id and asset_id = p_asset returning id into v_id;
    if v_id is null then raise exception 'Không tìm thấy phiếu.' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 13. HAO MÒN / KHẤU HAO (TT 141/2025/TT-BTC)
-- ---------------------------------------------------------------------
-- Hao mòn: mỗi năm 1 lần, cho tài sản có tại 31/12 (K1 Điều 12). Mức = nguyên giá × tỷ lệ
--   (K1 Điều 14); năm cuối = phần còn lại (K11). Chuyển tiếp (K1 Điều 18): giá trị còn lại ÷ số năm còn lại.
-- Khấu hao: đường thẳng theo số năm đơn vị khai, chia theo số tháng dùng trong năm
--   (tính từ tháng kế tiếp tháng đưa vào sử dụng — kế toán xác nhận theo quy định áp dụng cho doanh nghiệp).
-- Hỗn hợp (K2 Điều 15): tổng theo mức hao mòn, tách theo business_percent.
create or replace function public.asset_dep_calculate(p_year int) returns int
language plpgsql security definer set search_path = public as $$
declare
  a record; v_begin numeric; v_amt numeric; v_start int; v_left numeric; v_months int; v_note text; v_issue text;
  v_resid numeric; v_kh numeric; v_n int := 0; v_use date; v_prev int;
begin
  if not public.asset_has_role('quan_tri') then raise exception 'Chỉ Phòng TCHC-KT tính hao mòn, khấu hao.' using errcode = '42501'; end if;
  if p_year > extract(year from public.asset__today()) then raise exception 'Chưa đến năm %.', p_year using errcode = '22023'; end if;
  if exists (select 1 from public.asset_dep_years where year = p_year and status = 'da_chot') then
    raise exception 'Số liệu năm % đã chốt.', p_year using errcode = '55000';
  end if;
  if exists (select 1 from public.asset_dep_years where year > p_year and status = 'da_chot') then
    raise exception 'Đã chốt năm sau năm %.', p_year using errcode = '55000';
  end if;
  select max(year) into v_prev from public.asset_dep_years where year < p_year and status = 'da_chot';
  if v_prev is not null and v_prev < p_year - 1 then
    raise exception 'Phải chốt năm % trước khi tính năm %.', v_prev + 1, p_year using errcode = '55000';
  end if;
  insert into public.asset_dep_years (year, calculated_at, calculated_by) values (p_year, now(), auth.uid())
  on conflict (year) do update set calculated_at = now(), calculated_by = auth.uid();
  delete from public.asset_dep_entries where year = p_year;

  for a in
    select t.*, c.name as cat_name from public.assets t join public.asset_categories c on c.id = t.category_id
     where t.kind <> 'ccdc'
       and (t.reduced_date is null or extract(year from t.reduced_date) > p_year
            or (t.dep_mode = 'khau_hao' and extract(year from t.reduced_date) = p_year))
       and extract(year from coalesce(t.in_use_date, t.acquired_date, make_date(p_year, 1, 1))) <= p_year
  loop
    v_note := null; v_issue := null; v_amt := 0; v_kh := 0;
    v_use := coalesce(a.in_use_date, a.acquired_date);
    v_start := extract(year from v_use);
    select e.accum_end into v_begin from public.asset_dep_entries e where e.asset_id = a.id and e.year = p_year - 1
       and exists (select 1 from public.asset_dep_years y where y.year = e.year and y.status = 'da_chot');
    if v_begin is null then
      if a.opening_year = p_year - 1 then v_begin := a.opening_accum;
      elsif v_start = p_year then v_begin := 0;
      elsif a.dep_mode <> 'khong_tinh' then v_issue := format('Thiếu hao mòn luỹ kế đến 31/12/%s', p_year - 1);
      end if;
    end if;
    v_begin := coalesce(v_begin, 0);
    v_resid := greatest(a.original_cost - v_begin, 0);

    if a.dep_mode = 'khong_tinh' then v_note := 'Không tính hao mòn, khấu hao';
    elsif a.status = 'cho_thanh_ly' then v_note := 'Hỏng, không sử dụng được (điểm d K3 Điều 11)';
    elsif v_issue is not null then null;
    elsif v_resid = 0 then v_note := 'Đã tính đủ, vẫn theo dõi (điểm c K3 Điều 11)';
    elsif v_use is null then v_issue := 'Thiếu ngày đưa vào sử dụng';
    elsif a.life_years is null then v_issue := 'Thiếu số năm sử dụng';
    elsif a.dep_mode in ('hao_mon','hon_hop') and a.rate_percent is null then v_issue := 'Thiếu tỷ lệ hao mòn';
    elsif a.dep_mode = 'khau_hao' then
      v_months := greatest(0, case when extract(year from a.reduced_date) = p_year then extract(month from a.reduced_date)::int else 12 end
                            - case when v_start = p_year then extract(month from v_use)::int else 0 end);
      v_amt := least(v_resid, round(a.original_cost / a.life_years * v_months / 12));
      v_kh := v_amt;
      if v_months < 12 then v_note := format('Khấu hao %s tháng', v_months); end if;
    else
      v_left := a.life_years - (p_year - v_start);
      if a.life_extended then v_amt := least(v_resid, round(a.original_cost * a.rate_percent / 100)); v_note := 'Sau nâng cấp (K6 Điều 14)';
      elsif v_left <= 1 then v_amt := v_resid; v_note := 'Năm cuối: phần còn lại (K11 Điều 14)';
      elsif a.is_transition then v_amt := least(v_resid, round(v_resid / v_left)); v_note := 'Chuyển tiếp (K1 Điều 18)';
      else v_amt := least(v_resid, round(a.original_cost * a.rate_percent / 100));
      end if;
      if a.dep_mode = 'hon_hop' then
        v_kh := round(v_amt * a.business_percent / 100);
        v_note := concat_ws('; ', v_note, format('Phân bổ khấu hao %s%%', a.business_percent));
      end if;
    end if;
    insert into public.asset_dep_entries (year, asset_id, unit_code, code, name, category_name, kind, funding, dep_mode, cost, rate_percent, life_years,
        accum_begin, hao_mon, khau_hao, accum_end, residual, note, issue)
    values (p_year, a.id, a.unit_code, a.code, a.name, a.cat_name, a.kind, a.funding, a.dep_mode, a.original_cost, a.rate_percent, a.life_years,
        v_begin, v_amt - v_kh, v_kh, v_begin + v_amt, a.original_cost - v_begin - v_amt, v_note, v_issue);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.asset_dep_close(p_year int) returns void
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.asset_has_role('quan_tri') then raise exception 'Chỉ Phòng TCHC-KT chốt hao mòn.' using errcode = '42501'; end if;
  if public.asset__today() < make_date(p_year, 12, 1) then raise exception 'Hao mòn tính một lần vào tháng 12 (K1 Điều 12): chưa chốt được năm %.', p_year using errcode = '22023'; end if;
  perform public.asset_dep_calculate(p_year);   -- luôn chốt theo số liệu mới nhất
  select count(*) into v_n from public.asset_dep_entries where year = p_year and issue is not null;
  if v_n > 0 then raise exception 'Còn % tài sản thiếu dữ liệu, bổ sung trước khi chốt.', v_n using errcode = '55000'; end if;
  if not exists (select 1 from public.asset_dep_entries where year = p_year) then raise exception 'Chưa có tài sản nào để chốt.' using errcode = '55000'; end if;
  update public.asset_dep_years set status = 'da_chot', closed_at = now(), closed_by = auth.uid() where year = p_year and status = 'nhap';
end $$;

-- Mở lại năm vừa chốt (chốt nhầm): chỉ BGĐ, năm mới nhất, có lý do trong nhật ký
create or replace function public.asset_dep_reopen(p_year int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.asset_has_role('bgd') then raise exception 'Chỉ Ban Giám đốc cho mở lại số liệu đã chốt.' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do mở lại.' using errcode = '22023'; end if;
  if exists (select 1 from public.asset_dep_years where year > p_year and status = 'da_chot') then raise exception 'Đã chốt năm sau, không mở lại được.' using errcode = '55000'; end if;
  update public.asset_dep_years set status = 'nhap', closed_at = null, closed_by = null, reopen_reason = trim(p_reason) where year = p_year and status = 'da_chot';
  if not found then raise exception 'Năm này chưa chốt.' using errcode = '55000'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 14. RPC: KIỂM KÊ 5 BƯỚC
-- ---------------------------------------------------------------------
create or replace function public.asset_inv_save(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; m jsonb; i int := 0; v_st public.asset_inv_status;
begin
  if not public.asset_has_role('quan_tri') then raise exception 'Chỉ Phòng TCHC-KT lập đợt kiểm kê.' using errcode = '42501'; end if;
  if v_id is null then
    if exists (select 1 from public.asset_inv_sessions where status in ('chuan_bi','dang_kiem_ke','doi_soat')) then
      raise exception 'Đang có một đợt kiểm kê chưa khoá.' using errcode = '55000';
    end if;
    insert into public.asset_inv_sessions (code, name, year, count_date, start_date, end_date, decision_no, decision_date, note, created_by)
    values ('KK-' || (p->>'year') || '-' || lpad((select count(*) + 1 from public.asset_inv_sessions where year = (p->>'year')::int)::text, 2, '0'),
            p->>'name', (p->>'year')::int, (p->>'count_date')::date, (p->>'start_date')::date, (p->>'end_date')::date,
            nullif(p->>'decision_no', ''), nullif(p->>'decision_date', '')::date, nullif(p->>'note', ''), auth.uid())
    returning id into v_id;
  else
    select status into v_st from public.asset_inv_sessions where id = v_id for update;
    if v_st is null or v_st not in ('chuan_bi','dang_kiem_ke','doi_soat') then raise exception 'Đợt kiểm kê đã đóng.' using errcode = '55000'; end if;
    update public.asset_inv_sessions set name = p->>'name', end_date = (p->>'end_date')::date, decision_no = nullif(p->>'decision_no', ''),
      decision_date = nullif(p->>'decision_date', '')::date, note = nullif(p->>'note', ''),
      count_date = case when v_st = 'chuan_bi' then (p->>'count_date')::date else count_date end,
      start_date = case when v_st = 'chuan_bi' then (p->>'start_date')::date else start_date end
     where id = v_id;
  end if;
  if p ? 'members' then
    delete from public.asset_inv_members where session_id = v_id;
    for m in select * from jsonb_array_elements(p->'members') loop
      i := i + 1;
      insert into public.asset_inv_members (session_id, user_id, full_name, position, duty, unit_code, sort_order)
      values (v_id, nullif(m->>'user_id', '')::uuid, m->>'full_name', nullif(m->>'position', ''), coalesce(nullif(m->>'duty', ''), 'uy_vien'), nullif(m->>'unit_code', ''), i);
    end loop;
  end if;
  return v_id;
end $$;

create or replace function public.asset__snapshot_row(p_session uuid, p_asset uuid, p_added boolean) returns void
language sql security definer set search_path = public as $$
  insert into public.asset_inv_snapshots (session_id, asset_id, is_added, unit_code, code, name, category_name, group_name, kind, uom, quantity,
      original_cost, accum, funding, origin, location, holder_name, plate_number, is_vehicle, needs_tech, asset_status, pre_mark, pre_mark_note)
  select p_session, a.id, p_added, a.unit_code, a.code, a.name, c.name, c.group_name, a.kind, a.uom, a.quantity, a.original_cost,
         least(public.asset__accum(a.id), a.original_cost), a.funding, a.origin, a.location, e.ho_ten, vd.plate_number, c.is_vehicle, c.needs_tech, a.status,
         case when not p_added and a.status = 'nam_xuong' then 'nam_xuong'::public.asset_inv_result end,
         case when not p_added and a.status = 'nam_xuong' then a.status_note end
    from public.assets a join public.asset_categories c on c.id = a.category_id
    left join public.employees e on e.id = a.holder_employee_id
    left join public.asset_vehicle_details vd on vd.asset_id = a.id
   where a.id = p_asset $$;

-- Bước 1: chụp số liệu sổ sách, mở đợt
create or replace function public.asset_inv_start(p_session uuid) returns int
language plpgsql security definer set search_path = public as $$
declare s public.asset_inv_sessions; v_n int; r record;
begin
  if not public.asset_has_role('quan_tri') then raise exception 'Chỉ Phòng TCHC-KT chốt sổ đầu kỳ.' using errcode = '42501'; end if;
  select * into s from public.asset_inv_sessions where id = p_session for update;
  if not found or s.status <> 'chuan_bi' then raise exception 'Đợt kiểm kê không ở bước chuẩn bị.' using errcode = '55000'; end if;
  if not exists (select 1 from public.asset_inv_members where session_id = p_session and user_id is not null) then
    raise exception 'Chưa có thành viên Tổ kiểm kê nào gắn tài khoản.' using errcode = '22023';
  end if;
  if exists (select 1 from public.asset_movements where status = 'cho_duyet' and move_type in ('dieu_chuyen','doi_nguyen_gia')) then
    raise exception 'Còn phiếu điều chuyển hoặc đổi nguyên giá chờ duyệt: xử lý trước khi chốt sổ.' using errcode = '55000';
  end if;
  lock table public.assets in share row exclusive mode;
  for r in select id from public.assets where status <> 'da_giam' loop
    perform public.asset__snapshot_row(p_session, r.id, false);
  end loop;
  select count(*) into v_n from public.asset_inv_snapshots where session_id = p_session;
  if v_n = 0 then raise exception 'Chưa có tài sản nào trong sổ.' using errcode = '22023'; end if;
  update public.asset_movements set session_id = p_session where status = 'cho_duyet' and move_type = 'ghi_giam';
  update public.asset_inv_sessions set status = 'dang_kiem_ke', snapshot_at = now() where id = p_session;
  return v_n;
end $$;

-- KH-ĐV đánh dấu xe đi công tác xa; KT-DV đánh dấu xe nằm xưởng
create or replace function public.asset_inv_premark(p_session uuid, p_asset uuid, p_mark public.asset_inv_result, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.asset_has_role('quan_tri')
          or (p_mark = 'cong_tac' and public.asset_in_unit('KHDV'))
          or (p_mark = 'nam_xuong' and public.asset_in_unit('KTDV'))
          or (p_mark is null and (public.asset_in_unit('KHDV') or public.asset_in_unit('KTDV')))) then
    raise exception 'KH-ĐV đánh dấu xe đi công tác, KT-DV đánh dấu xe nằm xưởng.' using errcode = '42501';
  end if;
  if p_mark is not null and coalesce(trim(p_note), '') = '' then raise exception 'Phải ghi chú (số lệnh, nơi công tác, nội dung sửa chữa).' using errcode = '22023'; end if;
  update public.asset_inv_snapshots sn set pre_mark = p_mark, pre_mark_note = case when p_mark is null then null else trim(p_note) end, pre_mark_by = auth.uid()
    from public.asset_inv_sessions s
   where sn.session_id = p_session and sn.asset_id = p_asset and sn.is_vehicle and s.id = sn.session_id and s.status = 'dang_kiem_ke';
  if not found then raise exception 'Chỉ đánh dấu được xe, khi đợt đang kiểm kê.' using errcode = '55000'; end if;
end $$;

-- Dữ liệu hợp nhất của đợt: sổ đầu kỳ + tăng trong kỳ + phiếu quét + ghi giảm
create or replace function public.asset__inv_rows(p_session uuid)
returns table (asset_id uuid, is_added boolean, unit_code text, code text, name text, category_name text, group_name text, kind public.asset_kind,
  uom text, quantity numeric, original_cost numeric, accum numeric, funding public.asset_funding, origin public.asset_origin, location text, holder_name text,
  plate_number text, is_vehicle boolean, needs_tech boolean, pre_mark public.asset_inv_result, pre_mark_note text,
  record_id uuid, result public.asset_inv_result, counted_qty numeric, found_location text, odometer_km numeric, odometer_warn text, photo_path text,
  note text, via_qr boolean, counted_name text, counted_at timestamptz, tech_ok boolean, tech_note text, tech_name text, tech_at timestamptz,
  settle public.asset_inv_settle, settle_note text, move_id uuid, move_status public.asset_move_status, is_removed boolean)
language sql stable security definer set search_path = public as $$
  with base as (
    select sn.asset_id, sn.is_added, sn.unit_code, sn.code, sn.name, sn.category_name, sn.group_name, sn.kind, sn.uom, sn.quantity, sn.original_cost, sn.accum,
           sn.funding, sn.origin, sn.location, sn.holder_name, sn.plate_number, sn.is_vehicle, sn.needs_tech, sn.pre_mark, sn.pre_mark_note
      from public.asset_inv_snapshots sn where sn.session_id = p_session
    union all
    select a.id, true, a.unit_code, a.code, a.name, c.name, c.group_name, a.kind, a.uom, a.quantity, a.original_cost, least(public.asset__accum(a.id), a.original_cost),
           a.funding, a.origin, a.location, e.ho_ten, vd.plate_number, c.is_vehicle, c.needs_tech, null, null
      from public.assets a join public.asset_categories c on c.id = a.category_id
      left join public.employees e on e.id = a.holder_employee_id left join public.asset_vehicle_details vd on vd.asset_id = a.id
     where a.added_session_id = p_session
       and exists (select 1 from public.asset_inv_sessions s where s.id = p_session and s.status in ('dang_kiem_ke','doi_soat'))
  )
  select b.*, r.id, r.result, r.counted_qty, r.found_location, r.odometer_km, r.odometer_warn, r.photo_path, r.note, r.via_qr,
         public.asset__user_name(r.counted_by), r.counted_at, r.tech_ok, r.tech_note, public.asset__user_name(r.tech_by), r.tech_at,
         r.settle, r.settle_note, m.id, m.status, coalesce(m.status = 'da_duyet', false)
    from base b
    left join public.asset_inv_records r on r.session_id = p_session and r.asset_id = b.asset_id
    left join lateral (select mv.id, mv.status from public.asset_movements mv
                        where mv.asset_id = b.asset_id and mv.session_id = p_session and mv.move_type = 'ghi_giam' and mv.status in ('cho_duyet','da_duyet')
                        order by mv.requested_at desc limit 1) m on true $$;

create or replace function public.asset_inv_can_view(p_session uuid, p_unit text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.asset_has_role('bgd') or public.asset_has_role('quan_tri') or public.asset_in_unit('KTDV') or public.asset_in_unit(p_unit)
      or exists (select 1 from public.asset_inv_sessions s where s.id = p_session and s.status in ('dang_kiem_ke','doi_soat')
                   and public.asset_inv_is_member(p_session, p_unit)) $$;

create or replace function public.asset_inv_rows(p_session uuid)
returns setof jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(r) from public.asset__inv_rows(p_session) r where public.asset_inv_can_view(p_session, r.unit_code) order by r.unit_code, r.group_name, r.code $$;

-- Tổng hợp 1 khối: giữ nguyên + tăng − giảm
create or replace function public.asset__inv_totals(p_session uuid, p_unit text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'dau_ky_n',   count(*) filter (where not is_added),
    'dau_ky_ng',  coalesce(sum(original_cost) filter (where not is_added), 0),
    'tang_n',     count(*) filter (where is_added),
    'tang_ng',    coalesce(sum(original_cost) filter (where is_added), 0),
    'giam_n',     count(*) filter (where is_removed),
    'giam_ng',    coalesce(sum(original_cost) filter (where is_removed), 0),
    'cuoi_ky_n',  count(*) filter (where not is_removed),
    'cuoi_ky_ng', coalesce(sum(original_cost) filter (where not is_removed), 0),
    'cuoi_ky_cl', coalesce(sum(original_cost - accum) filter (where not is_removed), 0),
    'da_kiem',    count(*) filter (where not is_added and (record_id is not null or is_removed)),
    'chua_kiem',  count(*) filter (where not is_added and record_id is null and not is_removed),
    'hong',       count(*) filter (where result = 'hong'),
    'thieu',      count(*) filter (where result = 'khong_thay' or (result is not null and counted_qty < quantity)),
    'sai_vi_tri', count(*) filter (where result = 'sai_vi_tri'),
    'thua',       count(*) filter (where is_added and origin = 'thua_kiem_ke'),
    'cho_xu_ly',  count(*) filter (where not is_removed and (result in ('hong','khong_thay') or counted_qty < quantity)
                                  and (settle is null or (settle = 'ghi_giam' and move_status is null))),
    'cho_ky_thuat', count(*) filter (where not is_removed and result = 'hong' and needs_tech and tech_ok is null),
    'cho_duyet',  count(*) filter (where move_status = 'cho_duyet'))
  from public.asset__inv_rows(p_session) where p_unit is null or unit_code = p_unit $$;

create or replace function public.asset__inv_hash(p_session uuid, p_unit text) returns text
language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to(coalesce(string_agg(concat_ws('|', code, name, quantity, original_cost, accum, is_added, is_removed, result, counted_qty, found_location,
           odometer_km, note, tech_ok, settle, settle_note), E'\n' order by code), ''), 'UTF8')), 'hex')
    from public.asset__inv_rows(p_session) where p_unit is null or unit_code = p_unit $$;

-- Tiến độ + chữ ký (không lộ chi tiết tài sản khối khác)
create or replace function public.asset_inv_overview(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.asset_is_staff() or public.asset_inv_is_member(p_session)) then raise exception 'Không có quyền.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'units', (select jsonb_agg(jsonb_build_object('unit_code', u.code, 'totals', public.asset__inv_totals(p_session, u.code),
                'signature', (select jsonb_build_object('signer_name', g.signer_name, 'signed_at', g.signed_at, 'client_ip', g.client_ip, 'data_hash', g.data_hash)
                                from public.asset_inv_signatures g where g.session_id = p_session and g.unit_code = u.code and g.revoked_at is null)) order by u.sort_order)
              from public.asset_units u),
    'total', public.asset__inv_totals(p_session, null),
    'bgd', (select jsonb_build_object('signer_name', g.signer_name, 'signed_at', g.signed_at, 'client_ip', g.client_ip, 'data_hash', g.data_hash)
              from public.asset_inv_signatures g where g.session_id = p_session and g.unit_code is null and g.revoked_at is null));
end $$;

-- Bước 2: tra mã QR
create or replace function public.asset_scan(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a public.assets; s public.asset_inv_sessions; v jsonb; v_member boolean;
begin
  select * into a from public.assets where qr_token = lower(trim(p_token)) or code = upper(trim(p_token)) limit 1;
  if not found then return null; end if;
  if not public.asset_can_read(a.unit_code, a.holder_employee_id) then raise exception 'Bạn không có quyền xem tài sản này.' using errcode = '42501'; end if;
  s := public.asset__active_session();
  v_member := s.id is not null and s.status = 'dang_kiem_ke' and public.asset_inv_is_member(s.id, a.unit_code);
  select jsonb_build_object('asset_id', a.id, 'code', a.code, 'name', a.name, 'category_name', c.name, 'is_vehicle', c.is_vehicle, 'kind', a.kind,
      'unit_code', a.unit_code, 'location', a.location, 'holder_name', e.ho_ten, 'quantity', a.quantity, 'uom', a.uom, 'status', a.status, 'status_note', a.status_note,
      'brand', a.brand, 'model', a.model, 'plate_number', vd.plate_number, 'odometer_km', greatest(vd.odometer_km, case when vd.vehicle_id is not null then public.tms_vehicle_current_km(vd.vehicle_id) end),
      'dk_expiry', vd.dk_expiry, 'tnds_expiry', vd.tnds_expiry,
      'session_id', s.id, 'session_name', s.name, 'can_count', v_member,
      'signed', s.id is not null and public.asset__unit_signed(s.id, a.unit_code),
      'in_session', exists (select 1 from public.asset_inv_snapshots x where x.session_id = s.id and x.asset_id = a.id),
      'pre_mark', sn.pre_mark, 'pre_mark_note', sn.pre_mark_note,
      'record', case when r.id is not null then jsonb_build_object('result', r.result, 'counted_qty', r.counted_qty, 'found_location', r.found_location, 'odometer_km', r.odometer_km,
                  'note', r.note, 'counted_at', r.counted_at, 'counted_name', public.asset__user_name(r.counted_by), 'photo_path', r.photo_path) end)
    into v
    from public.asset_categories c
    left join public.employees e on e.id = a.holder_employee_id
    left join public.asset_vehicle_details vd on vd.asset_id = a.id
    left join public.asset_inv_snapshots sn on sn.session_id = s.id and sn.asset_id = a.id
    left join public.asset_inv_records r on r.session_id = s.id and r.asset_id = a.id
   where c.id = a.category_id;
  return v;
end $$;

-- Bước 2: ghi phiếu kiểm kê (ghi lại = thay phiếu cũ, có nhật ký)
create or replace function public.asset_inv_record(p_session uuid, p_asset uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.asset_inv_sessions; sn public.asset_inv_snapshots; v_res public.asset_inv_result := (p->>'result')::public.asset_inv_result;
  v_qty numeric; v_km numeric := nullif(p->>'odometer_km', '')::numeric; v_photo text := nullif(p->>'photo_path', ''); v_note text := nullif(trim(p->>'note'), '');
  v_old numeric; v_warn text; v_vehicle uuid; v_id uuid;
begin
  select * into s from public.asset_inv_sessions where id = p_session for share;
  if not found or s.status <> 'dang_kiem_ke' then raise exception 'Đợt kiểm kê không ở bước kiểm kê hiện trường.' using errcode = '55000'; end if;
  select * into sn from public.asset_inv_snapshots where session_id = p_session and asset_id = p_asset;
  if not found then raise exception 'Tài sản này ghi tăng trong đợt, không cần kiểm kê lại.' using errcode = '22023'; end if;
  if not public.asset_inv_is_member(p_session, sn.unit_code) then raise exception 'Bạn không thuộc Tổ kiểm kê của phòng này.' using errcode = '42501'; end if;
  if v_res is null then raise exception 'Chưa chọn tình trạng.' using errcode = '22023'; end if;
  if v_res in ('cong_tac','nam_xuong') and not sn.is_vehicle and v_res = 'cong_tac' then raise exception 'Tình trạng đi công tác chỉ dùng cho xe.' using errcode = '22023'; end if;
  v_qty := coalesce(nullif(p->>'counted_qty', '')::numeric, case when v_res = 'khong_thay' then 0 else sn.quantity end);
  if v_res = 'khong_thay' then v_qty := 0; end if;
  -- Ảnh bắt buộc, trừ không tìm thấy / xe đang đi xa
  if v_res not in ('khong_thay','cong_tac') and v_photo is null then raise exception 'Phải chụp ảnh hiện trạng.' using errcode = '22023'; end if;
  if v_photo is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'asset-docs' and o.name = v_photo
                                          and split_part(o.name, '/', 1) = 'kiem-ke' and split_part(o.name, '/', 2) = p_session::text) then
    raise exception 'Ảnh chưa tải lên xong, thử lại.' using errcode = '22023';
  end if;
  if sn.is_vehicle and v_res not in ('khong_thay','cong_tac') and v_km is null then raise exception 'Xe phải nhập số km trên đồng hồ.' using errcode = '22023'; end if;
  if v_res in ('sai_vi_tri','hong','khong_thay') and v_note is null then raise exception 'Phải ghi rõ hiện trạng hoặc giải trình.' using errcode = '22023'; end if;
  if v_res = 'cong_tac' and sn.pre_mark is distinct from 'cong_tac' and v_note is null then raise exception 'KH-ĐV chưa đánh dấu xe đi công tác: ghi chú căn cứ.' using errcode = '22023'; end if;
  if v_res = 'sai_vi_tri' and nullif(trim(p->>'found_location'), '') is null then raise exception 'Ghi vị trí thực tế.' using errcode = '22023'; end if;
  if v_qty > sn.quantity then raise exception 'Số lượng thực tế nhiều hơn sổ: ghi phần thừa thành tài sản thừa ở bước đối soát.' using errcode = '22023'; end if;

  if v_km is not null then
    select greatest(d.odometer_km, case when d.vehicle_id is not null then public.tms_vehicle_current_km(d.vehicle_id) end), d.vehicle_id into v_old, v_vehicle
      from public.asset_vehicle_details d where d.asset_id = p_asset;
    if v_old is not null and v_km < v_old then v_warn := format('Km nhỏ hơn lần ghi trước (%s)', v_old); end if;
    if v_warn is null then
      update public.asset_vehicle_details set odometer_km = v_km, odometer_at = public.asset__today() where asset_id = p_asset;
      if v_vehicle is not null then
        begin
          insert into public.odometer_readings (vehicle_id, reading_km, source, note) values (v_vehicle, v_km, 'nhap_tay', 'Kiểm kê ' || s.code);
        exception when check_violation then v_warn := 'Sổ km Vận tải không nhận: ' || sqlerrm;
        end;
      end if;
    end if;
  end if;

  insert into public.asset_inv_records (session_id, asset_id, result, counted_qty, found_location, odometer_km, odometer_warn, photo_path, note, via_qr, counted_by, counted_at)
  values (p_session, p_asset, v_res, v_qty, nullif(trim(p->>'found_location'), ''), v_km, v_warn, v_photo, v_note, coalesce((p->>'via_qr')::boolean, false), auth.uid(), now())
  on conflict (session_id, asset_id) do update set result = excluded.result, counted_qty = excluded.counted_qty, found_location = excluded.found_location,
    odometer_km = excluded.odometer_km, odometer_warn = excluded.odometer_warn, photo_path = excluded.photo_path, note = excluded.note, via_qr = excluded.via_qr,
    counted_by = excluded.counted_by, counted_at = now(), tech_ok = null, tech_note = null, tech_by = null, tech_at = null,
    settle = null, settle_note = null, settle_by = null, settle_at = null
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'warn', v_warn);
end $$;

-- Chuyển bước: kiểm kê ↔ đối soát
create or replace function public.asset_inv_set_step(p_session uuid, p_step public.asset_inv_status, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare s public.asset_inv_sessions; v_n int;
begin
  if not public.asset_has_role('quan_tri') then raise exception 'Chỉ Phòng TCHC-KT chuyển bước kiểm kê.' using errcode = '42501'; end if;
  select * into s from public.asset_inv_sessions where id = p_session for update;
  if not found then raise exception 'Không tìm thấy đợt kiểm kê.' using errcode = 'P0002'; end if;
  if p_step = 'doi_soat' and s.status = 'dang_kiem_ke' then
    v_n := (public.asset__inv_totals(p_session, null)->>'chua_kiem')::int;
    if v_n > 0 then raise exception 'Còn % tài sản chưa kiểm kê.', v_n using errcode = '55000'; end if;
  elsif p_step = 'dang_kiem_ke' and s.status = 'doi_soat' then
    if exists (select 1 from public.asset_inv_signatures where session_id = p_session and revoked_at is null) then
      raise exception 'Đã có phòng ký chốt: thu hồi chữ ký trước.' using errcode = '55000';
    end if;
  elsif p_step = 'huy' and s.status in ('chuan_bi','dang_kiem_ke','doi_soat') then
    if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do huỷ.' using errcode = '22023'; end if;
    if exists (select 1 from public.asset_inv_signatures where session_id = p_session and revoked_at is null) then
      raise exception 'Đã có phòng ký chốt: thu hồi chữ ký trước khi huỷ.' using errcode = '55000';
    end if;
    update public.asset_movements set session_id = null where session_id = p_session and status = 'cho_duyet';
  else
    raise exception 'Không chuyển được từ bước hiện tại.' using errcode = '55000';
  end if;
  update public.asset_inv_sessions set status = p_step, cancel_reason = case when p_step = 'huy' then trim(p_reason) else cancel_reason end where id = p_session;
end $$;

-- Bước 3a: KT-DV kết luận kỹ thuật tài sản hỏng
create or replace function public.asset_inv_tech(p_session uuid, p_asset uuid, p_ok boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_unit text;
begin
  if not public.asset_in_unit('KTDV') then raise exception 'Chỉ Phòng KT-DV kết luận kỹ thuật.' using errcode = '42501'; end if;
  if p_ok is null or coalesce(trim(p_note), '') = '' then raise exception 'Phải chọn kết luận và ghi nội dung.' using errcode = '22023'; end if;
  select unit_code into v_unit from public.asset_inv_snapshots where session_id = p_session and asset_id = p_asset;
  if public.asset__unit_signed(p_session, v_unit) then raise exception 'Phòng này đã ký chốt.' using errcode = '55000'; end if;
  update public.asset_inv_records r set tech_ok = p_ok, tech_note = trim(p_note), tech_by = auth.uid(), tech_at = now(),
         settle = case when p_ok then settle else 'giu_lai' end, settle_note = case when p_ok then settle_note else 'KT-DV kết luận còn sử dụng được: ' || trim(p_note) end,
         settle_by = case when p_ok then settle_by else auth.uid() end, settle_at = case when p_ok then settle_at else now() end
    from public.asset_inv_sessions s
   where r.session_id = p_session and r.asset_id = p_asset and r.result = 'hong' and s.id = r.session_id and s.status in ('dang_kiem_ke','doi_soat');
  if not found then raise exception 'Tài sản không ở danh sách hỏng của đợt đang mở.' using errcode = '55000'; end if;
end $$;

-- Bước 3b: TCHC-KT xử lý tài sản hỏng / thiếu — giữ lại, chờ quyết định, hoặc lập phiếu ghi giảm (BGĐ duyệt)
create or replace function public.asset_inv_settle_rows(p_session uuid, p_assets uuid[], p_settle public.asset_inv_settle, p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_note text := nullif(trim(p->>'note'), ''); v_n int := 0; v_move uuid;
begin
  if not public.asset_has_role('quan_tri') then raise exception 'Chỉ Phòng TCHC-KT xử lý chênh lệch kiểm kê.' using errcode = '42501'; end if;
  if v_note is null then raise exception 'Phải ghi căn cứ xử lý.' using errcode = '22023'; end if;
  if not exists (select 1 from public.asset_inv_sessions where id = p_session and status = 'doi_soat') then raise exception 'Đợt kiểm kê chưa ở bước đối soát.' using errcode = '55000'; end if;
  for r in select * from public.asset__inv_rows(p_session) where asset_id = any(p_assets) loop
    if r.result is null or (r.result not in ('hong','khong_thay') and r.counted_qty >= r.quantity) then raise exception '%: không thuộc danh sách hỏng, thiếu.', r.code using errcode = '22023'; end if;
    if public.asset__unit_signed(p_session, r.unit_code) then raise exception '%: phòng đã ký chốt.', r.code using errcode = '55000'; end if;
    if r.is_removed then raise exception '%: đã ghi giảm.', r.code using errcode = '55000'; end if;
    if p_settle = 'ghi_giam' then
      if r.result = 'hong' and r.needs_tech and r.tech_ok is distinct from true then raise exception '%: chờ Phòng KT-DV xác nhận hỏng.', r.code using errcode = '55000'; end if;
      if r.result not in ('hong','khong_thay') then raise exception '%: chỉ thiếu một phần số lượng, không ghi giảm cả dòng.', r.code using errcode = '22023'; end if;
      if r.move_status is null then
        v_move := public.asset_move_request(r.asset_id, 'ghi_giam', jsonb_build_object('reason', v_note, 'decision_no', p->>'decision_no', 'decision_date', p->>'decision_date',
          'reduce_kind', coalesce(nullif(p->>'reduce_kind', ''), case when r.result = 'khong_thay' then 'mat_huy_hoai' else 'thanh_ly' end)));
        update public.asset_movements m set tech_by = x.tech_by, tech_at = x.tech_at, tech_note = x.tech_note
          from public.asset_inv_records x where m.id = v_move and x.session_id = p_session and x.asset_id = r.asset_id;
      end if;
    elsif r.move_status = 'cho_duyet' then
      update public.asset_movements set status = 'huy', decided_by = auth.uid(), decided_at = now(), decide_note = 'Đổi cách xử lý khi đối soát kiểm kê' where id = r.move_id;
    end if;
    update public.asset_inv_records set settle = p_settle, settle_note = v_note, settle_by = auth.uid(), settle_at = now() where session_id = p_session and asset_id = r.asset_id;
    if p_settle = 'cho_quyet_dinh' then
      update public.assets set status = 'cho_thanh_ly', status_note = v_note where id = r.asset_id;
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Bước 4: ký chốt. p_unit NULL = Ban Giám đốc phê duyệt & khoá kỳ
create or replace function public.asset_inv_sign(p_session uuid, p_unit text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.asset_inv_sessions; t jsonb; g record; h json; r record;
begin
  select * into s from public.asset_inv_sessions where id = p_session for update;
  if not found or s.status <> 'doi_soat' then raise exception 'Đợt kiểm kê chưa ở bước đối soát.' using errcode = '55000'; end if;
  if p_unit is not null then
    if not exists (select 1 from public.asset_user_roles where user_id = auth.uid() and role = 'truong_phong' and unit_code = p_unit) then
      raise exception 'Chỉ Trưởng phòng được cấp quyền mới ký chốt cho phòng này.' using errcode = '42501';
    end if;
    if public.asset__unit_signed(p_session, p_unit) then raise exception 'Phòng này đã ký chốt.' using errcode = '55000'; end if;
  else
    if not exists (select 1 from public.asset_user_roles where user_id = auth.uid() and role = 'bgd') then
      raise exception 'Chỉ Ban Giám đốc phê duyệt và khoá kỳ.' using errcode = '42501';
    end if;
    for g in select u.code, u.short_name, x.data_hash from public.asset_units u
               left join public.asset_inv_signatures x on x.session_id = p_session and x.unit_code = u.code and x.revoked_at is null loop
      if g.data_hash is null then raise exception 'Phòng % chưa ký chốt.', g.short_name using errcode = '55000'; end if;
      if g.data_hash <> public.asset__inv_hash(p_session, g.code) then raise exception 'Số liệu phòng % đã thay đổi sau khi ký: yêu cầu ký lại.', g.short_name using errcode = '55000'; end if;
    end loop;
  end if;
  t := public.asset__inv_totals(p_session, p_unit);
  if (t->>'chua_kiem')::int > 0 then raise exception 'Còn % tài sản chưa kiểm kê.', t->>'chua_kiem' using errcode = '55000'; end if;
  if (t->>'cho_ky_thuat')::int > 0 then raise exception 'Còn % tài sản hỏng chờ KT-DV kết luận.', t->>'cho_ky_thuat' using errcode = '55000'; end if;
  if (t->>'cho_xu_ly')::int > 0 then raise exception 'Còn % tài sản hỏng, thiếu chưa có hướng xử lý.', t->>'cho_xu_ly' using errcode = '55000'; end if;
  if (t->>'cho_duyet')::int > 0 then raise exception 'Còn % phiếu ghi giảm chờ duyệt.', t->>'cho_duyet' using errcode = '55000'; end if;
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  insert into public.asset_inv_signatures (session_id, unit_code, user_id, signer_name, client_ip, user_agent, totals, data_hash)
  values (p_session, p_unit, auth.uid(), public.asset__user_name(auth.uid()), public.request_client_ip(), left(h->>'user-agent', 300), t, public.asset__inv_hash(p_session, p_unit));
  if p_unit is null then
    for r in select id from public.assets where added_session_id = p_session loop
      perform public.asset__snapshot_row(p_session, r.id, true);
    end loop;
    update public.asset_inv_sessions set status = 'da_khoa', locked_at = now() where id = p_session;
  end if;
end $$;

create or replace function public.asset_inv_unsign(p_session uuid, p_unit text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Phải ghi lý do thu hồi chữ ký.' using errcode = '22023'; end if;
  update public.asset_inv_signatures g set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = trim(p_reason)
    from public.asset_inv_sessions s
   where g.session_id = p_session and g.unit_code = p_unit and g.revoked_at is null and s.id = g.session_id and s.status = 'doi_soat'
     and (g.user_id = auth.uid() or public.asset_has_role('bgd'));
  if not found then raise exception 'Chỉ người đã ký hoặc Ban Giám đốc thu hồi được, khi kỳ chưa khoá.' using errcode = '42501'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 15. RLS + GRANT
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['asset_units','asset_unit_departments','asset_user_roles','asset_categories','assets','asset_vehicle_details','asset_files',
      'asset_movements','asset_service_logs','asset_dep_years','asset_dep_entries','asset_inv_sessions','asset_inv_members','asset_inv_snapshots',
      'asset_inv_records','asset_inv_signatures'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.asset_move_seq from anon, authenticated;

grant select on public.asset_units, public.asset_unit_departments, public.asset_categories, public.assets, public.asset_files,
  public.asset_service_logs, public.asset_dep_years, public.asset_dep_entries, public.asset_inv_sessions, public.asset_inv_members to authenticated;
grant select, insert, delete on public.asset_user_roles to authenticated;
grant insert, update on public.asset_categories to authenticated;
grant insert, delete on public.asset_files to authenticated;

drop policy if exists au_read on public.asset_units;
create policy au_read on public.asset_units for select to authenticated using (true);
drop policy if exists aud_read on public.asset_unit_departments;
create policy aud_read on public.asset_unit_departments for select to authenticated using (public.asset_is_staff());
drop policy if exists aur_read on public.asset_user_roles;
create policy aur_read on public.asset_user_roles for select to authenticated using (user_id = auth.uid() or public.asset_is_staff());
drop policy if exists aur_ins on public.asset_user_roles;
create policy aur_ins on public.asset_user_roles for insert to authenticated with check (public.is_admin_he_thong());
drop policy if exists aur_del on public.asset_user_roles;
create policy aur_del on public.asset_user_roles for delete to authenticated using (public.is_admin_he_thong());
drop policy if exists ac_read on public.asset_categories;
create policy ac_read on public.asset_categories for select to authenticated using (true);
drop policy if exists ac_ins on public.asset_categories;
create policy ac_ins on public.asset_categories for insert to authenticated with check (public.asset_has_role('quan_tri'));
drop policy if exists ac_upd on public.asset_categories;
create policy ac_upd on public.asset_categories for update to authenticated using (public.asset_has_role('quan_tri')) with check (public.asset_has_role('quan_tri'));
drop policy if exists a_read on public.assets;
create policy a_read on public.assets for select to authenticated using (public.asset_can_read(unit_code, holder_employee_id));
drop policy if exists af_read on public.asset_files;
create policy af_read on public.asset_files for select to authenticated using (public.asset_can_read_id(asset_id));
drop policy if exists af_ins on public.asset_files;
create policy af_ins on public.asset_files for insert to authenticated
  with check (split_part(storage_path, '/', 1) = asset_id::text and (public.asset_has_role('quan_tri')
    or exists (select 1 from public.assets a where a.id = asset_id and (public.asset_in_unit(a.unit_code) or public.asset_in_unit('KTDV')))));
drop policy if exists af_del on public.asset_files;
create policy af_del on public.asset_files for delete to authenticated using (public.asset_has_role('quan_tri') or (uploaded_by = auth.uid() and public.asset_is_staff()));
drop policy if exists asl_read on public.asset_service_logs;
create policy asl_read on public.asset_service_logs for select to authenticated using (public.asset_can_read_id(asset_id));
drop policy if exists ady_read on public.asset_dep_years;
create policy ady_read on public.asset_dep_years for select to authenticated using (public.asset_is_staff());
drop policy if exists ade_read on public.asset_dep_entries;
create policy ade_read on public.asset_dep_entries for select to authenticated
  using (public.asset_has_role('bgd') or public.asset_has_role('quan_tri') or public.asset_in_unit(unit_code));
drop policy if exists ais_read on public.asset_inv_sessions;
create policy ais_read on public.asset_inv_sessions for select to authenticated using (public.asset_is_staff() or public.asset_inv_is_member(id));
drop policy if exists aim_read on public.asset_inv_members;
create policy aim_read on public.asset_inv_members for select to authenticated using (public.asset_is_staff() or public.asset_inv_is_member(session_id));

-- Quyền gọi hàm: gỡ public/anon mọi hàm asset*, cấp authenticated cho RPC; hàm nội bộ (asset__*) + trigger không cấp
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname, p.prorettype = 'trigger'::regtype as is_trg
             from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'asset\_%' or p.proname = 'assets_guard') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if not f.is_trg and f.proname not like 'asset\_\_%' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 16. STORAGE: <asset_id>/<uuid>.<ext> và kiem-ke/<session_id>/<uuid>.jpg
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('asset-docs', 'asset-docs', false, 15728640, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 15728640;

create or replace function public.asset_storage_ok(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_top text := split_part(p_name, '/', 1); v_id uuid;
begin
  if v_top = 'kiem-ke' then
    v_id := public.asset__uuid(split_part(p_name, '/', 2));
    if v_id is null then return false; end if;
    if p_write then
      return public.asset_inv_is_member(v_id) and exists (select 1 from public.asset_inv_sessions where id = v_id and status = 'dang_kiem_ke');
    end if;
    return exists (select 1 from public.asset_inv_records r join public.assets a on a.id = r.asset_id
                    where r.session_id = v_id and r.photo_path = p_name and public.asset_inv_can_view(v_id, a.unit_code))
        or (public.asset_inv_is_member(v_id) and exists (select 1 from public.asset_inv_sessions where id = v_id and status = 'dang_kiem_ke'));
  end if;
  v_id := public.asset__uuid(v_top);
  if v_id is null then return false; end if;
  if p_write then
    return public.asset_has_role('quan_tri') or exists (select 1 from public.assets a where a.id = v_id and (public.asset_in_unit(a.unit_code) or public.asset_in_unit('KTDV')));
  end if;
  return public.asset_can_read_id(v_id);
end $$;
revoke all on function public.asset_storage_ok(text, boolean) from public, anon;
grant execute on function public.asset_storage_ok(text, boolean) to authenticated;

drop policy if exists asset_docs_select on storage.objects;
create policy asset_docs_select on storage.objects for select to authenticated using (bucket_id = 'asset-docs' and public.asset_storage_ok(name, false));
drop policy if exists asset_docs_insert on storage.objects;
create policy asset_docs_insert on storage.objects for insert to authenticated with check (bucket_id = 'asset-docs' and public.asset_storage_ok(name, true));
drop policy if exists asset_docs_delete on storage.objects;
create policy asset_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'asset-docs' and split_part(name, '/', 1) <> 'kiem-ke' and public.asset_has_role('quan_tri'));
