-- =====================================================================
-- 030 — Chấm công theo ngày + điểm danh GPS (v0.35)
-- =====================================================================
-- Trước đây bảng công chỉ là SỐ CÔNG TỔNG HỢP/tháng (attendance_office/
-- security/technician/driver). Bản này thêm:
--   - attendance_sites      : các địa điểm điểm danh hợp lệ (2 trụ sở) + bán kính
--   - attendance_holidays   : lịch ngày lễ Tết (admin khai báo)
--   - attendance_checkins   : nhật ký điểm danh VÀO/RA — từ app V75 (GPS, máy
--                             chủ tự tính khoảng cách) hoặc đồng bộ từ Google
--                             Form/Sheets đang dùng song song
--   - checkin_identity_map  : email Google Form → NV (admin gán 1 lần cho ca
--                             khớp tên không chắc chắn, VD 2 người "Hoàng Anh")
--   - attendance_daily      : LƯỚI CÔNG THEO NGÀY (ký hiệu từng ngày + giờ ngoài
--                             giờ + km). Client tổng hợp lưới → ghi vào bảng
--                             công tháng sẵn có ⇒ lõi tính lương KHÔNG đổi.
--   - attendance_sync_config: cấu hình đồng bộ Google Sheets (1 dòng)
--   - RPC attendance_check_in : NV điểm danh (không điểm danh hộ được)
--   - RPC checkin_import_rows : nhập lượt điểm danh (Edge Function đồng bộ /
--                               admin nhập file) — khớp NV theo email → tên
--   - Cron 30 phút gọi Edge Function `checkin-sync-gsheet` (pg_net + vault)
-- =====================================================================

create extension if not exists pg_net with schema extensions;

-- Bỏ dấu tiếng Việt + chữ thường + gộp khoảng trắng (khớp họ tên Google Form)
create or replace function public.vn_norm(p text)
returns text language sql immutable as $$
  select btrim(regexp_replace(translate(lower(normalize(coalesce(p, ''), NFC)),
    'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ',
    'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd'), '\s+', ' ', 'g'))
$$;

-- ---------------------------------------------------------------------
-- 1. Địa điểm điểm danh
-- ---------------------------------------------------------------------
create table if not exists public.attendance_sites (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  radius_m    integer not null default 100 check (radius_m between 10 and 5000),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
-- Trụ sở 1: lấy theo toạ độ các lượt điểm danh Google Form hiện có (10–11/10/2026).
-- Trụ sở 2: admin thêm trong Cài đặt → Điểm danh & ngày lễ.
insert into public.attendance_sites (name, lat, lng, radius_m)
select 'Trụ sở 1', 21.04245, 105.78400, 100
where not exists (select 1 from public.attendance_sites);

-- ---------------------------------------------------------------------
-- 2. Ngày lễ Tết
-- ---------------------------------------------------------------------
create table if not exists public.attendance_holidays (
  ngay  date primary key,
  ten   text not null
);
-- Chỉ seed các ngày lễ dương lịch cố định; Tết Nguyên đán, Giỗ Tổ, ngày nghỉ
-- bù... thay đổi theo năm → admin khai báo theo thông báo hằng năm.
insert into public.attendance_holidays (ngay, ten) values
  ('2026-01-01', 'Tết Dương lịch'),
  ('2026-04-30', 'Ngày Giải phóng miền Nam'),
  ('2026-05-01', 'Quốc tế Lao động'),
  ('2026-09-02', 'Quốc khánh')
on conflict (ngay) do nothing;

-- ---------------------------------------------------------------------
-- 3. Nhật ký điểm danh
-- ---------------------------------------------------------------------
create table if not exists public.attendance_checkins (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid references public.employees(id) on delete cascade,
  ngay          date not null,
  checked_at    timestamptz not null,
  kind          text not null default 'in' check (kind in ('in','out','form')),
  lat           double precision,
  lng           double precision,
  accuracy_m    double precision,
  site_id       uuid references public.attendance_sites(id) on delete set null,
  distance_m    double precision,
  is_valid      boolean not null default false,
  source        text not null default 'app' check (source in ('app','google_form','import')),
  external_key  text unique,
  raw_name      text,
  raw_email     text,
  raw_unit      text,
  created_at    timestamptz not null default now()
);
create index if not exists att_checkins_emp_day on public.attendance_checkins(employee_id, ngay);
create index if not exists att_checkins_day on public.attendance_checkins(ngay);
create index if not exists att_checkins_unmatched on public.attendance_checkins(raw_email) where employee_id is null;

create table if not exists public.checkin_identity_map (
  email        text primary key,
  employee_id  uuid not null references public.employees(id) on delete cascade,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 4. Lưới công theo ngày
-- ---------------------------------------------------------------------
create table if not exists public.attendance_daily (
  id             uuid primary key default gen_random_uuid(),
  employee_id    uuid not null references public.employees(id) on delete cascade,
  department_id  uuid references public.departments(id) on delete set null,
  ngay           date not null,
  ky_hieu        text check (ky_hieu is null or length(ky_hieu) <= 8),
  ngoai_gio      numeric(5,2) not null default 0 check (ngoai_gio >= 0 and ngoai_gio <= 24),
  so_km          numeric(8,1) not null default 0 check (so_km >= 0),
  ghi_chu        text,
  updated_by     uuid default auth.uid(),
  updated_at     timestamptz not null default now(),
  unique (employee_id, ngay)
);
create index if not exists att_daily_dept_day on public.attendance_daily(department_id, ngay);

create or replace function public.attendance_daily_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists trg_attendance_daily_touch on public.attendance_daily;
create trigger trg_attendance_daily_touch before insert or update on public.attendance_daily
  for each row execute function public.attendance_daily_touch();

-- ---------------------------------------------------------------------
-- 5. Cấu hình đồng bộ Google Sheets (1 dòng)
-- ---------------------------------------------------------------------
create table if not exists public.attendance_sync_config (
  id              int primary key default 1 check (id = 1),
  spreadsheet_id  text,
  sheet_name      text not null default 'DiemDanh',
  enabled         boolean not null default false,
  last_synced_at  timestamptz,
  last_result     jsonb
);
insert into public.attendance_sync_config (id, spreadsheet_id, sheet_name, enabled)
values (1, '1dio4lALxKiW4-BvWEZpIWRY78c3dd1pxqc8UbqosXDY', 'DiemDanh', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------
alter table public.attendance_sites       enable row level security;
alter table public.attendance_holidays    enable row level security;
alter table public.attendance_checkins    enable row level security;
alter table public.checkin_identity_map   enable row level security;
alter table public.attendance_daily       enable row level security;
alter table public.attendance_sync_config enable row level security;

revoke all on table public.attendance_sites, public.attendance_holidays, public.attendance_checkins,
  public.checkin_identity_map, public.attendance_daily, public.attendance_sync_config from anon;
grant select, insert, update, delete on table public.attendance_sites, public.attendance_holidays,
  public.attendance_daily, public.attendance_sync_config, public.checkin_identity_map to authenticated;
grant select on table public.attendance_checkins to authenticated;

-- Địa điểm + ngày lễ: mọi người đăng nhập xem; admin ghi
drop policy if exists att_sites_read on public.attendance_sites;
create policy att_sites_read on public.attendance_sites for select to authenticated using (true);
drop policy if exists att_sites_write on public.attendance_sites;
create policy att_sites_write on public.attendance_sites for all to authenticated
  using (public.is_admin_luong()) with check (public.is_admin_luong());

drop policy if exists att_holidays_read on public.attendance_holidays;
create policy att_holidays_read on public.attendance_holidays for select to authenticated using (true);
drop policy if exists att_holidays_write on public.attendance_holidays;
create policy att_holidays_write on public.attendance_holidays for all to authenticated
  using (public.is_admin_luong()) with check (public.is_admin_luong());

-- Điểm danh: NV xem của mình, TP xem phòng mình, admin xem hết (kể cả lượt chưa khớp NV).
-- Không có policy ghi: chỉ ghi qua RPC security definer.
drop policy if exists att_checkins_read on public.attendance_checkins;
create policy att_checkins_read on public.attendance_checkins for select to authenticated using (
  public.is_admin_luong()
  or (employee_id is not null and employee_id = public.current_employee_id())
  or (employee_id is not null and exists (
        select 1 from public.employees e where e.id = employee_id and public.is_truong_phong_of(e.department_id)))
);

drop policy if exists att_identity_admin on public.checkin_identity_map;
create policy att_identity_admin on public.checkin_identity_map for all to authenticated
  using (public.is_admin_luong()) with check (public.is_admin_luong());

-- Lưới công ngày: NV xem của mình; TP xem/sửa phòng mình; admin lương xem/sửa hết
drop policy if exists att_daily_read on public.attendance_daily;
create policy att_daily_read on public.attendance_daily for select to authenticated using (
  public.is_admin_luong()
  or employee_id = public.current_employee_id()
  or public.is_truong_phong_of(department_id)
);
drop policy if exists att_daily_write on public.attendance_daily;
create policy att_daily_write on public.attendance_daily for all to authenticated
  using (public.is_admin_luong() or public.is_truong_phong_of(department_id))
  with check (public.is_admin_luong() or public.is_truong_phong_of(department_id));

drop policy if exists att_sync_admin on public.attendance_sync_config;
create policy att_sync_admin on public.attendance_sync_config for all to authenticated
  using (public.is_admin_luong()) with check (public.is_admin_luong());

-- ---------------------------------------------------------------------
-- 7. RPC: NV điểm danh bằng GPS của thiết bị
-- ---------------------------------------------------------------------
create or replace function public.attendance_check_in(
  p_kind text, p_lat double precision, p_lng double precision, p_accuracy double precision
) returns public.attendance_checkins
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid := public.current_employee_id();
  v_site record;
  v_row public.attendance_checkins;
  v_now timestamptz := now();
begin
  if v_emp is null then
    raise exception 'Tài khoản chưa liên kết hồ sơ nhân viên — không điểm danh được.';
  end if;
  if p_kind not in ('in','out') then raise exception 'Loại điểm danh không hợp lệ.'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Không có toạ độ GPS hợp lệ.';
  end if;
  -- Chống bấm liên tục: cùng loại trong vòng 1 phút
  if exists (select 1 from public.attendance_checkins
             where employee_id = v_emp and kind = p_kind and checked_at > v_now - interval '1 minute') then
    raise exception 'Bạn vừa điểm danh — vui lòng chờ 1 phút.';
  end if;

  -- Địa điểm gần nhất (haversine, mét)
  select s.id, s.radius_m,
         2 * 6371000 * asin(sqrt(
           power(sin(radians(p_lat - s.lat) / 2), 2) +
           cos(radians(s.lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - s.lng) / 2), 2)
         )) as dist
    into v_site
    from public.attendance_sites s
   where s.is_active
   order by dist asc
   limit 1;

  insert into public.attendance_checkins (
    employee_id, ngay, checked_at, kind, lat, lng, accuracy_m, site_id, distance_m, is_valid, source
  ) values (
    v_emp, (v_now at time zone 'Asia/Ho_Chi_Minh')::date, v_now, p_kind, p_lat, p_lng, p_accuracy,
    v_site.id, round(v_site.dist::numeric, 1),
    coalesce(v_site.dist <= v_site.radius_m, false), 'app'
  ) returning * into v_row;
  return v_row;
end $$;

-- ---------------------------------------------------------------------
-- 8. RPC: nhập lượt điểm danh từ Google Sheets / file (admin hoặc service_role)
-- ---------------------------------------------------------------------
-- p_rows: [{checked_at, ngay, name, email, unit, lat, lng, accuracy, distance, status}]
create or replace function public.checkin_import_rows(p_rows jsonb, p_source text default 'google_form')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_emp uuid;
  v_email text;
  v_name text;
  v_unit text;
  v_key text;
  v_ins int := 0; v_dup int := 0; v_unmatched int := 0; v_bad int := 0;
  v_cnt int;
begin
  if not (coalesce(auth.role(), '') = 'service_role' or public.is_admin_luong()) then
    raise exception 'Chỉ quản trị lương/hệ thống được nhập dữ liệu điểm danh.';
  end if;
  if p_source not in ('google_form','import') then raise exception 'Nguồn không hợp lệ.'; end if;

  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    begin
      v_email := nullif(lower(btrim(r->>'email')), '');
      v_name  := nullif(btrim(r->>'name'), '');
      v_unit  := nullif(btrim(r->>'unit'), '');
      v_key   := p_source || ':' || (r->>'checked_at') || '|' || coalesce(v_email, public.vn_norm(v_name));

      -- Khớp NV: bảng gán email → email hồ sơ → họ tên (duy nhất) → họ tên + đơn vị
      v_emp := null;
      if v_email is not null then
        select employee_id into v_emp from public.checkin_identity_map where email = v_email;
        if v_emp is null then
          select id into v_emp from public.employees where lower(email) = v_email limit 1;
        end if;
      end if;
      if v_emp is null and v_name is not null then
        select count(*) into v_cnt from public.employees
         where public.vn_norm(ho_ten) = public.vn_norm(v_name) and status <> 'da_nghi_viec';
        if v_cnt = 1 then
          select id into v_emp from public.employees
           where public.vn_norm(ho_ten) = public.vn_norm(v_name) and status <> 'da_nghi_viec';
        elsif v_cnt > 1 and v_unit is not null then
          -- Trùng tên → thử phân biệt bằng đơn vị; vẫn ≠ 1 người thì để admin gán
          select count(*), min(e.id::text)::uuid into v_cnt, v_emp
            from public.employees e join public.departments d on d.id = e.department_id
           where public.vn_norm(e.ho_ten) = public.vn_norm(v_name) and e.status <> 'da_nghi_viec'
             and (public.vn_norm(d.name) like '%' || public.vn_norm(v_unit) || '%'
                  or public.vn_norm(v_unit) like '%' || public.vn_norm(split_part(d.code, '_', 1)) || '%');
          if v_cnt <> 1 then v_emp := null; end if;
        end if;
      end if;

      insert into public.attendance_checkins (
        employee_id, ngay, checked_at, kind, lat, lng, accuracy_m, distance_m, is_valid, source,
        external_key, raw_name, raw_email, raw_unit
      ) values (
        -- Ngày công = ngày theo giờ VN của thời điểm ghi nhận (không parse chuỗi
        -- "11/10/2026" — DateStyle MDY sẽ hiểu nhầm thành 10/11)
        v_emp, ((r->>'checked_at')::timestamptz at time zone 'Asia/Ho_Chi_Minh')::date,
        (r->>'checked_at')::timestamptz, 'form',
        nullif(r->>'lat', '')::double precision, nullif(r->>'lng', '')::double precision,
        nullif(r->>'accuracy', '')::double precision, nullif(r->>'distance', '')::double precision,
        public.vn_norm(r->>'status') like 'hop le%', p_source, v_key, v_name, v_email, v_unit
      ) on conflict (external_key) do nothing;
      get diagnostics v_cnt = row_count;
      if v_cnt = 1 then
        v_ins := v_ins + 1;
        if v_emp is null then v_unmatched := v_unmatched + 1; end if;
      else
        v_dup := v_dup + 1;
      end if;
    exception when others then
      v_bad := v_bad + 1;
    end;
  end loop;
  return jsonb_build_object('inserted', v_ins, 'duplicate', v_dup, 'unmatched', v_unmatched, 'invalid', v_bad);
end $$;

-- Admin gán email/họ tên chưa khớp → NV; cập nhật luôn các lượt cũ
create or replace function public.checkin_map_identity(p_email text, p_raw_name text, p_employee_id uuid)
returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.is_admin_luong() then raise exception 'Không có quyền.'; end if;
  if p_email is not null and btrim(p_email) <> '' then
    insert into public.checkin_identity_map (email, employee_id) values (lower(btrim(p_email)), p_employee_id)
    on conflict (email) do update set employee_id = excluded.employee_id;
    update public.attendance_checkins set employee_id = p_employee_id
     where employee_id is null and raw_email = lower(btrim(p_email));
  else
    update public.attendance_checkins set employee_id = p_employee_id
     where employee_id is null and raw_email is null and public.vn_norm(raw_name) = public.vn_norm(p_raw_name);
  end if;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Edge Function (service_role) kiểm tra header cron với secret lưu trong Vault
create or replace function public.checkin_sync_secret_ok(p text)
returns boolean
language sql security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'checkin_sync_secret' and decrypted_secret = p)
$$;

-- Phân quyền RPC: Supabase cấp EXECUTE thẳng cho anon/authenticated → thu hồi tường minh
revoke all on function public.attendance_check_in(text, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.attendance_check_in(text, double precision, double precision, double precision) to authenticated;
revoke all on function public.checkin_import_rows(jsonb, text) from public, anon, authenticated;
grant execute on function public.checkin_import_rows(jsonb, text) to authenticated, service_role;
revoke all on function public.checkin_map_identity(text, text, uuid) from public, anon, authenticated;
grant execute on function public.checkin_map_identity(text, text, uuid) to authenticated;
revoke all on function public.checkin_sync_secret_ok(text) from public, anon, authenticated;
grant execute on function public.checkin_sync_secret_ok(text) to service_role;

-- ---------------------------------------------------------------------
-- 9. Secret cho cron + lịch đồng bộ 30 phút/lần
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'checkin_sync_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'checkin_sync_secret',
      'Header x-cron-secret cho Edge Function checkin-sync-gsheet');
  end if;
end $$;

select cron.unschedule('v75_checkin_gsheet_sync')
where exists (select 1 from cron.job where jobname = 'v75_checkin_gsheet_sync');

select cron.schedule('v75_checkin_gsheet_sync', '*/30 * * * *', $cron$
  select net.http_post(
    url := 'https://qvcqkciobetttltlqqjq.supabase.co/functions/v1/checkin-sync-gsheet',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'checkin_sync_secret')
    ),
    body := '{}'::jsonb
  )
  where exists (select 1 from public.attendance_sync_config where id = 1 and enabled)
$cron$);
