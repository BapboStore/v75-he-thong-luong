-- =====================================================================
-- 057 — Module 9: danh sách cấp ủy / vai trò kèm họ tên (trang Quản trị)
-- Chỉ admin kỹ thuật + Đảng ủy V75. Không lộ CCCD.
-- =====================================================================
create or replace function public.party_roles_list()
returns table (id uuid, user_id uuid, role public.party_role, branch_id uuid, "position" text,
               ho_ten text, branch_name text, created_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.party_can_admin() then
    raise exception 'Không có quyền xem danh sách vai trò' using errcode = '42501';
  end if;
  return query
    select r.id, r.user_id, r.role, r.branch_id, r.position,
           coalesce(m.full_name, e.ho_ten, '(không rõ tên)')::text, b.name::text, r.created_at
    from public.party_roles r
    left join public.party_members m on m.user_id = r.user_id and m.deleted_at is null
    left join public.users u on u.id = r.user_id
    left join public.employees e on e.id = u.employee_id
    left join public.party_branches b on b.id = r.branch_id
    where r.deleted_at is null
    order by b.sort nulls first, r.role,
             array_position(array['bi_thu','pho_bi_thu','chi_uy_vien','dang_uy_vien'], r.position), 6;
end $$;

revoke all on function public.party_roles_list() from public, anon;
grant execute on function public.party_roles_list() to authenticated;
