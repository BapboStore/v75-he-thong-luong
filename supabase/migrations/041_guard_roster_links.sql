-- =====================================================================
-- 041 — Nối Lịch trực bảo vệ với Nghỉ phép và Chấm công (v0.42)
-- =====================================================================
--   - guard_roster_leaves(tháng): đơn nghỉ ĐÃ DUYỆT của tổ bảo vệ giao với
--     tháng đó ⇒ trang Lịch trực tự điền P. Security definer: chỉ huy (TP
--     TCHC Văn phòng) không đọc được đơn của phòng Bảo vệ qua RLS.
--   - guard_roster_to_daily(bảng): chuyển lịch trực sang Chấm công theo ngày
--     (attendance_daily) của từng NV:
--        Ca 1 / Ca 2 / HC → X (công ngày) · Ca 3 → Đ (ca đêm)
--        P → theo loại đơn nghỉ ngày đó: ốm → Ô, việc riêng → R, còn lại → P
--        N → bỏ qua
--     Chỉ ghi vào ô trống hoặc ô đang là X / Đ / P (tự điền từ điểm danh hoặc
--     lần chuyển trước); ô TP nhập tay ký hiệu khác (CT, L, X/2…) giữ nguyên.
--     Sau đó TP dùng "Tổng hợp sang bảng công tháng" như cũ.
-- =====================================================================

create or replace function public.guard_roster_leaves(p_month text)
returns table (employee_id uuid, from_date date, to_date date, type text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_start date := to_date(p_month || '-01', 'YYYY-MM-DD');
  v_end date := (to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month - 1 day')::date;
begin
  if not public.is_guard_book_user() then raise exception 'Bạn không thuộc tổ bảo vệ.'; end if;
  return query
    select l.employee_id, l.from_date, l.to_date, l.type
      from public.leave_requests l
     where l.status = 'approved'
       and l.from_date <= v_end and l.to_date >= v_start
       and l.employee_id in (select m.id from public.guard_roster_members(p_month) m);
end $$;
revoke all on function public.guard_roster_leaves(text) from public, anon;
grant execute on function public.guard_roster_leaves(text) to authenticated;

create or replace function public.guard_roster_to_daily(p_roster uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_r public.guard_rosters;
  v_start date;
  v_written int := 0;
  v_kept int := 0;
  v_rows int;
  rec record;
begin
  if not public.is_guard_book_commander() then
    raise exception 'Chỉ chỉ huy (trưởng phòng TCHC) được chuyển lịch trực sang chấm công.';
  end if;
  select * into v_r from public.guard_rosters where id = p_roster;
  if v_r.id is null then raise exception 'Không tìm thấy lịch trực — hãy Lưu trước.'; end if;
  v_start := to_date(v_r.month_year || '-01', 'YYYY-MM-DD');

  for rec in
    select (e.key)::uuid as emp,
           (v_start + ((d.key)::int - 1))::date as ngay,
           d.value as code
      from jsonb_each(v_r.cells) e,
           jsonb_each_text(e.value) d
     where d.value in ('1', '2', '3', 'HC', 'P')
       and (d.key)::int between 1 and extract(day from (v_start + interval '1 month - 1 day'))::int
       and exists (select 1 from public.employees x where x.id = (e.key)::uuid)
  loop
    insert into public.attendance_daily (employee_id, department_id, ngay, ky_hieu)
    values (
      rec.emp,
      public.employee_dept_of(rec.emp, v_start),
      rec.ngay,
      case rec.code
        when '3' then 'Đ'
        when 'P' then coalesce((
          select case l.type when 'om' then 'Ô' when 'viec_rieng' then 'R' else 'P' end
            from public.leave_requests l
           where l.employee_id = rec.emp and l.status = 'approved'
             and rec.ngay between l.from_date and l.to_date
           order by l.from_date desc limit 1), 'P')
        else 'X'
      end
    )
    on conflict (employee_id, ngay) do update
      set ky_hieu = excluded.ky_hieu, updated_by = auth.uid(), updated_at = now()
      where public.attendance_daily.ky_hieu is null
         or public.attendance_daily.ky_hieu in ('X', 'Đ', 'P');
    get diagnostics v_rows = row_count;
    if v_rows > 0 then v_written := v_written + 1; else v_kept := v_kept + 1; end if;
  end loop;

  return jsonb_build_object('written', v_written, 'kept', v_kept);
end $$;
revoke all on function public.guard_roster_to_daily(uuid) from public, anon;
grant execute on function public.guard_roster_to_daily(uuid) to authenticated;
