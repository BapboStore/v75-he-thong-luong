-- =====================================================================
-- 048 — TMS GĐ4: RPC phụ cho app lái xe (v0.46.0)
-- =====================================================================
-- Lái xe không phải cán bộ TMS ⇒ không đọc được tms_settings, và sau khi từ chối
-- lệnh thì không còn đọc được sự kiện của lệnh đó (RLS tms_is_my_order bỏ tổ lái đã huỷ).
--   - tms_driver_checklist_template(): danh mục kiểm tra xe trước chuyến
--   - tms_driver_event_id(client_uuid): id sự kiện của CHÍNH lái (để gửi push từ chối lệnh)
-- =====================================================================

create or replace function public.tms_driver_checklist_template()
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.tms_current_driver_id() is null and not public.tms_is_staff() then
    raise exception 'Không có quyền' using errcode = 'insufficient_privilege';
  end if;
  return query select jsonb_array_elements(value) from public.tms_settings where key = 'pre_trip_checklist';
end $$;

create or replace function public.tms_driver_event_id(p_client_uuid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.trip_events
   where client_uuid = p_client_uuid and driver_id = public.tms_current_driver_id();
$$;

revoke all on function public.tms_driver_checklist_template() from public, anon;
revoke all on function public.tms_driver_event_id(uuid) from public, anon;
grant execute on function public.tms_driver_checklist_template() to authenticated;
grant execute on function public.tms_driver_event_id(uuid) to authenticated;
