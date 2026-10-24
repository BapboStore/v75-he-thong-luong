-- =====================================================================
-- 044 — TMS GĐ2A: GIẤY TỜ XE, BẢO DƯỠNG, SỐ KM, ĐỊNH MỨC, TRẠNG THÁI XE (v0.44.0)
-- Thiết kế: docs/tms/GD2A_giay_to_bao_duong.md
--
-- Nội dung:
--   - vehicles.tech_status (trạng thái kỹ thuật do BDSC đặt, đổi qua RPC)
--   - vehicle_documents  : giấy tờ xe có hạn + ảnh/scan (bucket tms-vehicle-docs)
--   - maintenance_levels / vehicle_maintenance_plans / maintenance_records
--   - odometer_readings  : lịch sử số km (GĐ4 lái xe, GĐ5 GPS ghi tiếp)
--   - vehicle_fuel_norms : định mức nhiên liệu theo xe, BGĐ duyệt
--   - tms_alerts + tms_daily_job() + cron 00:20 VN : cảnh báo 30/15/7, hết hạn HĐ
--   - tms_vehicle_can_assign() : GĐ3 gọi khi gán xe — CHẶN giấy tờ hết hạn / quá hạn BD
--   - tms_fleet_status()       : trạng thái sẵn sàng toàn đội xe
-- Bảo mật: RLS mọi bảng, REVOKE anon; RPC không cấp anon/public.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. ENUM
-- ---------------------------------------------------------------------
do $$ begin
  create type public.vehicle_tech_status as enum ('san_sang','bao_duong','sua_chua','cho_dang_kiem');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.vehicle_doc_type as enum
    ('dang_ky','dang_kiem','bh_tnds','bh_vat_chat','phu_hieu','gsht','phi_duong_bo','khac');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.odometer_source as enum ('nhap_tay','bao_duong','dang_kiem','lai_xe','gps');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.tms_alert_type as enum
    ('vehicle_doc','maintenance','driver_license','driver_health','contract','vendor_contract');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.tms_alert_level as enum ('warn','soon','urgent','expired','missing');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. THAM SỐ
-- ---------------------------------------------------------------------
insert into public.tms_settings (key, value, description) values
  ('required_docs_v75',         '["dang_ky","dang_kiem","bh_tnds","phu_hieu","gsht"]',
   'Giấy tờ bắt buộc của xe V75 — thiếu/hết hạn thì CHẶN gán xe'),
  ('required_docs_thue_ngoai',  '["dang_kiem","bh_tnds","phu_hieu"]',
   'Giấy tờ tối thiểu nhà xe phải cung cấp cho xe thuê ngoài'),
  ('maintenance_warn_km',       '1000', 'Cảnh báo khi còn ≤ N km tới mốc bảo dưỡng'),
  ('maintenance_km_tolerance',  '500',  '[GIẢ ĐỊNH] Vượt mốc bảo dưỡng quá N km thì CHẶN gán xe'),
  ('odometer_max_km_per_day',   '1000', 'Số km tăng/ngày vượt mức này thì gắn cờ bất thường')
on conflict (key) do nothing;

create or replace function public.tms_setting_num(p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::numeric from public.tms_settings where key = p_key), p_default);
$$;

create or replace function public.tms_today()
returns date language sql stable as $$
  select (now() at time zone 'Asia/Ho_Chi_Minh')::date;
$$;

create or replace function public.tms_doc_label(t public.vehicle_doc_type)
returns text language sql immutable as $$
  select case t
    when 'dang_ky'      then 'Giấy đăng ký xe'
    when 'dang_kiem'    then 'Đăng kiểm'
    when 'bh_tnds'      then 'Bảo hiểm TNDS'
    when 'bh_vat_chat'  then 'Bảo hiểm vật chất'
    when 'phu_hieu'     then 'Phù hiệu'
    when 'gsht'         then 'Thiết bị giám sát hành trình'
    when 'phi_duong_bo' then 'Phí sử dụng đường bộ'
    else 'Giấy tờ khác' end;
$$;

-- ---------------------------------------------------------------------
-- 3. TRẠNG THÁI KỸ THUẬT TRÊN XE
-- ---------------------------------------------------------------------
alter table public.vehicles
  add column if not exists tech_status public.vehicle_tech_status not null default 'san_sang',
  add column if not exists tech_status_note text,
  add column if not exists tech_status_changed_at timestamptz;

create or replace function public.tms_vehicles_tech_guard()
returns trigger language plpgsql as $$
begin
  if new.tech_status is distinct from old.tech_status
     and coalesce(current_setting('v75.tms_tech_rpc', true), '') <> '1' then
    raise exception 'Đổi trạng thái kỹ thuật phải dùng chức năng "Trạng thái kỹ thuật" (có ghi chú)'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
drop trigger if exists trg_vehicles_tech_guard on public.vehicles;
create trigger trg_vehicles_tech_guard before update on public.vehicles
  for each row execute function public.tms_vehicles_tech_guard();

-- ---------------------------------------------------------------------
-- 4. GIẤY TỜ XE
-- ---------------------------------------------------------------------
create table if not exists public.vehicle_documents (
  id            uuid primary key default uuid_generate_v4(),
  vehicle_id    uuid not null references public.vehicles(id),
  doc_type      public.vehicle_doc_type not null,
  doc_no        varchar(100),
  issuer        varchar(255),          -- cơ quan cấp / công ty bảo hiểm / trung tâm đăng kiểm
  issued_date   date,
  valid_from    date,
  expiry_date   date,                  -- NULL = không thời hạn (VD đăng ký xe)
  amount        numeric(18,0) check (amount >= 0),   -- phí / phí bảo hiểm
  file_path     text,
  file_sha256   char(64),
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.users(id) on delete set null,
  deleted_at    timestamptz,
  check (expiry_date is null or valid_from is null or expiry_date >= valid_from),
  check (expiry_date is not null or doc_type in ('dang_ky','khac'))
);
create index if not exists idx_vehicle_docs_vehicle on public.vehicle_documents(vehicle_id, doc_type)
  where deleted_at is null;

-- Giấy tờ hiện hành = bản còn hiệu lực có hạn xa nhất của mỗi loại
create or replace function public.tms_vehicle_doc_expiry(p_vehicle uuid, p_type public.vehicle_doc_type)
returns table (has_doc boolean, expiry date)
language sql stable security definer set search_path = public as $$
  select count(*) > 0,
         case when bool_or(expiry_date is null) then null else max(expiry_date) end
    from public.vehicle_documents
   where vehicle_id = p_vehicle and doc_type = p_type and deleted_at is null;
$$;

-- ---------------------------------------------------------------------
-- 5. SỐ KM
-- ---------------------------------------------------------------------
create table if not exists public.odometer_readings (
  id            uuid primary key default uuid_generate_v4(),
  vehicle_id    uuid not null references public.vehicles(id),
  reading_km    numeric(10,1) not null check (reading_km >= 0),
  read_at       timestamptz not null default now(),
  source        public.odometer_source not null default 'nhap_tay',
  trip_ref      uuid,                  -- GĐ3/4: FK tới chuyến (thêm sau)
  photo_path    text,
  photo_sha256  char(64),
  is_reset      boolean not null default false,   -- thay/đặt lại đồng hồ
  is_anomaly    boolean not null default false,
  anomaly_note  text,
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.users(id) on delete set null,
  check (not is_reset or coalesce(trim(note), '') <> '')
);
create index if not exists idx_odometer_vehicle_time on public.odometer_readings(vehicle_id, read_at desc);

create or replace function public.tms_odometer_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_reset_at  timestamptz;
  v_prev      record;
  v_next_min  numeric;
  v_maxday    numeric := public.tms_setting_num('odometer_max_km_per_day', 1000);
  v_days      numeric;
begin
  new.created_at := now();
  new.created_by := auth.uid();
  if new.is_reset then
    if auth.uid() is not null and not public.tms_has_role('bdsc') then
      raise exception 'Chỉ Trạm BDSC được ghi thay/đặt lại đồng hồ km' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  select max(read_at) into v_reset_at from public.odometer_readings
   where vehicle_id = new.vehicle_id and is_reset and read_at <= new.read_at;
  select reading_km, read_at into v_prev from public.odometer_readings
   where vehicle_id = new.vehicle_id and read_at <= new.read_at
     and read_at >= coalesce(v_reset_at, '-infinity')
   order by read_at desc limit 1;
  if found and new.reading_km < v_prev.reading_km then
    raise exception 'Số km % nhỏ hơn lần ghi trước (% km lúc %)', new.reading_km, v_prev.reading_km,
      to_char(v_prev.read_at at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')
      using errcode = 'check_violation';
  end if;
  select min(reading_km) into v_next_min from public.odometer_readings r
   where r.vehicle_id = new.vehicle_id and r.read_at > new.read_at
     and r.read_at < coalesce((select min(read_at) from public.odometer_readings
                                where vehicle_id = new.vehicle_id and is_reset and read_at > new.read_at), 'infinity');
  if v_next_min is not null and new.reading_km > v_next_min then
    raise exception 'Số km % lớn hơn lần ghi sau đó (% km)', new.reading_km, v_next_min
      using errcode = 'check_violation';
  end if;
  if v_prev.read_at is not null then
    v_days := greatest(extract(epoch from new.read_at - v_prev.read_at) / 86400, 1);
    if (new.reading_km - v_prev.reading_km) / v_days > v_maxday then
      new.is_anomaly := true;
      new.anomaly_note := format('Tăng %s km trong %s ngày (> %s km/ngày)',
        new.reading_km - v_prev.reading_km, round(v_days, 1), v_maxday);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_odometer_guard on public.odometer_readings;
create trigger trg_odometer_guard before insert on public.odometer_readings
  for each row execute function public.tms_odometer_guard();

create or replace function public.tms_vehicle_current_km(p_vehicle uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select reading_km from public.odometer_readings
   where vehicle_id = p_vehicle order by read_at desc, created_at desc limit 1;
$$;

-- ---------------------------------------------------------------------
-- 6. BẢO DƯỠNG
-- ---------------------------------------------------------------------
create table if not exists public.maintenance_levels (
  id               uuid primary key default uuid_generate_v4(),
  code             varchar(20) not null unique,
  name             varchar(100) not null,
  rank             smallint not null check (rank between 1 and 9),  -- cấp cao làm thì tính luôn cấp thấp
  interval_km      integer check (interval_km > 0),
  interval_months  smallint check (interval_months > 0),
  checklist        text,
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) on delete set null,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.users(id) on delete set null,
  deleted_at       timestamptz,
  check (interval_km is not null or interval_months is not null)
);
insert into public.maintenance_levels (code, name, rank, interval_km, interval_months, checklist) values
  ('BD1', 'Bảo dưỡng cấp 1 (thường xuyên)', 1, 5000,  3,  '[GIẢ ĐỊNH] Thay dầu máy, lọc dầu; kiểm tra phanh, lốp, đèn, nước làm mát'),
  ('BD2', 'Bảo dưỡng cấp 2 (định kỳ)',      2, 20000, 12, '[GIẢ ĐỊNH] Cấp 1 + lọc gió, lọc nhiên liệu, dầu phanh, kiểm tra gầm, điều hoà')
on conflict (code) do nothing;

create table if not exists public.vehicle_maintenance_plans (
  id               uuid primary key default uuid_generate_v4(),
  vehicle_id       uuid not null references public.vehicles(id),
  level_id         uuid not null references public.maintenance_levels(id),
  interval_km      integer check (interval_km > 0),      -- chép từ cấp, sửa riêng theo xe được
  interval_months  smallint check (interval_months > 0),
  last_done_date   date,
  last_done_km     numeric(10,1),
  next_due_date    date,                                  -- trigger tính
  next_due_km      numeric(10,1),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) on delete set null,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.users(id) on delete set null,
  unique (vehicle_id, level_id),
  check (interval_km is not null or interval_months is not null)
);

create or replace function public.tms_plan_compute_due()
returns trigger language plpgsql as $$
begin
  new.next_due_date := case when new.interval_months is not null and new.last_done_date is not null
    then (new.last_done_date + make_interval(months => new.interval_months))::date end;
  new.next_due_km := case when new.interval_km is not null and new.last_done_km is not null
    then new.last_done_km + new.interval_km end;
  return new;
end $$;
drop trigger if exists trg_plan_compute_due on public.vehicle_maintenance_plans;
create trigger trg_plan_compute_due before insert or update on public.vehicle_maintenance_plans
  for each row execute function public.tms_plan_compute_due();

create table if not exists public.maintenance_records (
  id            uuid primary key default uuid_generate_v4(),
  code          varchar(30) not null unique,
  vehicle_id    uuid not null references public.vehicles(id),
  level_id      uuid not null references public.maintenance_levels(id),
  done_date     date not null,
  odometer_km   numeric(10,1) not null check (odometer_km >= 0),
  workshop      varchar(255),          -- NULL = Trạm BDSC nội bộ
  cost          numeric(18,0) check (cost >= 0),
  work_order_ref uuid,                 -- GĐ2B: phiếu sửa chữa/bảo dưỡng (thêm FK sau)
  file_path     text,
  file_sha256   char(64),
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.users(id) on delete set null,
  deleted_at    timestamptz
);
create index if not exists idx_maint_records_vehicle on public.maintenance_records(vehicle_id, done_date desc);

-- Ghi bảo dưỡng ⇒ cập nhật kế hoạch (cấp đó và các cấp thấp hơn) + ghi số km
create or replace function public.tms_maintenance_record_apply()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_rank smallint;
begin
  if new.done_date > public.tms_today() then
    raise exception 'Ngày bảo dưỡng không được ở tương lai' using errcode = 'check_violation';
  end if;
  select rank into v_rank from public.maintenance_levels where id = new.level_id;
  update public.vehicle_maintenance_plans p
     set last_done_date = new.done_date, last_done_km = new.odometer_km
    from public.maintenance_levels l
   where p.level_id = l.id and p.vehicle_id = new.vehicle_id and l.rank <= v_rank
     and (p.last_done_date is null or p.last_done_date <= new.done_date);
  insert into public.odometer_readings (vehicle_id, reading_km, read_at, source, note)
  values (new.vehicle_id, new.odometer_km,
          (new.done_date + time '12:00') at time zone 'Asia/Ho_Chi_Minh', 'bao_duong',
          'Theo phiếu bảo dưỡng ' || new.code);
  return new;
end $$;
drop trigger if exists trg_maintenance_record_apply on public.maintenance_records;
create trigger trg_maintenance_record_apply after insert on public.maintenance_records
  for each row execute function public.tms_maintenance_record_apply();

-- ---------------------------------------------------------------------
-- 7. ĐỊNH MỨC NHIÊN LIỆU THEO XE (khai báo — GĐ5 tính tiêu hao)
-- ---------------------------------------------------------------------
create table if not exists public.vehicle_fuel_norms (
  id                uuid primary key default uuid_generate_v4(),
  vehicle_id        uuid not null references public.vehicles(id),
  effective_from    date not null,
  liters_per_100km  numeric(5,2) check (liters_per_100km > 0 and liters_per_100km < 100),
  kwh_per_100km     numeric(5,2) check (kwh_per_100km > 0 and kwh_per_100km < 200),
  basis             text,           -- căn cứ: thông số NSX / chạy thử / quyết định số …
  decision_no       varchar(100),
  approved_by       uuid references public.users(id) on delete set null,
  approved_at       timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid references public.users(id) on delete set null,
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.users(id) on delete set null,
  deleted_at        timestamptz,
  check (liters_per_100km is not null or kwh_per_100km is not null)
);
create unique index if not exists uq_fuel_norms_vehicle_from
  on public.vehicle_fuel_norms(vehicle_id, effective_from) where deleted_at is null;

create or replace function public.tms_fuel_norms_guard()
returns trigger language plpgsql as $$
begin
  if old.approved_at is not null
     and coalesce(current_setting('v75.tms_norm_rpc', true), '') <> '1' then
    raise exception 'Định mức đã duyệt không sửa được — hãy tạo định mức mới có ngày hiệu lực mới'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
drop trigger if exists trg_fuel_norms_guard on public.vehicle_fuel_norms;
create trigger trg_fuel_norms_guard before update on public.vehicle_fuel_norms
  for each row execute function public.tms_fuel_norms_guard();

create or replace function public.tms_fuel_norm_at(p_vehicle uuid, p_on date default null)
returns table (liters_per_100km numeric, kwh_per_100km numeric, effective_from date)
language sql stable security definer set search_path = public as $$
  select n.liters_per_100km, n.kwh_per_100km, n.effective_from
    from public.vehicle_fuel_norms n
   where n.vehicle_id = p_vehicle and n.deleted_at is null and n.approved_at is not null
     and n.effective_from <= coalesce(p_on, public.tms_today())
   order by n.effective_from desc limit 1;
$$;

-- ---------------------------------------------------------------------
-- 8. CẢNH BÁO
-- ---------------------------------------------------------------------
create table if not exists public.tms_alerts (
  id               uuid primary key default uuid_generate_v4(),
  ref_key          text not null unique,      -- chống tạo trùng: <object_key>:<due>:<level>
  object_key       text not null,             -- VD vehicle_doc:<xe>:dang_kiem
  alert_type       public.tms_alert_type not null,
  level            public.tms_alert_level not null,
  vehicle_id       uuid references public.vehicles(id),
  driver_id        uuid references public.drivers(id),
  contract_id      uuid references public.service_contracts(id),
  vendor_id        uuid references public.vendors(id),
  department_id    uuid references public.departments(id),   -- đội liên quan (định tuyến thông báo)
  due_date         date,
  due_km           numeric(10,1),
  message          text not null,
  created_at       timestamptz not null default now(),
  notified_at      timestamptz,
  acknowledged_by  uuid references public.users(id) on delete set null,
  acknowledged_at  timestamptz,
  resolved_at      timestamptz
);
create index if not exists idx_tms_alerts_open on public.tms_alerts(created_at desc) where resolved_at is null;
create index if not exists idx_tms_alerts_object on public.tms_alerts(object_key) where resolved_at is null;

create or replace function public.tms_alert_level_for(p_due date, p_today date, p_warn int[])
returns public.tms_alert_level language sql immutable as $$
  select case
    when p_due is null then null
    when p_due < p_today then 'expired'::public.tms_alert_level
    when p_due - p_today <= (select min(x) from unnest(p_warn) x) then 'urgent'
    when p_due - p_today <= (select x from unnest(p_warn) x order by x limit 1 offset 1) then 'soon'
    when p_due - p_today <= (select max(x) from unnest(p_warn) x) then 'warn'
  end;
$$;

-- Sinh cảnh báo + đóng cảnh báo đã gia hạn; trả số cảnh báo mới
create or replace function public.tms_generate_alerts(p_today date default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_today date := coalesce(p_today, public.tms_today());
  v_warn  int[] := coalesce((select array(select jsonb_array_elements_text(value)::int)
                              from public.tms_settings where key = 'doc_warning_days'), array[30,15,7]);
  v_warn_km numeric := public.tms_setting_num('maintenance_warn_km', 1000);
  v_new   integer;
begin
  drop table if exists _cand;
  create temp table _cand (
    object_key text, alert_type public.tms_alert_type, level public.tms_alert_level,
    vehicle_id uuid, driver_id uuid, contract_id uuid, vendor_id uuid, department_id uuid,
    due_date date, due_km numeric, message text
  ) on commit drop;

  -- 8a. Giấy tờ xe bắt buộc: thiếu hoặc sắp/đã hết hạn
  insert into _cand
  select 'vehicle_doc:' || v.id || ':' || t.doc_type,
         'vehicle_doc',
         case when not e.has_doc then 'missing' else public.tms_alert_level_for(e.expiry, v_today, v_warn) end,
         v.id, null, null, v.vendor_id, v.team_department_id, e.expiry, null,
         v.plate_number || ' — ' || public.tms_doc_label(t.doc_type::public.vehicle_doc_type) ||
         case when not e.has_doc then ': chưa có'
              when e.expiry < v_today then ': đã hết hạn ' || to_char(e.expiry, 'DD/MM/YYYY')
              else ': hết hạn ' || to_char(e.expiry, 'DD/MM/YYYY') end
    from public.vehicles v
    cross join lateral (
      select jsonb_array_elements_text(s.value) as doc_type from public.tms_settings s
       where s.key = case when v.ownership = 'v75' then 'required_docs_v75' else 'required_docs_thue_ngoai' end
    ) t
    cross join lateral public.tms_vehicle_doc_expiry(v.id, t.doc_type::public.vehicle_doc_type) e
   where v.deleted_at is null and v.status = 'dang_su_dung'
     and (not e.has_doc or public.tms_alert_level_for(e.expiry, v_today, v_warn) is not null);

  -- 8b. Bảo dưỡng theo ngày
  insert into _cand
  select 'maint_date:' || p.id, 'maintenance', public.tms_alert_level_for(p.next_due_date, v_today, v_warn),
         v.id, null, null, null, v.team_department_id, p.next_due_date, null,
         v.plate_number || ' — ' || l.name || ': ' ||
         case when p.next_due_date < v_today then 'quá hạn từ ' else 'đến hạn ' end || to_char(p.next_due_date, 'DD/MM/YYYY')
    from public.vehicle_maintenance_plans p
    join public.vehicles v on v.id = p.vehicle_id and v.deleted_at is null and v.status = 'dang_su_dung'
    join public.maintenance_levels l on l.id = p.level_id
   where public.tms_alert_level_for(p.next_due_date, v_today, v_warn) is not null;

  -- 8c. Bảo dưỡng theo km
  insert into _cand
  select 'maint_km:' || p.id, 'maintenance',
         case when km.cur >= p.next_due_km then 'expired'::public.tms_alert_level else 'soon' end,
         v.id, null, null, null, v.team_department_id, null, p.next_due_km,
         v.plate_number || ' — ' || l.name || ': ' ||
         case when km.cur >= p.next_due_km then 'đã vượt mốc ' else 'sắp tới mốc ' end ||
         to_char(p.next_due_km, 'FM999G999G990') || ' km (hiện ' || to_char(km.cur, 'FM999G999G990') || ' km)'
    from public.vehicle_maintenance_plans p
    join public.vehicles v on v.id = p.vehicle_id and v.deleted_at is null and v.status = 'dang_su_dung'
    join public.maintenance_levels l on l.id = p.level_id
    cross join lateral (select public.tms_vehicle_current_km(v.id) as cur) km
   where p.next_due_km is not null and km.cur is not null and km.cur >= p.next_due_km - v_warn_km;

  -- 8d. Bằng lái + khám sức khoẻ của lái xe đang lái
  insert into _cand
  select 'driver_license:' || d.id,
         'driver_license',
         case when d.license_expiry_date is null then 'missing' else public.tms_alert_level_for(d.license_expiry_date, v_today, v_warn) end,
         null, d.id, null, d.vendor_id, d.team_department_id, d.license_expiry_date, null,
         d.full_name || ' (' || d.code || ') — bằng lái' ||
         case when d.license_expiry_date is null then ': chưa khai báo'
              when d.license_expiry_date < v_today then ': đã hết hạn ' || to_char(d.license_expiry_date, 'DD/MM/YYYY')
              else ': hết hạn ' || to_char(d.license_expiry_date, 'DD/MM/YYYY') end
    from public.drivers d
   where d.deleted_at is null and d.status = 'dang_lai'
     and (d.license_expiry_date is null or public.tms_alert_level_for(d.license_expiry_date, v_today, v_warn) is not null);

  insert into _cand
  select 'driver_health:' || d.id, 'driver_health', public.tms_alert_level_for(d.health_check_expiry, v_today, v_warn),
         null, d.id, null, d.vendor_id, d.team_department_id, d.health_check_expiry, null,
         d.full_name || ' (' || d.code || ') — khám sức khoẻ ' ||
         case when d.health_check_expiry < v_today then 'đã hết hạn ' else 'hết hạn ' end || to_char(d.health_check_expiry, 'DD/MM/YYYY')
    from public.drivers d
   where d.deleted_at is null and d.status = 'dang_lai' and d.health_check_expiry is not null
     and public.tms_alert_level_for(d.health_check_expiry, v_today, v_warn) is not null;

  -- 8e. Hợp đồng khách hàng đang hiệu lực + hợp đồng nguyên tắc nhà xe
  insert into _cand
  select 'contract:' || c.id, 'contract', public.tms_alert_level_for(c.valid_to, v_today, v_warn),
         null, null, c.id, null, null, c.valid_to, null,
         'HĐ ' || c.contract_no || ' — ' || cu.name || ': ' ||
         case when c.valid_to < v_today then 'đã hết hạn ' else 'hết hạn ' end || to_char(c.valid_to, 'DD/MM/YYYY')
    from public.service_contracts c join public.customers cu on cu.id = c.customer_id
   where c.deleted_at is null and c.status = 'active' and c.valid_to is not null
     and public.tms_alert_level_for(c.valid_to, v_today, v_warn) is not null;

  insert into _cand
  select 'vendor_contract:' || n.id, 'vendor_contract', public.tms_alert_level_for(n.framework_valid_to, v_today, v_warn),
         null, null, null, n.id, null, n.framework_valid_to, null,
         'Nhà xe ' || n.name || ' — HĐ nguyên tắc ' ||
         case when n.framework_valid_to < v_today then 'đã hết hạn ' else 'hết hạn ' end || to_char(n.framework_valid_to, 'DD/MM/YYYY')
    from public.vendors n
   where n.deleted_at is null and n.status = 'active' and n.framework_valid_to is not null
     and public.tms_alert_level_for(n.framework_valid_to, v_today, v_warn) is not null;

  -- Đóng cảnh báo cũ: đối tượng đã gia hạn / hết điều kiện / lên mức mới
  update public.tms_alerts a set resolved_at = now()
   where a.resolved_at is null
     and not exists (select 1 from _cand c where c.object_key = a.object_key
                       and c.due_date is not distinct from a.due_date
                       and c.due_km is not distinct from a.due_km
                       and c.level = a.level);

  insert into public.tms_alerts (ref_key, object_key, alert_type, level, vehicle_id, driver_id, contract_id,
                                 vendor_id, department_id, due_date, due_km, message)
  select c.object_key || ':' || coalesce(c.due_date::text, c.due_km::text, '-') || ':' || c.level,
         c.object_key, c.alert_type, c.level, c.vehicle_id, c.driver_id, c.contract_id,
         c.vendor_id, c.department_id, c.due_date, c.due_km, c.message
    from _cand c
  on conflict (ref_key) do update set resolved_at = null, message = excluded.message
    where public.tms_alerts.resolved_at is not null;
  get diagnostics v_new = row_count;
  return v_new;
end $$;

-- Việc hằng ngày: hết hạn hợp đồng + sinh cảnh báo
create or replace function public.tms_daily_job()
returns integer language plpgsql security definer set search_path = public as $$
begin
  update public.service_contracts set status = 'expired'
   where status = 'active' and deleted_at is null and valid_to < public.tms_today();
  return public.tms_generate_alerts();
end $$;

create or replace function public.tms_alert_ack(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tms_is_staff() then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  update public.tms_alerts set acknowledged_by = auth.uid(), acknowledged_at = now()
   where id = p_id and acknowledged_at is null;
end $$;

-- ---------------------------------------------------------------------
-- 9. KIỂM TRA GÁN XE (GĐ3 gọi) + TRẠNG THÁI TOÀN ĐỘI
-- ---------------------------------------------------------------------
create or replace function public.tms_vehicle_can_assign(p_vehicle uuid, p_start timestamptz, p_end timestamptz)
returns table (ok boolean, blocks text[], warnings text[])
language plpgsql stable security definer set search_path = public as $$
declare
  v        public.vehicles;
  v_start  date := (p_start at time zone 'Asia/Ho_Chi_Minh')::date;
  v_end    date := (p_end   at time zone 'Asia/Ho_Chi_Minh')::date;
  v_blocks text[] := '{}';
  v_warns  text[] := '{}';
  v_doc    text;
  e        record;
  p        record;
  v_km     numeric;
  v_tol    numeric := public.tms_setting_num('maintenance_km_tolerance', 500);
  v_warnkm numeric := public.tms_setting_num('maintenance_warn_km', 1000);
begin
  if not public.tms_is_staff() and auth.uid() is not null then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  select * into v from public.vehicles where id = p_vehicle and deleted_at is null;
  if not found then return query select false, array['Không tìm thấy xe'], '{}'::text[]; return; end if;

  if v.status <> 'dang_su_dung' then v_blocks := v_blocks || ('Xe đang ' || case v.status when 'tam_ngung' then 'tạm ngừng' else 'thanh lý' end); end if;
  if v.tech_status <> 'san_sang' then
    v_blocks := v_blocks || ('Xe đang ' || case v.tech_status when 'bao_duong' then 'bảo dưỡng' when 'sua_chua' then 'sửa chữa'
                                              else 'chờ đăng kiểm' end || coalesce(' (' || v.tech_status_note || ')', ''));
  end if;
  if v.ownership = 'thue_ngoai' and exists (select 1 from public.vendors where id = v.vendor_id and status <> 'active') then
    v_blocks := v_blocks || 'Nhà xe đang tạm dừng / chấm dứt hợp tác'::text;
  end if;

  for v_doc in
    select jsonb_array_elements_text(value) from public.tms_settings
     where key = case when v.ownership = 'v75' then 'required_docs_v75' else 'required_docs_thue_ngoai' end
  loop
    select * into e from public.tms_vehicle_doc_expiry(v.id, v_doc::public.vehicle_doc_type);
    if not e.has_doc then
      v_blocks := v_blocks || ('Thiếu ' || public.tms_doc_label(v_doc::public.vehicle_doc_type));
    elsif e.expiry is not null and e.expiry < v_end then
      v_blocks := v_blocks || (public.tms_doc_label(v_doc::public.vehicle_doc_type) || ' hết hạn ' || to_char(e.expiry, 'DD/MM/YYYY'));
    elsif e.expiry is not null and e.expiry - v_end <= 7 then
      v_warns := v_warns || (public.tms_doc_label(v_doc::public.vehicle_doc_type) || ' sắp hết hạn ' || to_char(e.expiry, 'DD/MM/YYYY'));
    end if;
  end loop;

  if v.ownership = 'v75' then
    v_km := public.tms_vehicle_current_km(v.id);
    for p in
      select pl.next_due_date, pl.next_due_km, l.name
        from public.vehicle_maintenance_plans pl join public.maintenance_levels l on l.id = pl.level_id
       where pl.vehicle_id = v.id
    loop
      if p.next_due_date is not null and p.next_due_date < v_start then
        v_blocks := v_blocks || ('Quá hạn ' || p.name || ' từ ' || to_char(p.next_due_date, 'DD/MM/YYYY'));
      elsif p.next_due_date is not null and p.next_due_date <= v_end then
        v_warns := v_warns || (p.name || ' đến hạn ' || to_char(p.next_due_date, 'DD/MM/YYYY'));
      end if;
      if p.next_due_km is not null and v_km is not null then
        if v_km > p.next_due_km + v_tol then
          v_blocks := v_blocks || ('Vượt mốc ' || p.name || ' ' || to_char(v_km - p.next_due_km, 'FM999G990') || ' km');
        elsif v_km >= p.next_due_km - v_warnkm then
          v_warns := v_warns || (p.name || ' sắp tới mốc ' || to_char(p.next_due_km, 'FM999G999G990') || ' km');
        end if;
      end if;
    end loop;
    if not exists (select 1 from public.vehicle_maintenance_plans where vehicle_id = v.id) then
      v_warns := v_warns || 'Chưa lập kế hoạch bảo dưỡng'::text;
    end if;
  end if;

  return query select cardinality(v_blocks) = 0, v_blocks, v_warns;
end $$;

-- Trạng thái sẵn sàng toàn đội (màn hình BDSC / KHKD / Đội xe). "Đang chạy" bổ sung ở GĐ3.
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
              else 'san_sang' end,
         public.tms_vehicle_current_km(v.id), c.blocks, c.warnings
    from public.vehicles v
    cross join lateral public.tms_vehicle_can_assign(v.id, now(), now()) c
   where v.deleted_at is null;
end $$;

-- Đổi trạng thái kỹ thuật (BDSC; xe thuê: KHKD/Đội xe)
create or replace function public.tms_vehicle_set_tech_status(p_vehicle uuid, p_status public.vehicle_tech_status, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare v_owner public.vehicle_ownership; v_old public.vehicle_tech_status;
begin
  select ownership, tech_status into v_owner, v_old from public.vehicles where id = p_vehicle and deleted_at is null for update;
  if not found then raise exception 'Không tìm thấy xe'; end if;
  if not (public.tms_has_role('bdsc')
          or (v_owner = 'thue_ngoai' and (public.tms_has_role('khkd') or public.tms_has_role('doi_xe')))) then
    raise exception 'Chỉ Trạm BDSC được đổi trạng thái kỹ thuật xe' using errcode = 'insufficient_privilege';
  end if;
  if p_status <> 'san_sang' and coalesce(trim(p_note), '') = '' then
    raise exception 'Phải ghi chú lý do (VD: thay má phanh, chờ phụ tùng…)';
  end if;
  perform set_config('v75.tms_tech_rpc', '1', true);
  update public.vehicles
     set tech_status = p_status, tech_status_note = nullif(trim(p_note), ''), tech_status_changed_at = now()
   where id = p_vehicle;
  perform set_config('v75.tms_tech_rpc', '', true);
end $$;

-- BGĐ duyệt định mức nhiên liệu
create or replace function public.tms_fuel_norm_approve(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tms_has_role('bgd') then
    raise exception 'Chỉ Ban Giám đốc duyệt định mức nhiên liệu' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('v75.tms_norm_rpc', '1', true);
  update public.vehicle_fuel_norms set approved_by = auth.uid(), approved_at = now()
   where id = p_id and approved_at is null and deleted_at is null;
  if not found then raise exception 'Định mức không tồn tại hoặc đã duyệt'; end if;
  perform set_config('v75.tms_norm_rpc', '', true);
end $$;

-- ---------------------------------------------------------------------
-- 10. TRIGGER touch + audit
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['vehicle_documents','maintenance_levels','vehicle_maintenance_plans',
                           'maintenance_records','vehicle_fuel_norms']
  loop
    execute format('drop trigger if exists trg_%s_touch on public.%I', t, t);
    execute format('create trigger trg_%s_touch before insert or update on public.%I
                    for each row execute function public.tms_touch()', t, t);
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
-- Số km: chỉ thêm (không sửa/xoá) — audit lần thêm
drop trigger if exists trg_audit_odometer_readings_ins on public.odometer_readings;
create trigger trg_audit_odometer_readings_ins after insert on public.odometer_readings
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- 11. RLS
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['vehicle_documents','odometer_readings','maintenance_levels',
                           'vehicle_maintenance_plans','maintenance_records','vehicle_fuel_norms','tms_alerts']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select, insert, update on public.vehicle_documents, public.maintenance_levels,
  public.vehicle_maintenance_plans, public.maintenance_records, public.vehicle_fuel_norms to authenticated;
grant select, insert on public.odometer_readings to authenticated;
grant select on public.tms_alerts to authenticated;

-- Hàm phụ cho policy: xe thuộc quyền ghi của người đang đăng nhập
create or replace function public.tms_can_write_vehicle(p_vehicle uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tms_has_role('bdsc') or exists (
    select 1 from public.vehicles v where v.id = p_vehicle and v.ownership = 'thue_ngoai'
       and (public.tms_has_role('khkd') or public.tms_has_role('doi_xe')));
$$;

drop policy if exists vdocs_read on public.vehicle_documents;
create policy vdocs_read on public.vehicle_documents for select to authenticated using (public.tms_is_staff());
drop policy if exists vdocs_write on public.vehicle_documents;
create policy vdocs_write on public.vehicle_documents for all to authenticated
  using (public.tms_can_write_vehicle(vehicle_id)) with check (public.tms_can_write_vehicle(vehicle_id));

drop policy if exists odo_read on public.odometer_readings;
create policy odo_read on public.odometer_readings for select to authenticated using (public.tms_is_staff());
drop policy if exists odo_insert on public.odometer_readings;
create policy odo_insert on public.odometer_readings for insert to authenticated
  with check (source in ('nhap_tay','dang_kiem') and (public.tms_has_role('bdsc') or exists (
    select 1 from public.vehicles v where v.id = vehicle_id and public.tms_has_role('doi_xe', v.team_department_id))));

drop policy if exists mlevels_read on public.maintenance_levels;
create policy mlevels_read on public.maintenance_levels for select to authenticated using (public.tms_is_staff());
drop policy if exists mlevels_write on public.maintenance_levels;
create policy mlevels_write on public.maintenance_levels for all to authenticated
  using (public.tms_has_role('bdsc')) with check (public.tms_has_role('bdsc'));

drop policy if exists mplans_read on public.vehicle_maintenance_plans;
create policy mplans_read on public.vehicle_maintenance_plans for select to authenticated using (public.tms_is_staff());
drop policy if exists mplans_write on public.vehicle_maintenance_plans;
create policy mplans_write on public.vehicle_maintenance_plans for all to authenticated
  using (public.tms_has_role('bdsc')) with check (public.tms_has_role('bdsc'));

drop policy if exists mrecords_read on public.maintenance_records;
create policy mrecords_read on public.maintenance_records for select to authenticated using (public.tms_is_staff());
drop policy if exists mrecords_write on public.maintenance_records;
create policy mrecords_write on public.maintenance_records for all to authenticated
  using (public.tms_has_role('bdsc')) with check (public.tms_has_role('bdsc'));

drop policy if exists fnorms_read on public.vehicle_fuel_norms;
create policy fnorms_read on public.vehicle_fuel_norms for select to authenticated using (public.tms_is_staff());
drop policy if exists fnorms_write on public.vehicle_fuel_norms;
create policy fnorms_write on public.vehicle_fuel_norms for all to authenticated
  using (public.tms_has_role('bdsc')) with check (public.tms_has_role('bdsc') and approved_at is null);

drop policy if exists alerts_read on public.tms_alerts;
create policy alerts_read on public.tms_alerts for select to authenticated using (public.tms_is_staff());

-- ---------------------------------------------------------------------
-- 12. STORAGE: ảnh/scan giấy tờ xe, phiếu bảo dưỡng, ảnh đồng hồ km
--     Đường dẫn: <vehicle_id>/<loại>/<uuid>.<đuôi>
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tms-vehicle-docs', 'tms-vehicle-docs', false, 5242880,
        array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;

drop policy if exists tms_vdocs_storage_read on storage.objects;
create policy tms_vdocs_storage_read on storage.objects for select to authenticated
  using (bucket_id = 'tms-vehicle-docs' and public.tms_is_staff());
drop policy if exists tms_vdocs_storage_insert on storage.objects;
create policy tms_vdocs_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'tms-vehicle-docs'
              and public.tms_can_write_vehicle(nullif(split_part(name, '/', 1), '')::uuid));

-- ---------------------------------------------------------------------
-- 13. CRON 00:20 giờ VN (17:20 UTC): việc hằng ngày + gọi Edge Function tms-notify
--     (push cho người có vai trò liên quan + email tóm tắt). Secret trong vault.
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'tms_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'tms_cron_secret',
      'Header x-cron-secret cho Edge Function tms-notify');
  end if;
end $$;

select cron.unschedule('v75_tms_daily') where exists (select 1 from cron.job where jobname = 'v75_tms_daily');
select cron.schedule('v75_tms_daily', '20 17 * * *', $cron$
  select public.tms_daily_job();
  select net.http_post(
    url := 'https://qvcqkciobetttltlqqjq.supabase.co/functions/v1/tms-notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'tms_cron_secret')),
    body := '{}'::jsonb);
$cron$);

-- ---------------------------------------------------------------------
-- 14. Chặn anon/public gọi hàm
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.tms_setting_num(text, numeric)', 'public.tms_doc_label(public.vehicle_doc_type)',
    'public.tms_vehicle_doc_expiry(uuid, public.vehicle_doc_type)', 'public.tms_vehicle_current_km(uuid)',
    'public.tms_fuel_norm_at(uuid, date)', 'public.tms_alert_level_for(date, date, int[])',
    'public.tms_vehicle_can_assign(uuid, timestamptz, timestamptz)', 'public.tms_fleet_status()',
    'public.tms_vehicle_set_tech_status(uuid, public.vehicle_tech_status, text)',
    'public.tms_fuel_norm_approve(uuid)', 'public.tms_alert_ack(uuid)', 'public.tms_can_write_vehicle(uuid)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- Chỉ cron / service_role chạy
  foreach f in array array['public.tms_generate_alerts(date)', 'public.tms_daily_job()',
                           'public.tms_vehicles_tech_guard()', 'public.tms_odometer_guard()',
                           'public.tms_plan_compute_due()', 'public.tms_maintenance_record_apply()',
                           'public.tms_fuel_norms_guard()', 'public.tms_today()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  grant execute on function public.tms_today() to authenticated;
end $$;

-- ---------------------------------------------------------------------
-- 15. Edge Function tms-notify (service_role) kiểm tra header cron
-- ---------------------------------------------------------------------
create or replace function public.tms_cron_secret_ok(p text)
returns boolean
language sql security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'tms_cron_secret' and decrypted_secret = p)
$$;
revoke all on function public.tms_cron_secret_ok(text) from public, anon, authenticated;
grant execute on function public.tms_cron_secret_ok(text) to service_role;
