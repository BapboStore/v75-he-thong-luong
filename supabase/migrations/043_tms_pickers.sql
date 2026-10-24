-- =====================================================================
-- 043 — TMS GĐ1: RPC phụ cho giao diện Danh mục (v0.43.0)
-- =====================================================================
-- TCHC / Đội xe không có quyền đọc employees, users (RLS hiện có chỉ cho
-- admin/TP) ⇒ cấp 3 RPC trả đúng trường cần, có kiểm tra vai trò TMS:
--   - tms_fleet_employees()              : NV đội xe (+ Quản lý đội xe) để tạo hồ sơ lái
--   - tms_drivers_bulk_from_employees()  : tạo hàng loạt hồ sơ lái cho NV đội xe chưa có
--   - tms_user_directory()               : danh bạ tài khoản để TCHC cấp vai trò TMS
-- =====================================================================

create or replace function public.tms_fleet_employees()
returns table (employee_id uuid, ho_ten text, so_dien_thoai text,
               dept_code text, dept_name text, has_driver boolean)
language plpgsql security definer stable set search_path = public as $$
begin
  if not (public.tms_has_role('tchc') or public.tms_has_role('doi_xe')) then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  return query
  select e.id, e.ho_ten::text, e.so_dien_thoai::text, d.code::text, d.name::text,
         exists (select 1 from public.drivers dr where dr.employee_id = e.id and dr.deleted_at is null)
    from public.employees e
    join public.departments d on d.id = e.department_id
   where e.status = 'dang_lam_viec'
     and (d.is_fleet_team or d.code = 'QL_DOIXE')
   order by d.code, e.ho_ten;
end $$;

create or replace function public.tms_drivers_bulk_from_employees()
returns integer
language plpgsql security definer set search_path = public as $$
declare v_next int; v_count int;
begin
  if not public.tms_has_role('tchc') then
    raise exception 'Chỉ TCHC được tạo hàng loạt hồ sơ lái xe' using errcode = 'insufficient_privilege';
  end if;
  select coalesce(max(substring(code from '^LX-([0-9]+)$')::int), 0) + 1 into v_next
    from public.drivers;
  with src as (
    select e.id, row_number() over (order by d.code, e.ho_ten) - 1 as rn
      from public.employees e
      join public.departments d on d.id = e.department_id
     where e.status = 'dang_lam_viec' and d.is_fleet_team
       and not exists (select 1 from public.drivers dr where dr.employee_id = e.id)
  )
  insert into public.drivers (code, source, employee_id, full_name)
  select 'LX-' || lpad((v_next + rn)::text, 3, '0'), 'v75', id, '-' from src;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.tms_user_directory()
returns table (user_id uuid, display_name text, dept_code text, dept_name text, role public.user_role)
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.tms_has_role('tchc') then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  return query
  select u.id, coalesce(e.ho_ten, u.cccd)::text, d.code::text, d.name::text, u.role
    from public.users u
    left join public.employees e on e.id = u.employee_id
    left join public.departments d on d.id = u.department_id
   where u.is_active
   order by d.code nulls last, coalesce(e.ho_ten, u.cccd);
end $$;

revoke all on function public.tms_fleet_employees() from public, anon;
revoke all on function public.tms_drivers_bulk_from_employees() from public, anon;
revoke all on function public.tms_user_directory() from public, anon;
grant execute on function public.tms_fleet_employees() to authenticated;
grant execute on function public.tms_drivers_bulk_from_employees() to authenticated;
grant execute on function public.tms_user_directory() to authenticated;
