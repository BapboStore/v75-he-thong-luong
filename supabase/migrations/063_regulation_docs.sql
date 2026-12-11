-- =====================================================================
-- 063 — Văn phòng › Quy trình quy chế (v0.50.0)
-- =====================================================================
-- Hồ sơ văn bản quy chế nội bộ của ĐƠN VỊ (khác Văn bản đến là sổ cá nhân):
--   - reg_folders: cây thư mục văn bản (parent_id), mỗi thư mục kèm PHIẾU
--     THÔNG TIN (số hiệu, tên, ngày ban hành/hiệu lực, người ký, người phụ
--     trách, căn cứ, VB bị thay thế, trạng thái, hạn ban hành, ghi chú).
--   - 3 NGĂN cố định 01/02/03 là cột `compartment` của file (không phải
--     bảng riêng) ⇒ mọi thư mục luôn có đúng 3 ngăn, tạo mới là có sẵn.
--   - reg_versions: thư mục con của ngăn 02 (VB thời kỳ trước), tên dạng
--     "2019_QĐ 32-QĐ-V75", kèm ảnh chụp phiếu thông tin lúc bị thay thế.
--   - reg_files: file trong ngăn; ngăn 02 bắt buộc thuộc 1 reg_versions.
--   - RPC reg_supersede: "Ban hành văn bản mới thay thế" — chuyển toàn bộ
--     ngăn 01 sang ngăn 02 (thư mục con mang năm ban hành cũ) trong 1
--     giao dịch, để trống ngăn 01.
-- Quyền: mọi tài khoản đăng nhập XEM; GHI = admin lương/hệ thống hoặc
-- người thuộc phòng TCHC_VP (hàm reg_can_edit). anon bị chặn hoàn toàn.
-- File ở bucket riêng tư 'reg-docs', đường dẫn <folder_id>/<uuid>.<ext>.
-- =====================================================================

do $$ begin
  create type public.reg_status as enum ('du_thao', 'hien_hanh', 'da_thay_the');
exception when duplicate_object then null; end $$;

create or replace function public.reg_can_edit()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.is_admin_luong(), false) or exists (
    select 1 from public.departments d
     where d.code = 'TCHC_VP' and d.id = public.current_user_dept()
  )
$$;
revoke all on function public.reg_can_edit() from public, anon;
grant execute on function public.reg_can_edit() to authenticated;

create table if not exists public.reg_folders (
  id               uuid primary key default gen_random_uuid(),
  parent_id        uuid references public.reg_folders(id) on delete restrict,
  code             text not null default '' check (length(code) <= 40),
  short_name       text not null check (length(trim(short_name)) between 1 and 200),
  sort_order       int  not null default 0,
  so_hieu          text,
  ten_van_ban      text,
  ngay_ban_hanh    date,
  ngay_hieu_luc    date,
  nguoi_ky         text,
  nguoi_phu_trach  text,
  can_cu           text,
  vb_bi_thay_the   text,
  trang_thai       public.reg_status not null default 'du_thao',
  han_ban_hanh     date,
  ghi_chu          text,
  created_by       uuid default auth.uid() references public.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);
create index if not exists reg_folders_parent on public.reg_folders(parent_id, sort_order);

create table if not exists public.reg_versions (
  id          uuid primary key default gen_random_uuid(),
  folder_id   uuid not null references public.reg_folders(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 200),
  info        jsonb not null default '{}'::jsonb,
  created_by  uuid default auth.uid() references public.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists reg_versions_folder on public.reg_versions(folder_id, name);

create table if not exists public.reg_files (
  id            uuid primary key default gen_random_uuid(),
  folder_id     uuid not null references public.reg_folders(id) on delete cascade,
  compartment   smallint not null check (compartment in (1, 2, 3)),
  version_id    uuid references public.reg_versions(id) on delete cascade,
  file_name     text not null check (length(trim(file_name)) between 1 and 255),
  storage_path  text not null unique,
  file_type     text,
  file_size     bigint,
  sort_order    int not null default 0,
  uploaded_by   uuid default auth.uid() references public.users(id) on delete set null,
  uploaded_at   timestamptz not null default now(),
  check ((compartment = 2) = (version_id is not null))
);
create index if not exists reg_files_folder on public.reg_files(folder_id, compartment, sort_order);

-- updated_at + không đổi created_by; parent không được tạo vòng
create or replace function public.reg_folders_touch()
returns trigger language plpgsql as $$
declare v_p uuid;
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if new.parent_id is distinct from old.parent_id then
      v_p := new.parent_id;
      while v_p is not null loop
        if v_p = new.id then
          raise exception 'Không chuyển thư mục vào chính thư mục con của nó.' using errcode = '22023';
        end if;
        select parent_id into v_p from public.reg_folders where id = v_p;
      end loop;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_reg_folders_touch on public.reg_folders;
create trigger trg_reg_folders_touch before insert or update on public.reg_folders
  for each row execute function public.reg_folders_touch();

-- File ngăn 02 phải thuộc thư mục con của CHÍNH thư mục đó
create or replace function public.reg_files_check()
returns trigger language plpgsql as $$
begin
  if new.version_id is not null and not exists (
    select 1 from public.reg_versions v where v.id = new.version_id and v.folder_id = new.folder_id
  ) then
    raise exception 'Thư mục con ngăn 02 không thuộc văn bản này.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    new.storage_path := old.storage_path;
    new.uploaded_by := old.uploaded_by;
  end if;
  return new;
end $$;
drop trigger if exists trg_reg_files_check on public.reg_files;
create trigger trg_reg_files_check before insert or update on public.reg_files
  for each row execute function public.reg_files_check();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.reg_folders  enable row level security;
alter table public.reg_versions enable row level security;
alter table public.reg_files    enable row level security;

revoke all on table public.reg_folders, public.reg_versions, public.reg_files from anon, authenticated;
grant select, insert, update, delete on table public.reg_folders, public.reg_versions, public.reg_files to authenticated;

do $$
declare t text;
begin
  foreach t in array array['reg_folders', 'reg_versions', 'reg_files'] loop
    execute format('drop policy if exists %1$s_read on public.%1$s', t);
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (true)', t);
    execute format('drop policy if exists %1$s_write on public.%1$s', t);
    execute format('create policy %1$s_write on public.%1$s for all to authenticated
                      using (public.reg_can_edit()) with check (public.reg_can_edit())', t);
    execute format('drop trigger if exists trg_audit_%1$s on public.%1$s', t);
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$s
                      for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- RPC: Ban hành văn bản mới thay thế
-- ---------------------------------------------------------------------
create or replace function public.reg_supersede(p_folder uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  f public.reg_folders%rowtype;
  v_id uuid;
  v_name text;
  v_n int;
begin
  if auth.uid() is null or not public.reg_can_edit() then
    raise exception 'Không có quyền ban hành văn bản.' using errcode = '42501';
  end if;
  select * into f from public.reg_folders where id = p_folder for update;
  if not found then
    raise exception 'Không tìm thấy thư mục văn bản.' using errcode = 'P0002';
  end if;
  select count(*) into v_n from public.reg_files where folder_id = p_folder and compartment = 1;
  if v_n = 0 and f.so_hieu is null then
    raise exception 'Ngăn 01 đang trống — không có văn bản hiện hành để thay thế.' using errcode = '22023';
  end if;

  v_name := coalesce(extract(year from f.ngay_ban_hanh)::int, extract(year from now())::int)::text
            || '_' || coalesce(nullif(trim(replace(f.so_hieu, '/', '-')), ''), nullif(f.code, ''), f.short_name);
  -- Trùng tên (ban hành lại cùng số) → thêm hậu tố
  if exists (select 1 from public.reg_versions where folder_id = p_folder and name = v_name) then
    v_name := v_name || ' (' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'DD-MM-YYYY HH24MI') || ')';
  end if;

  insert into public.reg_versions (folder_id, name, info)
  values (p_folder, v_name, jsonb_build_object(
    'so_hieu', f.so_hieu, 'ten_van_ban', f.ten_van_ban,
    'ngay_ban_hanh', f.ngay_ban_hanh, 'ngay_hieu_luc', f.ngay_hieu_luc,
    'nguoi_ky', f.nguoi_ky, 'nguoi_phu_trach', f.nguoi_phu_trach,
    'can_cu', f.can_cu, 'vb_bi_thay_the', f.vb_bi_thay_the,
    'trang_thai', 'da_thay_the', 'ghi_chu', f.ghi_chu))
  returning id into v_id;

  update public.reg_files set compartment = 2, version_id = v_id
   where folder_id = p_folder and compartment = 1;

  update public.reg_folders set
    vb_bi_thay_the = coalesce(f.so_hieu, v_name),
    so_hieu = null, ngay_ban_hanh = null, ngay_hieu_luc = null, nguoi_ky = null,
    trang_thai = 'du_thao'
   where id = p_folder;
  return v_id;
end $$;
revoke all on function public.reg_supersede(uuid) from public, anon;
grant execute on function public.reg_supersede(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Storage bucket riêng tư 30MB
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('reg-docs', 'reg-docs', false, 31457280)
on conflict (id) do update set file_size_limit = 31457280, public = false;

drop policy if exists reg_docs_select on storage.objects;
create policy reg_docs_select on storage.objects for select to authenticated
  using (bucket_id = 'reg-docs');
drop policy if exists reg_docs_insert on storage.objects;
create policy reg_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'reg-docs' and public.reg_can_edit());
drop policy if exists reg_docs_update on storage.objects;
create policy reg_docs_update on storage.objects for update to authenticated
  using (bucket_id = 'reg-docs' and public.reg_can_edit());
drop policy if exists reg_docs_delete on storage.objects;
create policy reg_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'reg-docs' and public.reg_can_edit());

-- ---------------------------------------------------------------------
-- Dữ liệu ban đầu: cây QĐ 3575 (chỉ khi bảng còn trống)
-- ---------------------------------------------------------------------
do $$
declare v_root uuid; v_cn uuid; i int := 0; n text;
begin
  if exists (select 1 from public.reg_folders) then return; end if;
  insert into public.reg_folders (code, short_name, so_hieu, ten_van_ban, trang_thai, sort_order)
  values ('3575', 'QĐ 3575', '3575', 'Quyết định 3575 (văn bản gốc)', 'hien_hanh', 0)
  returning id into v_root;
  insert into public.reg_folders (parent_id, code, short_name, ten_van_ban, trang_thai, sort_order)
  values (v_root, '3575', 'Quy định chức năng nhiệm vụ',
          'Quy định chức năng, nhiệm vụ, quyền hạn của các đơn vị', 'hien_hanh', 0)
  returning id into v_cn;
  foreach n in array array[
    'Quy chế về cơ cấu (tổ chức và hoạt động)', 'Quy chế làm việc', 'Quy chế kỷ luật, kỷ cương',
    'Quy chế tài chính (chi tiêu nội bộ)', 'Quy chế thi đua, khen thưởng', 'Quy chế đánh giá, xếp loại (KPI)',
    'Quy chế nâng bậc lương', 'Nội quy lao động', 'Thỏa ước lao động tập thể', 'Đề án vị trí việc làm'
  ] loop
    i := i + 1;
    insert into public.reg_folders (parent_id, short_name, ten_van_ban, trang_thai, han_ban_hanh, sort_order)
    values (v_cn, n, n,
            (case when n like 'Quy chế đánh giá%' then 'du_thao' else 'hien_hanh' end)::public.reg_status,
            case when n like 'Quy chế đánh giá%' then date '2026-11-30' end, i);
  end loop;
end $$;
