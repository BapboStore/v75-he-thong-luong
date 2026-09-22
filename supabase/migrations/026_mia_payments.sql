-- =====================================================================
-- 026 — Module Thanh toán Mia (v0.29)
-- =====================================================================
-- Thiết kế chốt 2026-09-22, dựa theo bộ hồ sơ giấy hiện dùng của Đội xe Mia
-- (Giấy đề nghị thanh toán C37-HD + Bảng kê xăng dầu C24-HD +
--  Bảng kê phí cầu đường + Bảng kê thanh toán lưu đêm C17-HD):
--   - 1 "đợt thanh toán" (mia_payment_batches) = 1 lái xe / 1 đợt Mia,
--     chứa 3 bảng kê con (xăng dầu / phí cầu đường / lưu đêm) + hoá đơn
--     đính kèm (PDF/XML). Giấy đề nghị thanh toán là TỔNG HỢP tính tự
--     động từ 3 bảng kê — không có bảng riêng, không cho gõ tay số tiền
--     được lĩnh (tránh lệch số).
--   - Người đề nghị = NV đang đăng nhập (trigger tự gán, không cho chọn).
--   - Luồng trạng thái: draft → pending → approved/rejected → paid.
--     NV tự sửa khi draft/rejected + tự nộp (update trực tiếp, RLS canh
--     trạng thái). Duyệt/từ chối/đánh dấu đã trả qua RPC (kiểm quyền
--     server-side), theo đúng khuôn mẫu leave_requests (023).
--   - Công thức "Số tiền được lĩnh" khớp file gốc:
--       = tiền nhiên liệu + tiền lưu đêm − tạm ứng đã nhận − tiền vé cầu
--     (vé cầu ETC bị trừ lại vì tiền đã tự động trừ qua tài khoản trả
--      trước, không phải NV bỏ tiền túi ra mua).
--   - Hoá đơn đính kèm (PDF/XML) lưu ở bucket riêng tư 'mia-invoices',
--     có thể gắn vào 1 dòng kê cụ thể hoặc vào cả đợt. Cột `extracted`
--     lưu JSON dữ liệu bóc tách được từ file (client parse) để đối
--     chiếu — KHÔNG dùng để tự ghi đè số liệu, NV luôn xác nhận trước
--     khi lưu vào dòng bảng kê.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Đợt thanh toán Mia
-- ---------------------------------------------------------------------

create table if not exists public.mia_payment_batches (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references public.employees(id) on delete cascade,
  department_id     uuid references public.departments(id) on delete set null,
  -- Snapshot tại thời điểm tạo — NV có thể sửa tay (xe/đội có thể đổi giữa các đợt)
  employee_name     text,
  doi               text,
  mac_xe            text,
  bien_so           text,
  gddd_so           text,
  mia_dot           text not null,
  tu_ngay           date not null,
  den_ngay          date not null,
  ly_do             text,
  tam_ung_da_nhan   numeric(15,2) not null default 0 check (tam_ung_da_nhan >= 0),
  hinh_thuc_tt      text not null default 'ngan_hang'
                    check (hinh_thuc_tt in ('tien_mat','ngan_hang','khac')),
  so_tai_khoan      text,
  ten_ngan_hang     text,
  status            text not null default 'draft'
                    check (status in ('draft','pending','approved','rejected','paid')),
  submitted_at      timestamptz,
  decided_by        uuid references public.users(id),
  decided_by_name   text,
  decided_at        timestamptz,
  decide_note       text,
  paid_at           timestamptz,
  paid_note         text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (den_ngay >= tu_ngay)
);
create index if not exists mia_batches_emp on public.mia_payment_batches(employee_id, tu_ngay desc);
create index if not exists mia_batches_status on public.mia_payment_batches(status, department_id);

revoke all on table public.mia_payment_batches from anon;

-- ---------------------------------------------------------------------
-- 2. Bảng kê xăng dầu (mẫu C24-HD)
-- ---------------------------------------------------------------------

create table if not exists public.mia_fuel_items (
  id           uuid primary key default gen_random_uuid(),
  batch_id     uuid not null references public.mia_payment_batches(id) on delete cascade,
  so_hoa_don   text,
  ngay         date,
  don_vi_ban   text,
  so_luong_lit numeric(10,2),
  thue_gtgt    numeric(15,2) default 0,
  tong_cong    numeric(15,2) not null default 0 check (tong_cong >= 0),
  ghi_chu      text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists mia_fuel_batch on public.mia_fuel_items(batch_id);
revoke all on table public.mia_fuel_items from anon;

-- ---------------------------------------------------------------------
-- 3. Bảng kê phí cầu đường
-- ---------------------------------------------------------------------

create table if not exists public.mia_toll_items (
  id             uuid primary key default gen_random_uuid(),
  batch_id       uuid not null references public.mia_payment_batches(id) on delete cascade,
  so_lenh        text,
  thang_thuc_hien text,
  tuyen_duong    text,
  ve_etc_sl      numeric(10,2) default 0,
  ve_etc_tien    numeric(15,2) default 0,
  ve_giay_sl     numeric(10,2) default 0,
  ve_giay_tien   numeric(15,2) default 0,
  tong_tien      numeric(15,2) generated always as (coalesce(ve_etc_tien,0) + coalesce(ve_giay_tien,0)) stored,
  ghi_chu        text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists mia_toll_batch on public.mia_toll_items(batch_id);
revoke all on table public.mia_toll_items from anon;

-- ---------------------------------------------------------------------
-- 4. Bảng kê thanh toán lưu đêm (mẫu C17-HD)
-- ---------------------------------------------------------------------

create table if not exists public.mia_overnight_items (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.mia_payment_batches(id) on delete cascade,
  noi_cong_tac  text,
  tu_ngay       date,
  den_ngay      date,
  so_dem        numeric(5,2) not null default 0 check (so_dem >= 0),
  phu_cap_dem   numeric(15,2) not null default 150000 check (phu_cap_dem >= 0),
  tong_tien     numeric(15,2) generated always as (so_dem * phu_cap_dem) stored,
  ghi_chu       text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists mia_overnight_batch on public.mia_overnight_items(batch_id);
revoke all on table public.mia_overnight_items from anon;

-- ---------------------------------------------------------------------
-- 5. Hoá đơn / chứng từ đính kèm (PDF hoặc XML, gắn vào 1 dòng hoặc cả đợt)
-- ---------------------------------------------------------------------

create table if not exists public.mia_invoice_files (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.mia_payment_batches(id) on delete cascade,
  item_table    text not null check (item_table in ('batch','fuel','toll','overnight')),
  item_id       uuid,
  storage_path  text not null,
  file_name     text not null,
  file_type     text,
  file_size     bigint,
  extracted     jsonb,
  uploaded_by   uuid references public.users(id),
  created_at    timestamptz not null default now()
);
create index if not exists mia_invoice_batch on public.mia_invoice_files(batch_id);
create index if not exists mia_invoice_item on public.mia_invoice_files(item_table, item_id);
revoke all on table public.mia_invoice_files from anon;

-- ---------------------------------------------------------------------
-- 6. Helper quyền
-- ---------------------------------------------------------------------

create or replace function public.mia_batch_can_access(p_batch uuid)
returns boolean
language sql security definer stable set search_path = public
as $$
  select exists (
    select 1 from public.mia_payment_batches b
    where b.id = p_batch
      and (
        b.employee_id = public.current_employee_id()
        or public.is_truong_phong_of(b.department_id)
        or public.is_admin_luong()
      )
  );
$$;
revoke all on function public.mia_batch_can_access(uuid) from public, anon, authenticated;
grant execute on function public.mia_batch_can_access(uuid) to authenticated;

-- Chủ đợt còn được sửa (draft/rejected) — dùng cho RLS các bảng kê con + đính kèm
create or replace function public.mia_batch_editable(p_batch uuid)
returns boolean
language sql security definer stable set search_path = public
as $$
  select exists (
    select 1 from public.mia_payment_batches b
    where b.id = p_batch
      and b.employee_id = public.current_employee_id()
      and b.status in ('draft','rejected')
  );
$$;
revoke all on function public.mia_batch_editable(uuid) from public, anon, authenticated;
grant execute on function public.mia_batch_editable(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Trigger: snapshot + khoá trường hệ thống + validate nộp đợt
-- ---------------------------------------------------------------------

create or replace function public.mia_batch_fill()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_count int;
begin
  if tg_op = 'INSERT' then
    new.employee_id := public.current_employee_id();
    if new.employee_id is null then
      raise exception 'Tài khoản chưa liên kết hồ sơ nhân viên.';
    end if;
    select e.ho_ten, e.department_id, e.so_tai_khoan, e.ten_ngan_hang
      into new.employee_name, new.department_id, new.so_tai_khoan, new.ten_ngan_hang
    from public.employees e where e.id = new.employee_id;
    new.status := 'draft';
    new.submitted_at := null;
    new.decided_by := null; new.decided_by_name := null; new.decided_at := null; new.decide_note := null;
    new.paid_at := null; new.paid_note := null;
    new.created_at := now();
  end if;

  -- NV nộp đợt (draft/rejected -> pending): phải có ít nhất 1 dòng kê
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status is distinct from 'pending') then
    select count(*) into v_count from (
      select id from public.mia_fuel_items where batch_id = new.id
      union all select id from public.mia_toll_items where batch_id = new.id
      union all select id from public.mia_overnight_items where batch_id = new.id
    ) x;
    if v_count = 0 then
      raise exception 'Đợt chưa có dòng kê nào (xăng dầu / cầu đường / lưu đêm) — không thể nộp.';
    end if;
    new.submitted_at := now();
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_mia_batch_fill on public.mia_payment_batches;
create trigger trg_mia_batch_fill
  before insert or update on public.mia_payment_batches
  for each row execute function public.mia_batch_fill();

revoke all on function public.mia_batch_fill() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 8. RLS
-- ---------------------------------------------------------------------

alter table public.mia_payment_batches enable row level security;

drop policy if exists mia_batch_select on public.mia_payment_batches;
create policy mia_batch_select on public.mia_payment_batches
  for select using (
    employee_id = public.current_employee_id()
    or public.is_truong_phong_of(department_id)
    or public.is_admin_luong()
  );

drop policy if exists mia_batch_insert on public.mia_payment_batches;
create policy mia_batch_insert on public.mia_payment_batches
  for insert with check (employee_id = public.current_employee_id());

-- Chủ đợt sửa/nộp khi còn draft hoặc rejected; không tự chuyển sang approved/rejected/paid
drop policy if exists mia_batch_owner_update on public.mia_payment_batches;
create policy mia_batch_owner_update on public.mia_payment_batches
  for update using (
    employee_id = public.current_employee_id() and status in ('draft','rejected')
  ) with check (
    employee_id = public.current_employee_id() and status in ('draft','pending')
  );

drop policy if exists mia_batch_owner_delete on public.mia_payment_batches;
create policy mia_batch_owner_delete on public.mia_payment_batches
  for delete using (
    employee_id = public.current_employee_id() and status in ('draft','rejected')
  );

-- Các bảng kê con: xem theo quyền đợt, sửa khi đợt còn editable (chủ đợt)
do $$
declare t text;
begin
  foreach t in array array['mia_fuel_items','mia_toll_items','mia_overnight_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format($p$create policy %I_select on public.%I
      for select using (public.mia_batch_can_access(batch_id))$p$, t, t);
    execute format('drop policy if exists %I_write on public.%I', t, t);
    execute format($p$create policy %I_write on public.%I
      for all using (public.mia_batch_editable(batch_id))
      with check (public.mia_batch_editable(batch_id))$p$, t, t);
  end loop;
end $$;

alter table public.mia_invoice_files enable row level security;

drop policy if exists mia_invoice_select on public.mia_invoice_files;
create policy mia_invoice_select on public.mia_invoice_files
  for select using (public.mia_batch_can_access(batch_id));

drop policy if exists mia_invoice_insert on public.mia_invoice_files;
create policy mia_invoice_insert on public.mia_invoice_files
  for insert with check (public.mia_batch_editable(batch_id));

drop policy if exists mia_invoice_delete on public.mia_invoice_files;
create policy mia_invoice_delete on public.mia_invoice_files
  for delete using (public.mia_batch_editable(batch_id));

-- ---------------------------------------------------------------------
-- 9. Storage bucket riêng tư (PDF/XML hoá đơn, 15MB/file)
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('mia-invoices', 'mia-invoices', false, 15728640)
on conflict (id) do update set file_size_limit = 15728640, public = false;

drop policy if exists mia_invoice_storage_insert on storage.objects;
create policy mia_invoice_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'mia-invoices'
    and public.mia_batch_editable((split_part(name, '/', 1))::uuid)
  );

drop policy if exists mia_invoice_storage_select on storage.objects;
create policy mia_invoice_storage_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'mia-invoices'
    and public.mia_batch_can_access((split_part(name, '/', 1))::uuid)
  );

drop policy if exists mia_invoice_storage_delete on storage.objects;
create policy mia_invoice_storage_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'mia-invoices'
    and public.mia_batch_editable((split_part(name, '/', 1))::uuid)
  );

-- ---------------------------------------------------------------------
-- 10. RPC: tổng hợp số tiền (dùng cho tab "Giấy đề nghị thanh toán")
-- ---------------------------------------------------------------------

create or replace function public.mia_batch_totals(p_id uuid)
returns table (
  tien_nhien_lieu numeric, tien_ve_cau numeric, tien_luu_dem numeric,
  tam_ung_da_nhan numeric, so_tien_duoc_linh numeric, so_hoa_don_kem int
)
language plpgsql security definer stable set search_path = public
as $$
declare
  v_tam_ung numeric;
begin
  if not public.mia_batch_can_access(p_id) then
    raise exception 'Không có quyền xem đợt thanh toán này.';
  end if;
  select b.tam_ung_da_nhan into v_tam_ung from public.mia_payment_batches b where b.id = p_id;

  return query
  select
    coalesce((select sum(f.tong_cong) from public.mia_fuel_items f where f.batch_id = p_id), 0),
    coalesce((select sum(t.tong_tien) from public.mia_toll_items t where t.batch_id = p_id), 0),
    coalesce((select sum(o.tong_tien) from public.mia_overnight_items o where o.batch_id = p_id), 0),
    coalesce(v_tam_ung, 0),
    coalesce((select sum(f.tong_cong) from public.mia_fuel_items f where f.batch_id = p_id), 0)
      + coalesce((select sum(o.tong_tien) from public.mia_overnight_items o where o.batch_id = p_id), 0)
      - coalesce(v_tam_ung, 0)
      - coalesce((select sum(t.tong_tien) from public.mia_toll_items t where t.batch_id = p_id), 0),
    coalesce((select count(*)::int from public.mia_invoice_files i where i.batch_id = p_id), 0);
end;
$$;
revoke all on function public.mia_batch_totals(uuid) from public, anon, authenticated;
grant execute on function public.mia_batch_totals(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 11. RPC: duyệt / từ chối / đánh dấu đã thanh toán
-- ---------------------------------------------------------------------

create or replace function public.mia_batch_decide(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  b public.mia_payment_batches%rowtype;
  v_decider_name text;
begin
  select * into b from public.mia_payment_batches where id = p_id;
  if not found then raise exception 'Đợt thanh toán không tồn tại.'; end if;
  if b.status <> 'pending' then
    raise exception 'Đợt đã được xử lý (trạng thái: %).', b.status;
  end if;
  if not (public.is_admin_luong() or public.is_truong_phong_of(b.department_id)) then
    raise exception 'Chỉ trưởng phòng của đợt này hoặc quản trị mới được duyệt.';
  end if;

  select coalesce(e.ho_ten, u.cccd) into v_decider_name
  from public.users u left join public.employees e on e.id = u.employee_id
  where u.id = auth.uid();

  update public.mia_payment_batches
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_by_name = v_decider_name,
         decided_at = now(), decide_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_id;
end;
$$;
revoke all on function public.mia_batch_decide(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.mia_batch_decide(uuid, boolean, text) to authenticated;

create or replace function public.mia_batch_mark_paid(p_id uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare b public.mia_payment_batches%rowtype;
begin
  select * into b from public.mia_payment_batches where id = p_id;
  if not found then raise exception 'Đợt thanh toán không tồn tại.'; end if;
  if b.status <> 'approved' then
    raise exception 'Chỉ đánh dấu đã trả cho đợt đã duyệt (trạng thái hiện tại: %).', b.status;
  end if;
  if not public.is_admin_luong() then
    raise exception 'Chỉ Kế toán / quản trị lương mới được đánh dấu đã thanh toán.';
  end if;
  update public.mia_payment_batches
     set status = 'paid', paid_at = now(), paid_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_id;
end;
$$;
revoke all on function public.mia_batch_mark_paid(uuid, text) from public, anon, authenticated;
grant execute on function public.mia_batch_mark_paid(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 12. Audit
-- ---------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['mia_payment_batches','mia_fuel_items','mia_toll_items','mia_overnight_items'] loop
    execute format('drop trigger if exists trg_audit_%I on public.%I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on public.%I
      for each row execute function public.audit_row()', t, t);
  end loop;
end $$;
