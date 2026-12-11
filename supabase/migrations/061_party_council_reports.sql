-- =====================================================================
-- 061 — Module 9 GĐ6: Báo cáo định kỳ toàn Đảng bộ (chốt số liệu)
-- Thiết kế: docs/dang-bo/GD5_GD6_CONG_CONG_KHAI_BAO_CAO.md
-- Đảng ủy V75 chốt số liệu kỳ (tháng/quý/năm) → snapshot không đổi theo dữ liệu
-- về sau; xuất Excel/PDF ở giao diện. Cấp Bộ KHÔNG truy cập (gửi file theo
-- đường văn bản). Đọc: Đảng ủy + admin.
-- =====================================================================

create table if not exists public.party_council_reports (
  id               uuid primary key default gen_random_uuid(),
  period_type      text not null check (period_type in ('month', 'quarter', 'year')),
  period_start     date not null,
  period_end       date not null,
  period_label     text not null,
  snapshot         jsonb not null,
  note             text check (note is null or char_length(note) <= 8000),
  finalized_by     uuid references public.users(id) on delete set null,
  finalized_by_name text,
  finalized_at     timestamptz not null default now(),
  constraint uq_party_council_report unique (period_type, period_start)
);

revoke all on table public.party_council_reports from anon, authenticated;
grant select on table public.party_council_reports to authenticated;
alter table public.party_council_reports enable row level security;
drop policy if exists party_council_reports_read on public.party_council_reports;
create policy party_council_reports_read on public.party_council_reports for select to authenticated
  using (public.party_can_admin());

create or replace function public.party_council_report_finalize(p_type text, p_date date, p_note text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_p record; v_id uuid; v_name text; v_snap jsonb;
begin
  if not public.party_is_dang_uy() then
    raise exception 'Chỉ Đảng ủy V75 được chốt báo cáo định kỳ' using errcode = '42501';
  end if;
  select * into v_p from public.party__period(p_type, coalesce(p_date, current_date));
  v_snap := jsonb_build_object(
    'branches', public.party_overview(v_p.p_start, v_p.p_end),
    'branch_reports', coalesce((
      select jsonb_agg(jsonb_build_object('branch_id', r.branch_id, 'period_label', r.period_label, 'status', r.status,
                                          'submitted_at', r.submitted_at, 'note', r.note) order by r.submitted_at)
      from public.party_branch_reports r
      where r.period_type = p_type and r.period_start = v_p.p_start), '[]'::jsonb));
  select coalesce(e.ho_ten, u.cccd) into v_name
  from public.users u left join public.employees e on e.id = u.employee_id where u.id = auth.uid();

  insert into public.party_council_reports (period_type, period_start, period_end, period_label, snapshot, note,
                                            finalized_by, finalized_by_name, finalized_at)
  values (p_type, v_p.p_start, v_p.p_end, v_p.p_label, v_snap, nullif(btrim(coalesce(p_note, '')), ''),
          auth.uid(), v_name, now())
  on conflict (period_type, period_start) do update set
    snapshot = excluded.snapshot, note = excluded.note, period_end = excluded.period_end,
    finalized_by = excluded.finalized_by, finalized_by_name = excluded.finalized_by_name, finalized_at = now()
  returning id into v_id;
  return v_id;
end $$;

drop trigger if exists trg_audit_party_council_reports_ins on public.party_council_reports;
create trigger trg_audit_party_council_reports_ins after insert on public.party_council_reports
  for each row execute function public.audit_row();
drop trigger if exists trg_audit_party_council_reports_upd on public.party_council_reports;
create trigger trg_audit_party_council_reports_upd after update on public.party_council_reports
  for each row when (old.* is distinct from new.*) execute function public.audit_row();

revoke all on function public.party_council_report_finalize(text, date, text) from public, anon;
grant execute on function public.party_council_report_finalize(text, date, text) to authenticated;
