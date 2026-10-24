-- =====================================================================
-- 045 — TMS GĐ2A: Đội xe tải ảnh đồng hồ km lên bucket tms-vehicle-docs (v0.44.0)
-- =====================================================================
-- 044 chỉ cho BDSC (và KHKD/Đội xe với xe thuê) tải file lên; nhưng Đội xe được
-- ghi số km xe của đội mình (policy odo_insert) ⇒ cần tải được ảnh đồng hồ.
-- Giới hạn: chỉ thư mục <xe>/so_km/ của xe thuộc đội mình.
-- =====================================================================

create or replace function public.tms_can_upload_vehicle_file(p_vehicle uuid, p_kind text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tms_can_write_vehicle(p_vehicle)
      or (p_kind = 'so_km' and exists (
            select 1 from public.vehicles v
             where v.id = p_vehicle and public.tms_has_role('doi_xe', v.team_department_id)));
$$;
revoke all on function public.tms_can_upload_vehicle_file(uuid, text) from public, anon;
grant execute on function public.tms_can_upload_vehicle_file(uuid, text) to authenticated;

drop policy if exists tms_vdocs_storage_insert on storage.objects;
create policy tms_vdocs_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'tms-vehicle-docs'
              and public.tms_can_upload_vehicle_file(nullif(split_part(name, '/', 1), '')::uuid,
                                                     split_part(name, '/', 2)));
