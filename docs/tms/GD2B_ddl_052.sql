-- =====================================================================
-- 052 — TMS GĐ2B: SỬA CHỮA, BÁO GIÁ, PHỤ TÙNG/KHO, CHỐNG KHAI KHỐNG (v0.48.0)
-- Thiết kế: docs/tms/GD2B_sua_chua_vat_tu.md   (cần 051 áp trước: tms_alert_type += 'repair')
--
--   - vendors.kinds (nhà xe / gara / phụ tùng)
--   - parts               : danh mục phụ tùng, vật tư (tuổi thọ, thu hồi phụ tùng cũ, theo vị trí)
--   - repair_orders       : phiếu sửa chữa / bảo dưỡng (trạng thái chỉ đổi qua RPC)
--   - repair_files        : ảnh/file bằng chứng (bucket tms-vehicle-docs, <xe>/sua_chua/<phiếu>/…)
--   - repair_quotes + repair_quote_items : báo giá, so sánh, bổ sung; cờ chống khai khống (trigger)
--   - part_stock_moves    : sổ kho Trạm (chỉ thêm), tồn không âm, giá xuất bình quân
--   - RPC vòng đời phiếu, duyệt theo ngưỡng, nghiệm thu 2 bên, cảnh báo sửa chữa trong tms_daily_job
-- Bảo mật: RLS mọi bảng, REVOKE anon; RPC không cấp anon/public.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. ENUM
-- ---------------------------------------------------------------------
do $$ begin create type public.vendor_kind as enum ('cho_thue_xe','gara','phu_tung');
exception when duplicate_object then null; end $$;
do $$ begin create type public.repair_kind as enum ('sua_chua','bao_duong');
exception when duplicate_object then null; end $$;
do $$ begin create type public.repair_source as enum ('su_co','kiem_tra_xe','doi_xe','bdsc','dinh_ky');
exception when duplicate_object then null; end $$;
do $$ begin create type public.repair_priority as enum ('thuong','khan');
exception when duplicate_object then null; end $$;
do $$ begin create type public.repair_place as enum ('tram','gara_ngoai');
exception when duplicate_object then null; end $$;
do $$ begin create type public.repair_status as enum
  ('yeu_cau','tiep_nhan','cho_duyet','da_duyet','dang_sua','cho_nghiem_thu','hoan_thanh','huy');
exception when duplicate_object then null; end $$;
do $$ begin create type public.repair_quote_status as enum ('nhap','trinh','duyet','tu_choi','khong_chon');
exception when duplicate_object then null; end $$;
do $$ begin create type public.repair_item_type as enum ('phu_tung','vat_tu','nhan_cong','dich_vu_ngoai');
exception when duplicate_object then null; end $$;
do $$ begin create type public.repair_file_kind as enum
  ('hu_hong','bao_gia','phu_tung_cu','phu_tung_moi','hoa_don','bien_ban','sau_sua','khac');
exception when duplicate_object then null; end $$;
do $$ begin create type public.old_part_disposition as enum ('nhap_phe_lieu','tra_bao_hanh','gara_giu','huy_bo');
exception when duplicate_object then null; end $$;
do $$ begin create type public.stock_move_type as enum ('nhap','xuat','tra_lai','dieu_chinh');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. THAM SỐ
-- ---------------------------------------------------------------------
insert into public.tms_settings (key, value, description) values
  ('repair_approval_levels', '[{"max":5000000,"approver":"bdsc_head"},{"max":null,"approver":"bgd"}]',
   '[GIẢ ĐỊNH] Cấp duyệt sửa chữa theo tổng cộng dồn của phiếu (đ) — theo Quy chế chi tiêu nội bộ'),
  ('repair_min_quotes',      '{"amount":10000000,"count":2}',
   '[GIẢ ĐỊNH] Sửa ở gara ngoài từ amount đ phải có count báo giá của các nhà cung cấp khác nhau'),
  ('part_early_replace_pct', '50', 'Thay lại khi mới dùng < N% tuổi thọ (km hoặc tháng) ⇒ cờ thay sớm'),
  ('part_price_alert_pct',   '20', 'Đơn giá cao hơn trung vị 5 lần gần nhất quá N% ⇒ cờ giá cao'),
  ('repair_overdue_days',    '7',  'Xe nằm xưởng quá N ngày ⇒ cảnh báo'),
  ('repair_urgent_quote_hours', '24', 'Phiếu khẩn phải trình báo giá trong N giờ kể từ lúc bắt đầu sửa')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- 3. NHÀ CUNG CẤP: thêm loại
-- ---------------------------------------------------------------------
alter table public.vendors
  add column if not exists kinds public.vendor_kind[] not null default '{cho_thue_xe}';

-- ---------------------------------------------------------------------
-- 4. DANH MỤC PHỤ TÙNG / VẬT TƯ
-- ---------------------------------------------------------------------
create table if not exists public.parts (
  id                  uuid primary key default uuid_generate_v4(),
  code                varchar(30) not null unique,
  name                varchar(255) not null,
  item_type           public.repair_item_type not null check (item_type in ('phu_tung','vat_tu')),
  category            varchar(30) not null check (category in
                        ('lop','phanh','ac_quy','dau_mo','loc','dien','dieu_hoa','gam','dong_co','than_vo','khac')),
  unit                varchar(20) not null,
  life_km             integer check (life_km > 0),
  life_months         smallint check (life_months > 0),
  max_per_year        smallint check (max_per_year > 0),
  return_old_required boolean not null default false,
  track_position      boolean not null default false,
  note                text,
  created_at          timestamptz not null default now(),
  created_by          uuid references public.users(id) on delete set null,
  updated_at          timestamptz not null default now(),
  updated_by          uuid references public.users(id) on delete set null,
  deleted_at          timestamptz
);
insert into public.parts (code, name, item_type, category, unit, life_km, life_months, max_per_year, return_old_required, track_position, note) values
  ('PT-LOP',      'Lốp xe',                    'phu_tung', 'lop',      'chiếc', 40000, 36, 1, true,  true,  '[GIẢ ĐỊNH]'),
  ('PT-MAPHANH-T','Má phanh trước',             'phu_tung', 'phanh',    'bộ',    30000, 24, 2, true,  false, '[GIẢ ĐỊNH]'),
  ('PT-MAPHANH-S','Má phanh sau / guốc phanh',  'phu_tung', 'phanh',    'bộ',    40000, 24, 2, true,  false, '[GIẢ ĐỊNH]'),
  ('PT-ACQUY',    'Ắc quy',                     'phu_tung', 'ac_quy',   'chiếc', null,  24, 1, true,  false, '[GIẢ ĐỊNH]'),
  ('PT-CUROA',    'Dây curoa',                  'phu_tung', 'dong_co',  'sợi',   60000, 48, 1, true,  false, '[GIẢ ĐỊNH]'),
  ('PT-GIAMXOC',  'Giảm xóc',                   'phu_tung', 'gam',      'chiếc', 80000, 60, 1, true,  true,  '[GIẢ ĐỊNH]'),
  ('PT-DENPHA',   'Bóng đèn pha',               'phu_tung', 'dien',     'chiếc', null,  12, 2, false, true,  '[GIẢ ĐỊNH]'),
  ('PT-GATMUA',   'Lưỡi gạt mưa',               'phu_tung', 'than_vo',  'cặp',   null,  12, 2, false, false, '[GIẢ ĐỊNH]'),
  ('VT-DAUMAY',   'Dầu máy',                    'vat_tu',   'dau_mo',   'lít',   null,  null, null, false, false, '[GIẢ ĐỊNH] theo bảo dưỡng'),
  ('VT-DAUHOPSO', 'Dầu hộp số',                 'vat_tu',   'dau_mo',   'lít',   40000, 24, 1, false, false, '[GIẢ ĐỊNH]'),
  ('VT-NUOCMAT',  'Nước làm mát',               'vat_tu',   'dau_mo',   'lít',   null,  null, null, false, false, '[GIẢ ĐỊNH]'),
  ('VT-LOCDAU',   'Lọc dầu',                    'vat_tu',   'loc',      'chiếc', null,  null, null, false, false, '[GIẢ ĐỊNH] theo bảo dưỡng'),
  ('VT-LOCGIO',   'Lọc gió động cơ',            'vat_tu',   'loc',      'chiếc', 20000, 12, 2, false, false, '[GIẢ ĐỊNH]'),
  ('VT-LOCNL',    'Lọc nhiên liệu',             'vat_tu',   'loc',      'chiếc', 20000, 12, 2, false, false, '[GIẢ ĐỊNH]'),
  ('VT-GASDH',    'Gas điều hoà',               'vat_tu',   'dieu_hoa', 'lần',   null,  12, 2, false, false, '[GIẢ ĐỊNH]')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------
-- 5. PHIẾU SỬA CHỮA / BẢO DƯỠNG
-- ---------------------------------------------------------------------
create sequence if not exists public.repair_order_code_seq;
create sequence if not exists public.part_stock_code_seq;

create table if not exists public.repair_orders (
  id                   uuid primary key default uuid_generate_v4(),
  code                 varchar(30) not null unique default
                         'SC-' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYY') || '-' ||
                         lpad(nextval('public.repair_order_code_seq')::text, 4, '0'),
  vehicle_id           uuid not null references public.vehicles(id),
  team_department_id   uuid not null references public.departments(id),
  kind                 public.repair_kind not null default 'sua_chua',
  source               public.repair_source not null,
  incident_id          uuid references public.trip_incidents(id),
  maintenance_level_id uuid references public.maintenance_levels(id),
  priority             public.repair_priority not null default 'thuong',
  description          text not null check (length(trim(description)) >= 5),
  diagnosis            text,
  off_road             boolean not null default true,
  place                public.repair_place,
  vendor_id            uuid references public.vendors(id),
  status               public.repair_status not null default 'yeu_cau',
  in_at                timestamptz,
  odometer_in_km       numeric(10,1),
  approved_total       numeric(18,0) not null default 0 check (approved_total >= 0),
  started_at           timestamptz,
  finished_by          uuid references public.users(id) on delete set null,
  finished_at          timestamptz,
  invoice_no           varchar(50),
  invoice_seller_tax   varchar(14) check (invoice_seller_tax ~ '^[0-9]{10}(-[0-9]{3})?$'),
  invoice_date         date,
  invoice_amount       numeric(18,0) check (invoice_amount >= 0),
  invoice_file_id      uuid,                                   -- FK thêm sau repair_files
  warranty_months      smallint check (warranty_months >= 0),
  warranty_km          integer check (warranty_km >= 0),
  accepted_by          uuid references public.users(id) on delete set null,
  accepted_at          timestamptz,
  out_at               timestamptz,
  odometer_out_km      numeric(10,1),
  accept_note          text,
  actual_total         numeric(18,0) check (actual_total >= 0),
  cancel_reason        text,
  created_at           timestamptz not null default now(),
  created_by           uuid references public.users(id) on delete set null,
  updated_at           timestamptz not null default now(),
  updated_by           uuid references public.users(id) on delete set null,
  check (kind = 'sua_chua' or maintenance_level_id is not null),
  check (status <> 'huy' or coalesce(trim(cancel_reason), '') <> '')
);
create unique index if not exists uq_repair_orders_incident
  on public.repair_orders(incident_id) where incident_id is not null and status <> 'huy';
create unique index if not exists uq_repair_orders_invoice
  on public.repair_orders(invoice_seller_tax, invoice_no) where invoice_no is not null;
create index if not exists idx_repair_orders_vehicle on public.repair_orders(vehicle_id, created_at desc);
create index if not exists idx_repair_orders_open on public.repair_orders(status)
  where status not in ('hoan_thanh','huy');

create table if not exists public.repair_files (
  id            uuid primary key default uuid_generate_v4(),
  order_id      uuid not null references public.repair_orders(id),
  item_id       uuid,                                    -- FK thêm sau repair_quote_items
  kind          public.repair_file_kind not null,
  storage_path  text not null,
  sha256        char(64) not null check (sha256 ~ '^[0-9a-f]{64}$'),
  taken_at      timestamptz,
  lat           numeric(9,6),
  lng           numeric(9,6),
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.users(id) on delete set null
);
create unique index if not exists uq_repair_files_sha on public.repair_files(sha256);
create index if not exists idx_repair_files_order on public.repair_files(order_id);

alter table public.repair_orders
  drop constraint if exists fk_repair_orders_invoice_file,
  add constraint fk_repair_orders_invoice_file foreign key (invoice_file_id) references public.repair_files(id);

create table if not exists public.repair_quotes (
  id                  uuid primary key default uuid_generate_v4(),
  order_id            uuid not null references public.repair_orders(id),
  code                varchar(40) not null unique,
  round               smallint not null default 1 check (round >= 1),
  is_supplement       boolean generated always as (round > 1) stored,
  place               public.repair_place not null,
  vendor_id           uuid references public.vendors(id),
  quote_date          date not null default ((now() at time zone 'Asia/Ho_Chi_Minh')::date),
  total_amount        numeric(18,0) not null default 0 check (total_amount >= 0),
  file_id             uuid references public.repair_files(id),
  sole_source_reason  text,
  status              public.repair_quote_status not null default 'nhap',
  submitted_by        uuid references public.users(id) on delete set null,
  submitted_at        timestamptz,
  decided_by          uuid references public.users(id) on delete set null,
  decided_at          timestamptz,
  decision_note       text,
  note                text,
  created_at          timestamptz not null default now(),
  created_by          uuid references public.users(id) on delete set null,
  updated_at          timestamptz not null default now(),
  updated_by          uuid references public.users(id) on delete set null,
  check ((place = 'tram' and vendor_id is null) or (place = 'gara_ngoai' and vendor_id is not null))
);
create index if not exists idx_repair_quotes_order on public.repair_quotes(order_id, round);
create unique index if not exists uq_repair_quotes_one_pending
  on public.repair_quotes(order_id) where status = 'trinh';

create table if not exists public.repair_quote_items (
  id                    uuid primary key default uuid_generate_v4(),
  quote_id              uuid not null references public.repair_quotes(id) on delete cascade,
  line_no               smallint not null default 1,
  item_type             public.repair_item_type not null,
  part_id               uuid references public.parts(id),
  description           varchar(255) not null,
  position              varchar(30),
  unit                  varchar(20) not null,
  qty                   numeric(10,2) not null check (qty > 0),
  unit_price            numeric(18,0) not null check (unit_price >= 0),
  amount                numeric(18,0) generated always as (round(qty * unit_price)) stored,
  from_stock            boolean not null default false,
  warranty_months       smallint check (warranty_months >= 0),
  warranty_km           integer check (warranty_km >= 0),
  flags                 text[] not null default '{}',
  flag_note             text,
  justification         text,
  done_qty              numeric(10,2) check (done_qty >= 0),
  done_note             text,
  new_part_serial       varchar(100),
  old_part_disposition  public.old_part_disposition,
  created_at            timestamptz not null default now(),
  created_by            uuid references public.users(id) on delete set null,
  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.users(id) on delete set null,
  check (item_type in ('nhan_cong','dich_vu_ngoai') or part_id is not null),
  check (done_qty is null or done_qty <= qty)
);
create index if not exists idx_repair_items_quote on public.repair_quote_items(quote_id);
create index if not exists idx_repair_items_part on public.repair_quote_items(part_id) where part_id is not null;

alter table public.repair_files
  drop constraint if exists fk_repair_files_item,
  add constraint fk_repair_files_item foreign key (item_id) references public.repair_quote_items(id);

create table if not exists public.part_stock_moves (
  id                  uuid primary key default uuid_generate_v4(),
  code                varchar(30) not null unique,
  part_id             uuid not null references public.parts(id),
  move_type           public.stock_move_type not null,
  qty                 numeric(10,2) not null check (qty <> 0),
  unit_price          numeric(18,0) check (unit_price >= 0),
  vendor_id           uuid references public.vendors(id),
  invoice_no          varchar(50),
  invoice_seller_tax  varchar(14) check (invoice_seller_tax ~ '^[0-9]{10}(-[0-9]{3})?$'),
  invoice_date        date,
  repair_order_id     uuid references public.repair_orders(id),
  quote_item_id       uuid references public.repair_quote_items(id),
  file_id             uuid references public.repair_files(id),
  moved_at            timestamptz not null default now(),
  note                text,
  created_at          timestamptz not null default now(),
  created_by          uuid references public.users(id) on delete set null,
  check ((move_type in ('nhap','tra_lai') and qty > 0) or (move_type = 'xuat' and qty < 0) or move_type = 'dieu_chinh'),
  check (move_type <> 'nhap' or unit_price is not null),
  check (move_type <> 'xuat' or repair_order_id is not null),
  check (move_type <> 'dieu_chinh' or coalesce(trim(note), '') <> '')
);
create index if not exists idx_stock_moves_part on public.part_stock_moves(part_id, moved_at);
create unique index if not exists uq_stock_moves_invoice
  on public.part_stock_moves(invoice_seller_tax, invoice_no, part_id) where invoice_no is not null;

-- Liên kết bảng có sẵn
alter table public.trip_incidents add column if not exists repair_order_id uuid references public.repair_orders(id);
alter table public.tms_alerts     add column if not exists repair_order_id uuid references public.repair_orders(id);
alter table public.maintenance_records
  drop constraint if exists fk_maint_records_work_order,
  add constraint fk_maint_records_work_order foreign key (work_order_ref) references public.repair_orders(id);

-- Phiếu bảo dưỡng sinh từ phiếu sửa chữa: km vào/ra đã ghi theo giờ thật ⇒ không ghi thêm km lúc 12:00
-- (thay bản 044; giữ nguyên phần cập nhật kế hoạch)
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
  if new.work_order_ref is null then
    insert into public.odometer_readings (vehicle_id, reading_km, read_at, source, note)
    values (new.vehicle_id, new.odometer_km,
            (new.done_date + time '12:00') at time zone 'Asia/Ho_Chi_Minh', 'bao_duong',
            'Theo phiếu bảo dưỡng ' || new.code);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 6. HÀM PHỤ
-- ---------------------------------------------------------------------
create or replace function public.tms_is_bdsc_head()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_he_thong()
      or (public.tms_has_role('bdsc') and public.current_user_role() = 'truong_phong');
$$;

-- Hoá đơn đã dùng ở phiếu sửa / phiếu nhập kho khác?
create or replace function public.tms__invoice_used(p_tax text, p_no text, p_except_order uuid, p_except_move uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select 'phiếu ' || code from public.repair_orders
      where invoice_seller_tax = p_tax and upper(trim(invoice_no)) = upper(trim(p_no))
        and id is distinct from p_except_order limit 1),
    (select 'phiếu nhập kho ' || code from public.part_stock_moves
      where invoice_seller_tax = p_tax and upper(trim(invoice_no)) = upper(trim(p_no))
        and id is distinct from p_except_move limit 1));
$$;

-- Cấp duyệt theo tổng cộng dồn
create or replace function public.tms_repair_approval_level(p_order uuid, p_add numeric)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((
    select l->>'approver'
      from jsonb_array_elements((select value from public.tms_settings where key = 'repair_approval_levels')) with ordinality as t(l, n)
     where l->>'max' is null
        or (select approved_total from public.repair_orders where id = p_order) + coalesce(p_add, 0) <= (l->>'max')::numeric
     order by n limit 1), 'bgd');
$$;

-- Đổi trạng thái kỹ thuật xe (dùng cơ chế GĐ2A)
create or replace function public.tms__repair_set_tech(p_vehicle uuid, p_status public.vehicle_tech_status, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('v75.tms_tech_rpc', '1', true);
  update public.vehicles set tech_status = p_status, tech_status_note = p_note, tech_status_changed_at = now()
   where id = p_vehicle;
  perform set_config('v75.tms_tech_rpc', '', true);
end $$;

-- Trả xe về sẵn sàng nếu không còn phiếu nằm xưởng khác
create or replace function public.tms__repair_release_vehicle(p_vehicle uuid, p_except uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.repair_orders
              where vehicle_id = p_vehicle and id <> p_except and off_road
                and status in ('tiep_nhan','cho_duyet','da_duyet','dang_sua','cho_nghiem_thu')) then
    return;
  end if;
  if (select tech_status from public.vehicles where id = p_vehicle) in ('sua_chua','bao_duong') then
    perform public.tms__repair_set_tech(p_vehicle, 'san_sang', null);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7. TRIGGER
-- ---------------------------------------------------------------------
-- 7a. Báo giá: khoá khi đã trình; mã + lượt tự sinh
create or replace function public.tms_repair_quotes_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare o public.repair_orders; v_rpc boolean := coalesce(current_setting('v75.tms_repair_rpc', true), '') = '1';
begin
  if tg_op = 'DELETE' then
    if old.status <> 'nhap' then raise exception 'Báo giá đã trình/duyệt không xoá được' using errcode = 'check_violation'; end if;
    return old;
  end if;
  select * into o from public.repair_orders where id = new.order_id;
  if tg_op = 'INSERT' then
    if o.status not in ('tiep_nhan','cho_duyet','da_duyet','dang_sua') then
      raise exception 'Phiếu % đang "%" — chỉ lập báo giá sau khi tiếp nhận và trước khi báo hoàn thành', o.code, o.status
        using errcode = 'check_violation';
    end if;
    new.status := 'nhap'; new.submitted_by := null; new.submitted_at := null;
    new.decided_by := null; new.decided_at := null; new.total_amount := 0;
    new.round := coalesce((select max(round) from public.repair_quotes where order_id = new.order_id and status = 'duyet'), 0) + 1;
    new.code := o.code || '-BG' || ((select count(*) from public.repair_quotes where order_id = new.order_id) + 1);
  elsif not v_rpc then
    if old.status <> 'nhap' then
      raise exception 'Báo giá % đã trình/duyệt — không sửa được (phát sinh thì lập báo giá bổ sung)', old.code
        using errcode = 'check_violation';
    end if;
    if new.status is distinct from old.status or new.order_id <> old.order_id or new.round <> old.round
       or new.submitted_by is distinct from old.submitted_by or new.decided_by is distinct from old.decided_by
       or new.total_amount <> old.total_amount or new.code <> old.code then
      raise exception 'Trình / duyệt báo giá phải dùng chức năng riêng' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if new.place = 'gara_ngoai' and not exists (select 1 from public.vendors where id = new.vendor_id and 'gara' = any(kinds)) then
    raise exception 'Nhà cung cấp phải thuộc loại "Gara"' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists trg_repair_quotes_guard on public.repair_quotes;
create trigger trg_repair_quotes_guard before insert or update or delete on public.repair_quotes
  for each row execute function public.tms_repair_quotes_guard();

-- 7b. Hạng mục: khoá theo báo giá + tính cờ chống khai khống
create or replace function public.tms_repair_items_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  q        public.repair_quotes;
  o        public.repair_orders;
  p        public.parts;
  prev     record;
  v_km     numeric;
  v_today  date := public.tms_today();
  v_pct    numeric := public.tms_setting_num('part_early_replace_pct', 50);
  v_ppct   numeric := public.tms_setting_num('part_price_alert_pct', 20);
  v_used_km numeric; v_used_m numeric; v_cnt int; v_median numeric;
  v_flags  text[] := '{}'; v_notes text[] := '{}';
  v_rpc    boolean := coalesce(current_setting('v75.tms_repair_rpc', true), '') = '1';
begin
  select * into q from public.repair_quotes where id = coalesce(new.quote_id, old.quote_id);
  if tg_op = 'DELETE' then
    if q.status <> 'nhap' then raise exception 'Báo giá đã trình — không xoá hạng mục' using errcode = 'check_violation'; end if;
    return old;
  end if;
  if q.status <> 'nhap' then
    if not v_rpc then
      raise exception 'Báo giá % đã trình/duyệt — không sửa hạng mục', q.code using errcode = 'check_violation';
    end if;
    return new;     -- RPC ghi kết quả thực hiện: không tính lại cờ
  end if;
  if tg_op = 'INSERT' or not v_rpc then
    new.done_qty := null; new.done_note := null; new.new_part_serial := null; new.old_part_disposition := null;
  end if;
  if new.from_stock and q.place <> 'tram' then
    raise exception 'Chỉ báo giá Trạm tự làm mới lấy phụ tùng từ kho' using errcode = 'check_violation';
  end if;
  select * into o from public.repair_orders where id = q.order_id;

  if new.part_id is not null then
    select * into p from public.parts where id = new.part_id;
    if p.track_position and coalesce(trim(new.position), '') = '' then
      raise exception '"%": phải ghi vị trí (VD truoc_trai)', p.name using errcode = 'check_violation';
    end if;
    v_km := coalesce(o.odometer_in_km, public.tms_vehicle_current_km(o.vehicle_id));

    -- Lần thay gần nhất cùng xe + cùng phụ tùng (+ cùng vị trí)
    select o2.code, coalesce(o2.odometer_out_km, o2.odometer_in_km) as km,
           (coalesce(o2.out_at, o2.finished_at) at time zone 'Asia/Ho_Chi_Minh')::date as d,
           coalesce(i.warranty_months, o2.warranty_months) as w_m, coalesce(i.warranty_km, o2.warranty_km) as w_km
      into prev
      from public.repair_quote_items i
      join public.repair_quotes q2 on q2.id = i.quote_id and q2.status = 'duyet'
      join public.repair_orders o2 on o2.id = q2.order_id and o2.status = 'hoan_thanh'
     where o2.vehicle_id = o.vehicle_id and o2.id <> o.id and i.part_id = new.part_id and i.done_qty > 0
       and (not p.track_position or i.position is not distinct from new.position)
     order by o2.out_at desc nulls last limit 1;
    if found then
      v_used_km := case when v_km is not null and prev.km is not null then v_km - prev.km end;
      v_used_m  := (v_today - prev.d) / 30.4;
      if (p.life_km is not null and v_used_km is not null and v_used_km < p.life_km * v_pct / 100)
         or (p.life_months is not null and v_used_m < p.life_months * v_pct / 100) then
        v_flags := v_flags || 'thay_som'::text;
        v_notes := v_notes || format('Thay sớm: lần trước %s ở %s km (%s) — mới dùng %s km / %s tháng (tuổi thọ %s km / %s tháng)',
          to_char(prev.d, 'DD/MM/YYYY'), coalesce(to_char(prev.km, 'FM999G999G990'), '?'), prev.code,
          coalesce(to_char(v_used_km, 'FM999G999G990'), '?'), round(v_used_m, 1),
          coalesce(p.life_km::text, '–'), coalesce(p.life_months::text, '–'));
      end if;
      if (prev.w_m is not null and prev.w_m > 0 and prev.d + make_interval(months => prev.w_m) >= v_today)
         or (prev.w_km is not null and prev.w_km > 0 and v_used_km is not null and v_used_km <= prev.w_km) then
        v_flags := v_flags || 'con_bao_hanh'::text;
        v_notes := v_notes || format('Còn bảo hành từ %s (%s tháng / %s km) — yêu cầu nhà cung cấp bảo hành',
          prev.code, coalesce(prev.w_m::text, '–'), coalesce(prev.w_km::text, '–'));
      end if;
    end if;

    if p.max_per_year is not null then
      select count(*) into v_cnt
        from public.repair_quote_items i
        join public.repair_quotes q2 on q2.id = i.quote_id and q2.status = 'duyet'
        join public.repair_orders o2 on o2.id = q2.order_id and o2.status = 'hoan_thanh'
       where o2.vehicle_id = o.vehicle_id and i.part_id = new.part_id and i.done_qty > 0
         and (not p.track_position or i.position is not distinct from new.position)
         and o2.out_at > now() - interval '365 days';
      if v_cnt >= p.max_per_year then
        v_flags := v_flags || 'lap_lai'::text;
        v_notes := v_notes || format('Lặp lại: đã thay %s lần trong 12 tháng (tối đa %s)', v_cnt, p.max_per_year);
      end if;
    end if;

    select percentile_cont(0.5) within group (order by price) into v_median from (
      select unit_price as price, ts from (
        select i.unit_price, q2.decided_at as ts
          from public.repair_quote_items i join public.repair_quotes q2 on q2.id = i.quote_id and q2.status = 'duyet'
         where i.part_id = new.part_id and i.id is distinct from new.id
        union all
        select m.unit_price, m.moved_at from public.part_stock_moves m
         where m.part_id = new.part_id and m.move_type = 'nhap') x
       order by ts desc nulls last limit 5) y;
    if v_median is not null and v_median > 0 and new.unit_price > v_median * (1 + v_ppct / 100) then
      v_flags := v_flags || 'gia_cao'::text;
      v_notes := v_notes || format('Giá cao: %s đ > trung vị 5 lần gần nhất %s đ (+%s%%)',
        to_char(new.unit_price, 'FM999G999G999G990'), to_char(round(v_median), 'FM999G999G999G990'),
        round((new.unit_price / v_median - 1) * 100));
    end if;
  end if;

  new.flags := v_flags;
  new.flag_note := nullif(array_to_string(v_notes, E'\n'), '');
  return new;
end $$;
drop trigger if exists trg_repair_items_guard on public.repair_quote_items;
create trigger trg_repair_items_guard before insert or update or delete on public.repair_quote_items
  for each row execute function public.tms_repair_items_guard();

-- 7c. Tổng báo giá
create or replace function public.tms_repair_items_total()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_q uuid := coalesce(new.quote_id, old.quote_id);
begin
  if tg_op = 'UPDATE' and new.qty = old.qty and new.unit_price = old.unit_price then return null; end if;
  perform set_config('v75.tms_repair_rpc', '1', true);
  update public.repair_quotes set total_amount = coalesce((select sum(amount) from public.repair_quote_items where quote_id = v_q), 0)
   where id = v_q;
  perform set_config('v75.tms_repair_rpc', '', true);
  return null;
end $$;
drop trigger if exists trg_repair_items_total on public.repair_quote_items;
create trigger trg_repair_items_total after insert or update or delete on public.repair_quote_items
  for each row execute function public.tms_repair_items_total();

-- 7d. File: đúng thư mục, file phải có trên bucket, hạng mục đúng phiếu
create or replace function public.tms_repair_files_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare o public.repair_orders; v_dup text;
begin
  select * into o from public.repair_orders where id = new.order_id;
  new.created_at := now(); new.created_by := auth.uid();
  if new.storage_path not like o.vehicle_id || '/sua_chua/' || o.id || '/%' then
    raise exception 'Đường dẫn file phải là <xe>/sua_chua/<phiếu>/…' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'tms-vehicle-docs' and name = new.storage_path) then
    raise exception 'Chưa tải file lên kho lưu trữ' using errcode = 'check_violation';
  end if;
  if new.item_id is not null and not exists (
      select 1 from public.repair_quote_items i join public.repair_quotes q on q.id = i.quote_id
       where i.id = new.item_id and q.order_id = new.order_id) then
    raise exception 'Hạng mục không thuộc phiếu này' using errcode = 'check_violation';
  end if;
  select ro.code into v_dup from public.repair_files f join public.repair_orders ro on ro.id = f.order_id
   where f.sha256 = new.sha256 limit 1;
  if v_dup is not null then
    raise exception 'Ảnh/file này đã dùng ở phiếu % — không dùng lại', v_dup using errcode = 'unique_violation';
  end if;
  return new;
end $$;
drop trigger if exists trg_repair_files_guard on public.repair_files;
create trigger trg_repair_files_guard before insert on public.repair_files
  for each row execute function public.tms_repair_files_guard();

-- 7e. Sổ kho: mã, tồn không âm, giá xuất bình quân, hoá đơn trùng
create or replace function public.tms_stock_moves_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_on_hand numeric; v_avg numeric; v_used text;
begin
  new.created_at := now(); new.created_by := auth.uid();
  new.code := case new.move_type when 'nhap' then 'NK-' when 'xuat' then 'XK-' when 'tra_lai' then 'TL-' else 'DC-' end
              || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYY') || '-'
              || lpad(nextval('public.part_stock_code_seq')::text, 4, '0');
  perform pg_advisory_xact_lock(hashtext('tms_stock:' || new.part_id));
  select coalesce(sum(qty), 0) into v_on_hand from public.part_stock_moves where part_id = new.part_id;
  if v_on_hand + new.qty < 0 then
    raise exception 'Kho không đủ "%": tồn %, cần %', (select name from public.parts where id = new.part_id),
      v_on_hand, -new.qty using errcode = 'check_violation';
  end if;
  if new.move_type = 'xuat' then
    select round(sum(qty * unit_price) / nullif(sum(qty), 0)) into v_avg
      from public.part_stock_moves where part_id = new.part_id and move_type = 'nhap';
    new.unit_price := coalesce(v_avg, 0);
  end if;
  if new.invoice_no is not null then
    if new.invoice_seller_tax is null or new.invoice_date is null then
      raise exception 'Hoá đơn nhập: cần đủ số, MST người bán, ngày' using errcode = 'check_violation';
    end if;
    -- Một hoá đơn nhập được nhiều phụ tùng (nhiều dòng) của CÙNG nhà cung cấp; không trùng phiếu sửa chữa
    select coalesce(
      (select 'phiếu ' || code from public.repair_orders
        where invoice_seller_tax = new.invoice_seller_tax and upper(trim(invoice_no)) = upper(trim(new.invoice_no)) limit 1),
      (select 'phiếu nhập kho ' || code from public.part_stock_moves
        where invoice_seller_tax = new.invoice_seller_tax and upper(trim(invoice_no)) = upper(trim(new.invoice_no))
          and (part_id = new.part_id or vendor_id is distinct from new.vendor_id) limit 1))
      into v_used;
    if v_used is not null then
      raise exception 'Hoá đơn % (MST %) đã dùng ở %', new.invoice_no, new.invoice_seller_tax, v_used
        using errcode = 'unique_violation';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_stock_moves_guard on public.part_stock_moves;
create trigger trg_stock_moves_guard before insert on public.part_stock_moves
  for each row execute function public.tms_stock_moves_guard();

-- ---------------------------------------------------------------------
-- 8. RPC VÒNG ĐỜI PHIẾU
-- ---------------------------------------------------------------------
create or replace function public.tms_repair_create(p_vehicle uuid, p_kind public.repair_kind, p_source public.repair_source,
  p_incident uuid, p_level uuid, p_priority public.repair_priority, p_description text, p_off_road boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.vehicles; inc public.trip_incidents; v_id uuid; v_code text; v_open text[];
begin
  select * into v from public.vehicles where id = p_vehicle and deleted_at is null;
  if not found then raise exception 'Không tìm thấy xe'; end if;
  if v.ownership <> 'v75' then
    raise exception 'Xe thuê ngoài do nhà xe tự sửa — dùng "Trạng thái kỹ thuật"' using errcode = 'check_violation';
  end if;
  if not (public.tms_has_role('bdsc') or public.tms_has_role('doi_xe', v.team_department_id)) then
    raise exception 'Chỉ Trạm BDSC hoặc Đội xe quản lý xe này được lập phiếu' using errcode = 'insufficient_privilege';
  end if;
  if p_incident is not null then
    select * into inc from public.trip_incidents where id = p_incident for update;
    if not found or inc.vehicle_id is distinct from p_vehicle then
      raise exception 'Sự cố không thuộc xe này' using errcode = 'check_violation';
    end if;
  end if;
  select array_agg(code order by created_at) into v_open from public.repair_orders
   where vehicle_id = p_vehicle and status not in ('hoan_thanh','huy');

  perform set_config('v75.tms_repair_rpc', '1', true);
  insert into public.repair_orders (vehicle_id, team_department_id, kind, source, incident_id, maintenance_level_id,
                                    priority, description, off_road)
  values (p_vehicle, v.team_department_id, coalesce(p_kind, 'sua_chua'),
          case when p_incident is not null then 'su_co' else p_source end, p_incident,
          p_level, coalesce(p_priority, 'thuong'), trim(p_description), coalesce(p_off_road, true))
  returning id, code into v_id, v_code;
  if p_incident is not null then
    update public.trip_incidents set status = 'dang_xu_ly', repair_order_id = v_id, handled_by = auth.uid(), handled_at = now(),
           handled_note = concat_ws(E'\n', handled_note, 'Lập phiếu sửa chữa ' || v_code) where id = p_incident;
  end if;
  perform set_config('v75.tms_repair_rpc', '', true);
  return jsonb_build_object('id', v_id, 'code', v_code,
    'warnings', case when v_open is null then '[]'::jsonb
                     else jsonb_build_array('Xe đang có phiếu chưa xong: ' || array_to_string(v_open, ', ')) end);
end $$;

create or replace function public.tms_repair_receive(p_order uuid, p_odometer_km numeric, p_diagnosis text, p_off_road boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.repair_orders; v_aff jsonb;
begin
  if not public.tms_has_role('bdsc') then raise exception 'Chỉ Trạm BDSC tiếp nhận xe' using errcode = 'insufficient_privilege'; end if;
  select * into o from public.repair_orders where id = p_order for update;
  if not found or o.status <> 'yeu_cau' then raise exception 'Phiếu không ở trạng thái "Yêu cầu"'; end if;
  if p_odometer_km is null then raise exception 'Nhập số km lúc vào xưởng'; end if;
  insert into public.odometer_readings (vehicle_id, reading_km, read_at, source, note)
  values (o.vehicle_id, p_odometer_km, now(), 'bao_duong', 'Vào xưởng — phiếu ' || o.code);
  update public.repair_orders set status = 'tiep_nhan', in_at = now(), odometer_in_km = p_odometer_km,
         diagnosis = nullif(trim(p_diagnosis), ''), off_road = coalesce(p_off_road, o.off_road)
   where id = p_order;
  if coalesce(p_off_road, o.off_road) then
    perform public.tms__repair_set_tech(o.vehicle_id,
      case when o.kind = 'bao_duong' then 'bao_duong' else 'sua_chua' end::public.vehicle_tech_status,
      o.code || ': ' || left(o.description, 120));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('order_id', t.id, 'code', t.code,
           'from', lower(a.period), 'to', upper(a.period)) order by lower(a.period)), '[]'::jsonb)
    into v_aff
    from public.trip_assignments a join public.trip_orders t on t.id = a.order_id
   where a.vehicle_id = o.vehicle_id and a.status = 'active' and upper(a.period) > now()
     and t.status not in ('hoan_thanh','huy');
  return jsonb_build_object('affected_orders', v_aff);
end $$;

create or replace function public.tms_repair_set_diagnosis(p_order uuid, p_diagnosis text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tms_has_role('bdsc') then raise exception 'Không có quyền' using errcode = 'insufficient_privilege'; end if;
  update public.repair_orders set diagnosis = nullif(trim(p_diagnosis), '')
   where id = p_order and status not in ('hoan_thanh','huy');
  if not found then raise exception 'Phiếu đã đóng'; end if;
end $$;

create or replace function public.tms_repair_submit(p_quote uuid, p_sole_source_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  q public.repair_quotes; o public.repair_orders;
  v_min jsonb := (select value from public.tms_settings where key = 'repair_min_quotes');
  v_bad text; v_vendors int; v_level text;
begin
  if not public.tms_has_role('bdsc') then raise exception 'Chỉ Trạm BDSC trình báo giá' using errcode = 'insufficient_privilege'; end if;
  select * into q from public.repair_quotes where id = p_quote for update;
  if not found or q.status <> 'nhap' then raise exception 'Báo giá không ở trạng thái nháp'; end if;
  select * into o from public.repair_orders where id = q.order_id for update;
  if not (o.status = 'tiep_nhan'
          or (o.status in ('da_duyet','dang_sua') and q.round > 1)
          or (o.status = 'dang_sua' and o.priority = 'khan' and q.round = 1)) then
    raise exception 'Phiếu % đang "%" — không trình được báo giá này', o.code, o.status;
  end if;
  if q.total_amount <= 0 or not exists (select 1 from public.repair_quote_items where quote_id = q.id) then
    raise exception 'Báo giá phải có hạng mục và tổng tiền > 0' using errcode = 'check_violation';
  end if;
  if q.place = 'gara_ngoai' and q.file_id is null then
    raise exception 'Đính kèm ảnh/scan báo giá của gara' using errcode = 'check_violation';
  end if;
  select string_agg(description, '; ') into v_bad from public.repair_quote_items
   where quote_id = q.id and flags && array['thay_som','con_bao_hanh','lap_lai']
     and length(coalesce(trim(justification), '')) < 10;
  if v_bad is not null then
    raise exception 'Cần giải trình (≥ 10 ký tự) cho hạng mục có cờ: %', v_bad using errcode = 'check_violation';
  end if;
  if q.place = 'gara_ngoai' and q.total_amount >= coalesce((v_min->>'amount')::numeric, 10000000) then
    select count(distinct vendor_id) into v_vendors from public.repair_quotes
     where order_id = q.order_id and round = q.round and place = 'gara_ngoai'
       and status in ('nhap','trinh') and total_amount > 0;
    if v_vendors < coalesce((v_min->>'count')::int, 2) then
      if coalesce(trim(p_sole_source_reason), '') = '' then
        raise exception 'Cần ít nhất % báo giá của các gara khác nhau, hoặc ghi lý do chỉ định',
          coalesce((v_min->>'count')::int, 2) using errcode = 'check_violation';
      end if;
    else
      p_sole_source_reason := null;
    end if;
  else
    p_sole_source_reason := null;
  end if;

  perform set_config('v75.tms_repair_rpc', '1', true);
  update public.repair_quotes set status = 'trinh', submitted_by = auth.uid(), submitted_at = now(),
         sole_source_reason = nullif(trim(p_sole_source_reason), '') where id = q.id;
  if o.status = 'tiep_nhan' then
    update public.repair_orders set status = 'cho_duyet' where id = o.id;
  end if;
  perform set_config('v75.tms_repair_rpc', '', true);
  v_level := case when p_sole_source_reason is not null then 'bgd'
                  else public.tms_repair_approval_level(o.id, q.total_amount) end;
  return jsonb_build_object('approver', v_level);
end $$;

create or replace function public.tms_repair_decide(p_quote uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare q public.repair_quotes; o public.repair_orders; v_level text;
begin
  select * into q from public.repair_quotes where id = p_quote for update;
  if not found or q.status <> 'trinh' then raise exception 'Báo giá không ở trạng thái chờ duyệt'; end if;
  select * into o from public.repair_orders where id = q.order_id for update;
  v_level := case when q.sole_source_reason is not null then 'bgd'
                  else public.tms_repair_approval_level(o.id, q.total_amount) end;
  if not (public.tms_has_role('bgd') or (v_level = 'bdsc_head' and public.tms_is_bdsc_head())) then
    raise exception 'Báo giá % cần % duyệt', q.code, case v_level when 'bgd' then 'Ban Giám đốc' else 'Trưởng trạm BDSC' end
      using errcode = 'insufficient_privilege';
  end if;
  if auth.uid() in (q.created_by, q.submitted_by) then
    raise exception 'Không được tự duyệt báo giá mình lập / trình' using errcode = 'insufficient_privilege';
  end if;
  if not coalesce(p_approve, false) and coalesce(trim(p_note), '') = '' then
    raise exception 'Ghi lý do từ chối';
  end if;

  perform set_config('v75.tms_repair_rpc', '1', true);
  update public.repair_quotes set status = case when p_approve then 'duyet' else 'tu_choi' end::public.repair_quote_status,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '') where id = q.id;
  if p_approve then
    update public.repair_quotes set status = 'khong_chon'
     where order_id = q.order_id and round = q.round and id <> q.id and status = 'nhap';
    update public.repair_orders set approved_total = approved_total + q.total_amount,
           place = case when q.round = 1 then q.place else place end,
           vendor_id = case when q.round = 1 then q.vendor_id else vendor_id end,
           status = case when status = 'cho_duyet' then 'da_duyet'::public.repair_status else status end
     where id = o.id;
  elsif o.status = 'cho_duyet' then
    update public.repair_orders set status = 'tiep_nhan' where id = o.id;
  end if;
  perform set_config('v75.tms_repair_rpc', '', true);
end $$;

create or replace function public.tms_repair_start(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.repair_orders;
begin
  if not public.tms_has_role('bdsc') then raise exception 'Không có quyền' using errcode = 'insufficient_privilege'; end if;
  select * into o from public.repair_orders where id = p_order for update;
  if not found or not (o.status = 'da_duyet' or (o.status = 'tiep_nhan' and o.priority = 'khan')) then
    raise exception 'Chỉ bắt đầu sửa khi báo giá đã duyệt (hoặc phiếu khẩn đã tiếp nhận)';
  end if;
  update public.repair_orders set status = 'dang_sua', started_at = now() where id = p_order;
end $$;

create or replace function public.tms_repair_item_done(p_item uuid, p_done_qty numeric, p_done_note text,
  p_serial text, p_disposition public.old_part_disposition)
returns void language plpgsql security definer set search_path = public as $$
declare i public.repair_quote_items; q public.repair_quotes; o public.repair_orders;
begin
  if not public.tms_has_role('bdsc') then raise exception 'Không có quyền' using errcode = 'insufficient_privilege'; end if;
  select * into i from public.repair_quote_items where id = p_item;
  select * into q from public.repair_quotes where id = i.quote_id;
  select * into o from public.repair_orders where id = q.order_id;
  if q.status <> 'duyet' or o.status <> 'dang_sua' then
    raise exception 'Chỉ ghi kết quả hạng mục đã duyệt khi phiếu đang sửa';
  end if;
  if p_done_qty is null or p_done_qty < 0 or p_done_qty > i.qty then
    raise exception 'Số lượng đã làm phải từ 0 đến % ', i.qty using errcode = 'check_violation';
  end if;
  if p_done_qty < i.qty and coalesce(trim(p_done_note), '') = '' then
    raise exception 'Làm ít hơn số duyệt — ghi lý do' using errcode = 'check_violation';
  end if;
  perform set_config('v75.tms_repair_rpc', '1', true);
  update public.repair_quote_items set done_qty = p_done_qty, done_note = nullif(trim(p_done_note), ''),
         new_part_serial = nullif(trim(p_serial), ''), old_part_disposition = p_disposition where id = p_item;
  perform set_config('v75.tms_repair_rpc', '', true);
end $$;

create or replace function public.tms_repair_finish(p_order uuid, p_invoice_no text, p_seller_tax text, p_invoice_date date,
  p_invoice_amount numeric, p_invoice_file uuid, p_warranty_months smallint, p_warranty_km integer)
returns void language plpgsql security definer set search_path = public as $$
declare o public.repair_orders; v_bad text; v_used text; v_actual numeric;
begin
  if not public.tms_has_role('bdsc') then raise exception 'Không có quyền' using errcode = 'insufficient_privilege'; end if;
  select * into o from public.repair_orders where id = p_order for update;
  if not found or o.status <> 'dang_sua' then raise exception 'Phiếu không ở trạng thái "Đang sửa"'; end if;
  if not exists (select 1 from public.repair_quotes where order_id = o.id and status = 'duyet') then
    raise exception 'Chưa có báo giá được duyệt' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.repair_quotes where order_id = o.id and status = 'trinh') then
    raise exception 'Còn báo giá bổ sung chờ duyệt' using errcode = 'check_violation';
  end if;
  select string_agg(i.description, '; ') into v_bad
    from public.repair_quote_items i join public.repair_quotes q on q.id = i.quote_id
   where q.order_id = o.id and q.status = 'duyet' and i.done_qty is null;
  if v_bad is not null then raise exception 'Chưa ghi kết quả hạng mục: %', v_bad using errcode = 'check_violation'; end if;
  select string_agg(i.description || coalesce(' (' || i.position || ')', ''), '; ') into v_bad
    from public.repair_quote_items i join public.repair_quotes q on q.id = i.quote_id
    join public.parts p on p.id = i.part_id
   where q.order_id = o.id and q.status = 'duyet' and i.done_qty > 0 and p.return_old_required
     and (i.old_part_disposition is null
          or not exists (select 1 from public.repair_files f where f.item_id = i.id and f.kind = 'phu_tung_cu'));
  if v_bad is not null then
    raise exception 'Thiếu ảnh phụ tùng cũ / nơi để phụ tùng cũ: %', v_bad using errcode = 'check_violation';
  end if;
  select coalesce(sum(round(i.done_qty * i.unit_price)), 0) into v_actual
    from public.repair_quote_items i join public.repair_quotes q on q.id = i.quote_id
   where q.order_id = o.id and q.status = 'duyet';

  if o.place = 'gara_ngoai' then
    if coalesce(trim(p_invoice_no), '') = '' or p_seller_tax is null or p_invoice_date is null
       or p_invoice_amount is null or p_invoice_file is null then
      raise exception 'Sửa ở gara ngoài: nhập đủ số hoá đơn, MST người bán, ngày, số tiền và ảnh hoá đơn'
        using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.repair_files where id = p_invoice_file and order_id = o.id and kind = 'hoa_don') then
      raise exception 'File hoá đơn không thuộc phiếu này' using errcode = 'check_violation';
    end if;
    v_used := public.tms__invoice_used(p_seller_tax, p_invoice_no, o.id, null);
    if v_used is not null then
      raise exception 'Hoá đơn % (MST %) đã dùng ở %', p_invoice_no, p_seller_tax, v_used using errcode = 'unique_violation';
    end if;
    if p_invoice_amount > o.approved_total then
      raise exception 'Tiền hoá đơn % đ vượt tổng đã duyệt % đ — lập báo giá bổ sung',
        to_char(p_invoice_amount, 'FM999G999G999G990'), to_char(o.approved_total, 'FM999G999G999G990')
        using errcode = 'check_violation';
    end if;
  end if;

  update public.repair_orders set status = 'cho_nghiem_thu', finished_by = auth.uid(), finished_at = now(),
         invoice_no = nullif(trim(p_invoice_no), ''), invoice_seller_tax = p_seller_tax, invoice_date = p_invoice_date,
         invoice_amount = p_invoice_amount, invoice_file_id = p_invoice_file,
         warranty_months = p_warranty_months, warranty_km = p_warranty_km, actual_total = v_actual
   where id = o.id;
  perform set_config('v75.tms_repair_rpc', '1', true);
  update public.repair_quotes set status = 'khong_chon' where order_id = o.id and status = 'nhap';
  perform set_config('v75.tms_repair_rpc', '', true);
end $$;

create or replace function public.tms_repair_accept(p_order uuid, p_accept boolean, p_odometer_out_km numeric, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.repair_orders; it record; v_vendor text;
begin
  select * into o from public.repair_orders where id = p_order for update;
  if not found or o.status <> 'cho_nghiem_thu' then raise exception 'Phiếu không ở trạng thái "Chờ nghiệm thu"'; end if;
  if not (public.tms_has_role('doi_xe', o.team_department_id) or public.tms_has_role('bgd')) then
    raise exception 'Đội xe quản lý xe (hoặc BGĐ) mới được nghiệm thu nhận xe' using errcode = 'insufficient_privilege';
  end if;
  if auth.uid() = o.finished_by then
    raise exception 'Người báo hoàn thành không được tự nghiệm thu' using errcode = 'insufficient_privilege';
  end if;

  if not coalesce(p_accept, false) then
    if coalesce(trim(p_note), '') = '' then raise exception 'Ghi lý do không nhận xe'; end if;
    update public.repair_orders set status = 'dang_sua', finished_by = null, finished_at = null,
           accept_note = concat_ws(E'\n', accept_note,
             to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'DD/MM HH24:MI') || ' không nhận: ' || trim(p_note))
     where id = o.id;
    return;
  end if;

  if p_odometer_out_km is null then raise exception 'Nhập số km lúc nhận xe'; end if;
  if o.odometer_in_km is not null and p_odometer_out_km < o.odometer_in_km then
    raise exception 'Km ra xưởng nhỏ hơn km vào (% km)', o.odometer_in_km using errcode = 'check_violation';
  end if;
  insert into public.odometer_readings (vehicle_id, reading_km, read_at, source, note)
  values (o.vehicle_id, p_odometer_out_km, now(), 'bao_duong', 'Ra xưởng — phiếu ' || o.code);

  -- Xuất kho phụ tùng Trạm đã dùng
  for it in
    select i.id, i.part_id, i.done_qty from public.repair_quote_items i join public.repair_quotes q on q.id = i.quote_id
     where q.order_id = o.id and q.status = 'duyet' and i.from_stock and i.done_qty > 0 and i.part_id is not null
  loop
    insert into public.part_stock_moves (code, part_id, move_type, qty, repair_order_id, quote_item_id, note)
    values ('-', it.part_id, 'xuat', -it.done_qty, o.id, it.id, 'Xuất cho phiếu ' || o.code);
  end loop;

  -- Phiếu bảo dưỡng ⇒ ghi maintenance_records (kế hoạch BD tự cập nhật — GĐ2A)
  if o.maintenance_level_id is not null then
    select name into v_vendor from public.vendors where id = o.vendor_id;
    insert into public.maintenance_records (code, vehicle_id, level_id, done_date, odometer_km, workshop, cost, work_order_ref, note)
    values (o.code || '-BD', o.vehicle_id, o.maintenance_level_id, public.tms_today(), p_odometer_out_km,
            v_vendor, o.actual_total, o.id, 'Từ phiếu ' || o.code);
  end if;

  update public.repair_orders set status = 'hoan_thanh', accepted_by = auth.uid(), accepted_at = now(), out_at = now(),
         odometer_out_km = p_odometer_out_km, accept_note = concat_ws(E'\n', accept_note, nullif(trim(p_note), ''))
   where id = o.id;
  if o.incident_id is not null then
    update public.trip_incidents set status = 'da_xu_ly', handled_by = auth.uid(), handled_at = now(),
           handled_note = concat_ws(E'\n', handled_note, 'Sửa xong theo phiếu ' || o.code) where id = o.incident_id;
  end if;
  if o.off_road then perform public.tms__repair_release_vehicle(o.vehicle_id, o.id); end if;
end $$;

create or replace function public.tms_repair_cancel(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.repair_orders;
begin
  select * into o from public.repair_orders where id = p_order for update;
  if not found or o.status in ('hoan_thanh','huy','cho_nghiem_thu') then raise exception 'Phiếu không huỷ được ở trạng thái này'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Ghi lý do huỷ'; end if;
  if o.status in ('da_duyet','dang_sua') or o.approved_total > 0 then
    if not (public.tms_is_bdsc_head() or public.tms_has_role('bgd')) then
      raise exception 'Phiếu đã duyệt — chỉ Trưởng trạm / BGĐ huỷ' using errcode = 'insufficient_privilege';
    end if;
  elsif o.status = 'yeu_cau' then
    if not (public.tms_has_role('bdsc') or public.tms_has_role('doi_xe', o.team_department_id)) then
      raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
    end if;
  elsif not public.tms_has_role('bdsc') then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  update public.repair_orders set status = 'huy', cancel_reason = trim(p_reason) where id = o.id;
  perform set_config('v75.tms_repair_rpc', '1', true);
  update public.repair_quotes set status = 'khong_chon' where order_id = o.id and status in ('nhap','trinh');
  perform set_config('v75.tms_repair_rpc', '', true);
  if o.incident_id is not null then
    update public.trip_incidents set status = 'mo', repair_order_id = null,
           handled_note = concat_ws(E'\n', handled_note, 'Huỷ phiếu ' || o.code || ': ' || trim(p_reason))
     where id = o.incident_id;
  end if;
  if o.off_road and o.status <> 'yeu_cau' then perform public.tms__repair_release_vehicle(o.vehicle_id, o.id); end if;
end $$;

-- ---------------------------------------------------------------------
-- 9. TRA CỨU
-- ---------------------------------------------------------------------
create or replace function public.tms_part_stock()
returns table (part_id uuid, on_hand numeric, avg_cost numeric, stock_value numeric)
language sql stable security definer set search_path = public as $$
  select m.part_id, sum(m.qty),
         round(sum(m.qty * m.unit_price) filter (where m.move_type = 'nhap')
               / nullif(sum(m.qty) filter (where m.move_type = 'nhap'), 0)),
         round(sum(m.qty) * coalesce(sum(m.qty * m.unit_price) filter (where m.move_type = 'nhap')
               / nullif(sum(m.qty) filter (where m.move_type = 'nhap'), 0), 0))
    from public.part_stock_moves m
   where public.tms_is_staff()
   group by m.part_id;
$$;

create or replace function public.tms_part_history(p_vehicle uuid)
returns table (part_id uuid, part_name text, part_position text, done_date date, odometer_km numeric, qty numeric,
               unit_price numeric, order_code text, vendor_name text, flags text[])
language sql stable security definer set search_path = public as $$
  select i.part_id, p.name, i.position, (o.out_at at time zone 'Asia/Ho_Chi_Minh')::date,
         coalesce(o.odometer_out_km, o.odometer_in_km), i.done_qty, i.unit_price, o.code, v.name, i.flags
    from public.repair_quote_items i
    join public.repair_quotes q on q.id = i.quote_id and q.status = 'duyet'
    join public.repair_orders o on o.id = q.order_id and o.status = 'hoan_thanh'
    left join public.parts p on p.id = i.part_id
    left join public.vendors v on v.id = q.vendor_id
   where o.vehicle_id = p_vehicle and i.done_qty > 0 and public.tms_is_staff()
   order by o.out_at desc;
$$;

create or replace function public.tms_part_price_history(p_part uuid)
returns table (ts timestamptz, vendor_name text, unit_price numeric, source text, ref_code text)
language sql stable security definer set search_path = public as $$
  select * from (
    select q.decided_at, coalesce(v.name, 'Trạm BDSC'), i.unit_price, 'bao_gia'::text, q.code::text
      from public.repair_quote_items i join public.repair_quotes q on q.id = i.quote_id and q.status = 'duyet'
      left join public.vendors v on v.id = q.vendor_id
     where i.part_id = p_part
    union all
    select m.moved_at, v.name, m.unit_price, 'nhap_kho', m.code::text
      from public.part_stock_moves m left join public.vendors v on v.id = m.vendor_id
     where m.part_id = p_part and m.move_type = 'nhap') x
   where public.tms_is_staff()
   order by 1 desc nulls last;
$$;

create or replace function public.tms_repair_pending_mine()
returns table (order_id uuid, code text, plate_number text, action text, amount numeric, since timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, o.code::text, v.plate_number::text, 'duyet_bao_gia', q.total_amount, q.submitted_at
    from public.repair_quotes q join public.repair_orders o on o.id = q.order_id join public.vehicles v on v.id = o.vehicle_id
   where q.status = 'trinh' and auth.uid() is distinct from q.created_by and auth.uid() is distinct from q.submitted_by
     and (public.tms_has_role('bgd')
          or (public.tms_is_bdsc_head() and q.sole_source_reason is null
              and public.tms_repair_approval_level(o.id, q.total_amount) = 'bdsc_head'))
  union all
  select o.id, o.code::text, v.plate_number::text, 'nghiem_thu', o.actual_total, o.finished_at
    from public.repair_orders o join public.vehicles v on v.id = o.vehicle_id
   where o.status = 'cho_nghiem_thu' and auth.uid() is distinct from o.finished_by
     and public.tms_has_role('doi_xe', o.team_department_id);
$$;

-- ---------------------------------------------------------------------
-- 10. CẢNH BÁO SỬA CHỮA + job hằng ngày
--     tms_generate_alerts() đóng mọi cảnh báo không còn trong tập ứng viên của nó,
--     nên tms_repair_alerts() chạy SAU và mở lại cảnh báo còn hiệu lực (cùng giao dịch).
-- ---------------------------------------------------------------------
create or replace function public.tms_repair_alerts()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_days  int := public.tms_setting_num('repair_overdue_days', 7);
  v_hours int := public.tms_setting_num('repair_urgent_quote_hours', 24);
  v_n int;
begin
  with c as (
    select 'repair:' || o.id || ':nam_xuong' as object_key,
           case when now() - o.in_at > make_interval(days => 2 * v_days) then 'urgent' else 'warn' end::public.tms_alert_level as level,
           o.id as oid, o.vehicle_id, o.team_department_id, (o.in_at at time zone 'Asia/Ho_Chi_Minh')::date + v_days as due,
           v.plate_number || ' nằm xưởng ' || extract(day from now() - o.in_at)::int || ' ngày (' || o.code || ')' as msg
      from public.repair_orders o join public.vehicles v on v.id = o.vehicle_id
     where o.off_road and o.status in ('tiep_nhan','cho_duyet','da_duyet','dang_sua','cho_nghiem_thu')
       and now() - o.in_at > make_interval(days => v_days)
    union all
    select 'repair:' || o.id || ':cho_duyet', 'soon', o.id, o.vehicle_id, o.team_department_id,
           (q.submitted_at at time zone 'Asia/Ho_Chi_Minh')::date + 2,
           v.plate_number || ' — báo giá ' || q.code || ' chờ duyệt quá 2 ngày'
      from public.repair_quotes q join public.repair_orders o on o.id = q.order_id join public.vehicles v on v.id = o.vehicle_id
     where q.status = 'trinh' and now() - q.submitted_at > interval '2 days'
    union all
    select 'repair:' || o.id || ':khan', 'urgent', o.id, o.vehicle_id, o.team_department_id,
           (o.started_at at time zone 'Asia/Ho_Chi_Minh')::date,
           v.plate_number || ' — sửa khẩn ' || o.code || ' chưa trình báo giá sau ' || v_hours || ' giờ'
      from public.repair_orders o join public.vehicles v on v.id = o.vehicle_id
     where o.priority = 'khan' and o.status = 'dang_sua' and now() - o.started_at > make_interval(hours => v_hours)
       and not exists (select 1 from public.repair_quotes q where q.order_id = o.id and q.status in ('trinh','duyet'))
  ), ins as (
    insert into public.tms_alerts (ref_key, object_key, alert_type, level, vehicle_id, department_id, due_date, message, repair_order_id)
    select object_key || ':' || due || ':' || level, object_key, 'repair', level, vehicle_id, team_department_id, due, msg, oid
      from c
    on conflict (ref_key) do update set resolved_at = null, message = excluded.message
    returning (xmax = 0) as is_new
  )
  select count(*) filter (where is_new) into v_n from ins;
  return v_n;
end $$;

create or replace function public.tms_daily_job()
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  update public.service_contracts set status = 'expired'
   where status = 'active' and deleted_at is null and valid_to < public.tms_today();
  perform set_config('v75.tms_trip_rpc', '1', true);
  update public.trip_orders set confirmation_status = 'qua_han'
   where status = 'hoan_thanh' and confirmation_status in ('chua_co','cho_bo_sung') and confirmation_due_at < now();
  perform set_config('v75.tms_trip_rpc', '', true);
  v_n := public.tms_generate_alerts();
  return v_n + public.tms_repair_alerts();
end $$;

-- ---------------------------------------------------------------------
-- 11. TRIGGER touch + audit
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['parts','repair_orders','repair_quotes','repair_quote_items'] loop
    execute format('drop trigger if exists trg_%s_touch on public.%I', t, t);
    execute format('create trigger trg_%s_touch before insert or update on public.%I
                    for each row execute function public.tms_touch()', t, t);
  end loop;
  foreach t in array array['parts','repair_orders','repair_quotes','repair_quote_items','repair_files','part_stock_moves'] loop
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
-- 12. RLS
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['parts','repair_orders','repair_files','repair_quotes','repair_quote_items','part_stock_moves'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('drop policy if exists %s_read on public.%I', t, t);
    execute format('create policy %s_read on public.%I for select to authenticated using (public.tms_is_staff())', t, t);
  end loop;
end $$;
revoke all on sequence public.repair_order_code_seq, public.part_stock_code_seq from anon, authenticated;
grant insert, update on public.parts to authenticated;
grant insert, update, delete on public.repair_quotes, public.repair_quote_items to authenticated;
grant insert on public.repair_files, public.part_stock_moves to authenticated;
-- repair_orders: KHÔNG cấp insert/update — chỉ qua RPC

drop policy if exists parts_ins on public.parts;
create policy parts_ins on public.parts for insert to authenticated with check (public.tms_has_role('bdsc'));
drop policy if exists parts_upd on public.parts;
create policy parts_upd on public.parts for update to authenticated
  using (public.tms_has_role('bdsc')) with check (public.tms_has_role('bdsc'));

drop policy if exists repair_quotes_write on public.repair_quotes;
create policy repair_quotes_write on public.repair_quotes for all to authenticated
  using (public.tms_has_role('bdsc')) with check (public.tms_has_role('bdsc'));
drop policy if exists repair_quote_items_write on public.repair_quote_items;
create policy repair_quote_items_write on public.repair_quote_items for all to authenticated
  using (public.tms_has_role('bdsc')) with check (public.tms_has_role('bdsc'));

drop policy if exists repair_files_ins on public.repair_files;
create policy repair_files_ins on public.repair_files for insert to authenticated
  with check (public.tms_has_role('bdsc') or exists (
    select 1 from public.repair_orders o where o.id = order_id
       and public.tms_has_role('doi_xe', o.team_department_id) and o.status = 'yeu_cau'));

drop policy if exists stock_moves_ins on public.part_stock_moves;
create policy stock_moves_ins on public.part_stock_moves for insert to authenticated
  with check ((move_type in ('nhap','tra_lai') and public.tms_has_role('bdsc'))
           or (move_type = 'dieu_chinh' and public.tms_is_bdsc_head()));

-- Nhà cung cấp gara / phụ tùng: BDSC thêm, sửa
drop policy if exists vendors_ins_bdsc on public.vendors;
create policy vendors_ins_bdsc on public.vendors for insert to authenticated
  with check (public.tms_has_role('bdsc') and kinds <@ array['gara','phu_tung']::public.vendor_kind[] and cardinality(kinds) > 0);
drop policy if exists vendors_upd_bdsc on public.vendors;
create policy vendors_upd_bdsc on public.vendors for update to authenticated
  using (public.tms_has_role('bdsc') and kinds <@ array['gara','phu_tung']::public.vendor_kind[])
  with check (public.tms_has_role('bdsc') and kinds <@ array['gara','phu_tung']::public.vendor_kind[] and cardinality(kinds) > 0);

-- Storage: Đội xe tải ảnh hư hỏng vào <xe đội mình>/sua_chua/… (BDSC đã có quyền toàn bucket từ 044)
drop policy if exists tms_vdocs_storage_insert_repair on storage.objects;
create policy tms_vdocs_storage_insert_repair on storage.objects for insert to authenticated
  with check (bucket_id = 'tms-vehicle-docs' and split_part(name, '/', 2) = 'sua_chua'
              and exists (select 1 from public.vehicles v
                           where v.id::text = split_part(name, '/', 1)
                             and public.tms_has_role('doi_xe', v.team_department_id)));

-- ---------------------------------------------------------------------
-- 13. Quyền gọi hàm
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.tms_is_bdsc_head()',
    'public.tms_repair_approval_level(uuid, numeric)',
    'public.tms_repair_create(uuid, public.repair_kind, public.repair_source, uuid, uuid, public.repair_priority, text, boolean)',
    'public.tms_repair_receive(uuid, numeric, text, boolean)',
    'public.tms_repair_set_diagnosis(uuid, text)',
    'public.tms_repair_submit(uuid, text)',
    'public.tms_repair_decide(uuid, boolean, text)',
    'public.tms_repair_start(uuid)',
    'public.tms_repair_item_done(uuid, numeric, text, text, public.old_part_disposition)',
    'public.tms_repair_finish(uuid, text, text, date, numeric, uuid, smallint, integer)',
    'public.tms_repair_accept(uuid, boolean, numeric, text)',
    'public.tms_repair_cancel(uuid, text)',
    'public.tms_part_stock()', 'public.tms_part_history(uuid)', 'public.tms_part_price_history(uuid)',
    'public.tms_repair_pending_mine()']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.tms__invoice_used(text, text, uuid, uuid)',
    'public.tms__repair_set_tech(uuid, public.vehicle_tech_status, text)',
    'public.tms__repair_release_vehicle(uuid, uuid)',
    'public.tms_repair_quotes_guard()', 'public.tms_repair_items_guard()', 'public.tms_repair_items_total()',
    'public.tms_repair_files_guard()', 'public.tms_stock_moves_guard()',
    'public.tms_repair_alerts()', 'public.tms_daily_job()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
