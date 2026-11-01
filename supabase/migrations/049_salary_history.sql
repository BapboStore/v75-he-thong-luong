-- =====================================================================
-- 049 — Phòng Luân chuyển / Nghỉ chờ việc + Diễn biến lương (v0.47)
-- =====================================================================
--   1. Thêm 2 phòng: LUAN_CHUYEN "Phòng Luân chuyển", NGHI_CHO_VIEC "Nghỉ chờ việc".
--   2. employee_salary_history: mỗi dòng = 1 mốc diễn biến lương (ngạch, bậc,
--      hệ số, % TNVK, PCCV, ngày hưởng, số/ngày quyết định).
--      - "Lương hiện tại" (employees.ngach_code/bac/ngay_huong_bac/tnvk_percent/
--        he_so_pccv) = mốc mới nhất có ngày hưởng ≤ hôm nay (giờ VN).
--        Mốc hẹn ngày sau (QĐ ký trước) tự áp khi tới ngày (cron 00:15 VN).
--      - employees.ngay_huong_bac = ngày hưởng của mốc đầu tiên trong chuỗi
--        mốc cuối cùng cùng ngạch/bậc (mốc chỉ đổi TNVK/PCCV không làm lùi
--        thời gian nâng bậc) ⇒ check_upcoming_promotions + email/cron cũ
--        tự tính đúng hạn nâng lương kế tiếp.
--      - Sửa lương trực tiếp ở hồ sơ NV / cron TNVK ⇒ tự thêm mốc "Cập nhật".
--   3. Backfill: mỗi NV có ngạch → 1 mốc "Khởi tạo" từ dữ liệu hiện tại.
-- Ghi: admin_luong / admin_he_thong. Đọc: admin + chính NV.
-- =====================================================================

-- 1. Phòng ban mới ------------------------------------------------------
insert into public.departments (code, name, salary_type, is_active)
values ('LUAN_CHUYEN', 'Phòng Luân chuyển', 'hanh_chinh', true),
       ('NGHI_CHO_VIEC', 'Nghỉ chờ việc', 'hanh_chinh', true)
on conflict (code) do nothing;

-- 2. Bảng diễn biến lương ----------------------------------------------
create table if not exists public.employee_salary_history (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.employees(id) on delete cascade,
  -- null = chưa rõ ngày (chỉ mốc Khởi tạo của NV hồ sơ chưa có ngày hưởng bậc)
  ngay_huong    date check (ngay_huong is not null or loai = 'khoi_tao'),
  loai          text not null default 'nang_bac'
                check (loai in ('khoi_tao','nang_bac','nang_truoc_han','chuyen_ngach','tnvk','dieu_chinh','cap_nhat')),
  ngach_code    varchar(20),
  bac           integer,
  he_so         numeric(5,2),
  tnvk_percent  numeric(5,2) not null default 0,
  he_so_pccv    numeric(5,2) not null default 0,
  so_qd         text,
  ngay_qd       date,
  ghi_chu       text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  foreign key (ngach_code, bac) references public.salary_grades(ngach_code, bac)
);
create index if not exists emp_salary_hist_emp on public.employee_salary_history(employee_id, ngay_huong);

alter table public.employee_salary_history enable row level security;
revoke all on table public.employee_salary_history from anon, authenticated;
grant select, insert, update, delete on table public.employee_salary_history to authenticated;

drop policy if exists emp_salary_hist_read on public.employee_salary_history;
create policy emp_salary_hist_read on public.employee_salary_history for select to authenticated using (
  public.is_admin_luong() or employee_id = public.current_employee_id()
);
drop policy if exists emp_salary_hist_write on public.employee_salary_history;
create policy emp_salary_hist_write on public.employee_salary_history for all to authenticated
  using (public.is_admin_luong()) with check (public.is_admin_luong());

-- Hệ số tự lấy theo ngạch/bậc khi để trống
create or replace function public.employee_salary_history_fill()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.he_so is null and new.ngach_code is not null and new.bac is not null then
    select he_so into new.he_so from public.salary_grades where ngach_code = new.ngach_code and bac = new.bac;
  end if;
  new.so_qd := nullif(btrim(coalesce(new.so_qd, '')), '');
  new.ghi_chu := nullif(btrim(coalesce(new.ghi_chu, '')), '');
  return new;
end $$;
revoke all on function public.employee_salary_history_fill() from public, anon, authenticated;

drop trigger if exists trg_emp_salary_hist_fill on public.employee_salary_history;
create trigger trg_emp_salary_hist_fill
  before insert or update on public.employee_salary_history
  for each row execute function public.employee_salary_history_fill();

-- Áp mốc hiện hành vào employees (trả true nếu có đổi)
create or replace function public.employee_salary_apply(p_emp uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  cur public.employee_salary_history;
  v_since date;
  n int;
begin
  select * into cur from public.employee_salary_history
   where employee_id = p_emp and coalesce(ngay_huong, date '1900-01-01') <= v_today
   order by coalesce(ngay_huong, date '1900-01-01') desc, created_at desc limit 1;
  if cur.id is null then return false; end if;

  -- Ngày hưởng bậc = mốc sớm nhất sau lần đổi ngạch/bậc gần nhất (null = chưa rõ)
  select nullif(min(coalesce(h.ngay_huong, date '1900-01-01')), date '1900-01-01') into v_since
    from public.employee_salary_history h
   where h.employee_id = p_emp and coalesce(h.ngay_huong, date '1900-01-01') <= v_today
     and coalesce(h.ngay_huong, date '1900-01-01') >= coalesce((
       select max(coalesce(x.ngay_huong, date '1900-01-01')) from public.employee_salary_history x
        where x.employee_id = p_emp and coalesce(x.ngay_huong, date '1900-01-01') <= v_today
          and (x.ngach_code, x.bac) is distinct from (cur.ngach_code, cur.bac)), date '1900-01-01')
     and (h.ngach_code, h.bac) is not distinct from (cur.ngach_code, cur.bac);

  update public.employees e
     set ngach_code = cur.ngach_code, bac = cur.bac, ngay_huong_bac = v_since,
         tnvk_percent = cur.tnvk_percent, he_so_pccv = cur.he_so_pccv
   where e.id = p_emp
     and (e.ngach_code, e.bac, e.ngay_huong_bac, coalesce(e.tnvk_percent, 0), coalesce(e.he_so_pccv, 0))
         is distinct from (cur.ngach_code, cur.bac, v_since, cur.tnvk_percent, cur.he_so_pccv);
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.employee_salary_apply(uuid) from public, anon, authenticated;

create or replace function public.employee_salary_history_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.employee_salary_apply(coalesce(new.employee_id, old.employee_id));
  return null;
end $$;
revoke all on function public.employee_salary_history_after() from public, anon, authenticated;

drop trigger if exists trg_emp_salary_hist_apply on public.employee_salary_history;
create trigger trg_emp_salary_hist_apply
  after insert or update or delete on public.employee_salary_history
  for each row execute function public.employee_salary_history_after();

-- Sửa lương trực tiếp trên employees (form NV, cron TNVK…) ⇒ thêm mốc "Cập nhật"
create or replace function public.employee_salary_from_employee()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  cur public.employee_salary_history;
begin
  if pg_trigger_depth() > 1 or new.ngach_code is null then return new; end if;
  select * into cur from public.employee_salary_history
   where employee_id = new.id and coalesce(ngay_huong, date '1900-01-01') <= v_today
   order by coalesce(ngay_huong, date '1900-01-01') desc, created_at desc limit 1;
  if cur.id is not null
     and (cur.ngach_code, cur.bac, cur.tnvk_percent, cur.he_so_pccv)
         is not distinct from (new.ngach_code, new.bac, coalesce(new.tnvk_percent, 0), coalesce(new.he_so_pccv, 0)) then
    -- Chỉ sửa ngày hưởng bậc ⇒ dời mốc đầu của chuỗi bậc hiện tại (không thì cron sẽ trả lại ngày cũ)
    if tg_op = 'UPDATE' and new.ngay_huong_bac is not null and new.ngay_huong_bac <= v_today
       and new.ngay_huong_bac is distinct from old.ngay_huong_bac then
      update public.employee_salary_history h set ngay_huong = new.ngay_huong_bac
       where h.id = (
         select x.id from public.employee_salary_history x
          where x.employee_id = new.id and coalesce(x.ngay_huong, date '1900-01-01') <= v_today
            and (x.ngach_code, x.bac) is not distinct from (new.ngach_code, new.bac)
            and coalesce(x.ngay_huong, date '1900-01-01') >= coalesce((
              select max(coalesce(y.ngay_huong, date '1900-01-01')) from public.employee_salary_history y
               where y.employee_id = new.id and coalesce(y.ngay_huong, date '1900-01-01') <= v_today
                 and (y.ngach_code, y.bac) is distinct from (new.ngach_code, new.bac)), date '1900-01-01')
          order by coalesce(x.ngay_huong, date '1900-01-01'), x.created_at limit 1);
    end if;
    return new;
  end if;
  insert into public.employee_salary_history (employee_id, ngay_huong, loai, ngach_code, bac, tnvk_percent, he_so_pccv, ghi_chu)
  values (new.id,
          case when cur.id is null then new.ngay_huong_bac
               when (cur.ngach_code, cur.bac) is distinct from (new.ngach_code, new.bac)
                 then least(greatest(coalesce(new.ngay_huong_bac, v_today), coalesce(cur.ngay_huong, date '1900-01-01')), v_today)
               else v_today end,
          case when cur.id is null then 'khoi_tao' else 'cap_nhat' end,
          new.ngach_code, new.bac, coalesce(new.tnvk_percent, 0), coalesce(new.he_so_pccv, 0),
          case when cur.id is null then 'Khởi tạo từ hồ sơ' else 'Sửa trực tiếp trên hồ sơ' end);
  return new;
end $$;
revoke all on function public.employee_salary_from_employee() from public, anon, authenticated;

drop trigger if exists trg_employee_salary_history on public.employees;
create trigger trg_employee_salary_history
  after insert or update of ngach_code, bac, ngay_huong_bac, tnvk_percent, he_so_pccv on public.employees
  for each row execute function public.employee_salary_from_employee();

-- Mốc hẹn ngày sau: áp khi tới ngày
create or replace function public.sync_employee_salary_history()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in select distinct employee_id from public.employee_salary_history loop
    if public.employee_salary_apply(r.employee_id) then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.sync_employee_salary_history() from public, anon, authenticated;

select cron.unschedule('v75_sync_salary_history')
where exists (select 1 from cron.job where jobname = 'v75_sync_salary_history');
-- 17:15 UTC = 00:15 giờ VN
select cron.schedule('v75_sync_salary_history', '15 17 * * *', $$select public.sync_employee_salary_history()$$);

-- 3. Backfill (không áp ngược vào employees — giữ nguyên dữ liệu hiện tại) --
alter table public.employee_salary_history disable trigger trg_emp_salary_hist_apply;
insert into public.employee_salary_history (employee_id, ngay_huong, loai, ngach_code, bac, tnvk_percent, he_so_pccv, ghi_chu, created_by)
select e.id, e.ngay_huong_bac, 'khoi_tao',
       e.ngach_code, e.bac, coalesce(e.tnvk_percent, 0), coalesce(e.he_so_pccv, 0), 'Khởi tạo từ hồ sơ', null
  from public.employees e
 where e.ngach_code is not null
   and not exists (select 1 from public.employee_salary_history h where h.employee_id = e.id);
alter table public.employee_salary_history enable trigger trg_emp_salary_hist_apply;

-- 4. Audit ---------------------------------------------------------------
drop trigger if exists trg_audit_employee_salary_history on public.employee_salary_history;
create trigger trg_audit_employee_salary_history
  after insert or update or delete on public.employee_salary_history
  for each row execute function public.audit_row();
