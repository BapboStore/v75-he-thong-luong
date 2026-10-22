-- =====================================================================
-- 036 — Lịch sử công tác theo tháng (v0.39)
-- =====================================================================
-- Trước đây employees chỉ có department_id HIỆN TẠI → chuyển NV sang phòng
-- khác thì bảng lương / chấm công các tháng cũ của phòng cũ mất NV đó
-- (VD Nguyễn Việt Cường: TCHC đến hết T5/2026, Trạm KT-SC từ T6/2026).
--
--   - employee_dept_history: mỗi dòng = "từ tháng X thuộc phòng Y" (from_month
--     luôn là ngày 01). Phòng của tháng M = dòng có from_month lớn nhất ≤ M;
--     trước dòng đầu tiên coi như phòng của dòng đầu.
--   - employees.department_id vẫn là phòng HIỆN TẠI (= phòng của tháng này),
--     mọi chỗ cũ không đổi hành vi.
--   - RPC employee_transfer(nv, phòng, từ tháng): chuyển công tác có hiệu lực
--     theo tháng (có thể lùi về quá khứ hoặc hẹn tháng sau).
--   - Trigger: thêm NV → dòng lịch sử đầu; sửa department_id trực tiếp
--     (import Excel…) → coi như chuyển từ tháng hiện tại.
--   - TP xem được NV từng thuộc phòng mình (để mở bảng lương/chấm công tháng cũ).
--   - Dựng lại lịch sử từ activity_logs (các lần đổi phòng đã ghi nhật ký).
-- =====================================================================

create table if not exists public.employee_dept_history (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.employees(id) on delete cascade,
  department_id uuid not null references public.departments(id),
  from_month    date not null check (extract(day from from_month) = 1),
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (employee_id, from_month)
);
create index if not exists emp_dept_hist_dept on public.employee_dept_history(department_id);

alter table public.employee_dept_history enable row level security;
revoke all on table public.employee_dept_history from anon, authenticated;
grant select on table public.employee_dept_history to authenticated;

-- Ghi chỉ qua RPC (security definer)
drop policy if exists emp_dept_hist_read on public.employee_dept_history;
create policy emp_dept_hist_read on public.employee_dept_history for select to authenticated using (
  public.is_admin_luong()
  or (public.current_user_role() = 'truong_phong' and department_id = public.current_user_dept())
  or employee_id = public.current_employee_id()
);

-- Tháng hiện tại theo giờ VN (ngày 01)
create or replace function public.vn_month_start(p_d date default null)
returns date language sql stable as $$
  select date_trunc('month', coalesce(p_d, (now() at time zone 'Asia/Ho_Chi_Minh')::date))::date
$$;

-- Phòng của NV trong tháng p_month
create or replace function public.employee_dept_of(p_emp uuid, p_month date)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select department_id from public.employee_dept_history
      where employee_id = p_emp and from_month <= public.vn_month_start(p_month)
      order by from_month desc limit 1),
    (select department_id from public.employee_dept_history
      where employee_id = p_emp order by from_month limit 1),
    (select department_id from public.employees where id = p_emp)
  )
$$;
revoke all on function public.employee_dept_of(uuid, date) from public, anon;
grant execute on function public.employee_dept_of(uuid, date) to authenticated;

-- ---------------------------------------------------------------------
-- Trigger giữ lịch sử khớp với employees.department_id
-- ---------------------------------------------------------------------
create or replace function public.employee_dept_history_sync()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_month date := public.vn_month_start();
begin
  if new.department_id is null then return new; end if;
  if tg_op = 'INSERT' then
    insert into public.employee_dept_history (employee_id, department_id, from_month, note)
    values (new.id, new.department_id, date '2000-01-01', 'Khởi tạo')
    on conflict (employee_id, from_month) do nothing;
  elsif public.employee_dept_of(new.id, v_month) is distinct from new.department_id then
    -- Sửa phòng trực tiếp (không qua employee_transfer) ⇒ chuyển từ tháng này
    insert into public.employee_dept_history (employee_id, department_id, from_month, note)
    values (new.id, new.department_id,
            case when exists (select 1 from public.employee_dept_history where employee_id = new.id)
                 then v_month else date '2000-01-01' end,
            'Sửa phòng trực tiếp')
    on conflict (employee_id, from_month) do update set department_id = excluded.department_id;
  end if;
  return new;
end $$;
revoke all on function public.employee_dept_history_sync() from public, anon, authenticated;

drop trigger if exists trg_employee_dept_history on public.employees;
create trigger trg_employee_dept_history
  after insert or update of department_id on public.employees
  for each row execute function public.employee_dept_history_sync();

-- ---------------------------------------------------------------------
-- RPC: chuyển công tác từ tháng
-- ---------------------------------------------------------------------
create or replace function public.employee_transfer(
  p_emp uuid, p_dept uuid, p_from_month date, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_from date := public.vn_month_start(p_from_month);
  v_cur uuid;
begin
  if not (public.is_admin_he_thong() or public.current_user_role() = 'admin_luong') then
    raise exception 'Chỉ quản trị lương/hệ thống được chuyển công tác.';
  end if;
  if p_from_month is null then raise exception 'Chọn tháng bắt đầu ở phòng mới.'; end if;
  if not exists (select 1 from public.employees where id = p_emp) then raise exception 'Không tìm thấy nhân viên.'; end if;
  if not exists (select 1 from public.departments where id = p_dept) then raise exception 'Không tìm thấy phòng ban.'; end if;

  -- NV chưa có lịch sử: giữ phòng hiện tại làm dòng gốc trước khi chuyển
  insert into public.employee_dept_history (employee_id, department_id, from_month, note)
  select e.id, e.department_id, date '2000-01-01', 'Khởi tạo'
    from public.employees e
   where e.id = p_emp and e.department_id is not null
     and not exists (select 1 from public.employee_dept_history h where h.employee_id = p_emp)
  on conflict (employee_id, from_month) do nothing;

  insert into public.employee_dept_history (employee_id, department_id, from_month, note)
  values (p_emp, p_dept, v_from, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (employee_id, from_month) do update
    set department_id = excluded.department_id, note = excluded.note, created_by = auth.uid(), created_at = now();

  -- Phòng hiện tại = phòng của tháng này (chuyển hẹn tháng sau thì chưa đổi)
  v_cur := public.employee_dept_of(p_emp, public.vn_month_start());
  update public.employees set department_id = v_cur where id = p_emp and department_id is distinct from v_cur;
end $$;
revoke all on function public.employee_transfer(uuid, uuid, date, text) from public, anon;
grant execute on function public.employee_transfer(uuid, uuid, date, text) to authenticated;

-- RPC: xoá 1 mốc chuyển (nhập nhầm) — không xoá được mốc duy nhất
create or replace function public.employee_transfer_delete(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid;
  v_cur uuid;
begin
  if not (public.is_admin_he_thong() or public.current_user_role() = 'admin_luong') then
    raise exception 'Chỉ quản trị lương/hệ thống được sửa lịch sử công tác.';
  end if;
  select employee_id into v_emp from public.employee_dept_history where id = p_id;
  if v_emp is null then raise exception 'Không tìm thấy mốc chuyển công tác.'; end if;
  if (select count(*) from public.employee_dept_history where employee_id = v_emp) <= 1 then
    raise exception 'Không xoá được mốc duy nhất trong lịch sử công tác.';
  end if;
  delete from public.employee_dept_history where id = p_id;
  v_cur := public.employee_dept_of(v_emp, public.vn_month_start());
  update public.employees set department_id = v_cur where id = v_emp and department_id is distinct from v_cur;
end $$;
revoke all on function public.employee_transfer_delete(uuid) from public, anon;
grant execute on function public.employee_transfer_delete(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- TP xem được NV từng/sẽ thuộc phòng mình (bảng lương, chấm công tháng cũ)
-- ---------------------------------------------------------------------
drop policy if exists emp_select ON public.employees;
create policy emp_select on public.employees
  for select using (
    public.is_admin_luong()
    or (public.current_user_role() = 'truong_phong' and department_id = public.current_user_dept())
    or (public.current_user_role() = 'truong_phong' and exists (
          select 1 from public.employee_dept_history h
           where h.employee_id = employees.id and h.department_id = public.current_user_dept()))
    or (public.current_user_role() = 'user' and id = public.current_employee_id())
  );

-- ---------------------------------------------------------------------
-- Dựng lại lịch sử
-- ---------------------------------------------------------------------
-- (a) Các lần đổi phòng đã ghi nhật ký: mốc = tháng của ngày đổi; đổi từ
--     ngày 25 trở đi tính từ tháng sau (VD đổi 30/9 → hiệu lực T10).
with moves as (
  select l.entity_id as emp,
         (l.old_value->>'department_id')::uuid as old_dept,
         (l.new_value->>'department_id')::uuid as new_dept,
         case when extract(day from (l.created_at at time zone 'Asia/Ho_Chi_Minh')) >= 25
              then (date_trunc('month', (l.created_at at time zone 'Asia/Ho_Chi_Minh')) + interval '1 month')::date
              else date_trunc('month', (l.created_at at time zone 'Asia/Ho_Chi_Minh'))::date end as from_month,
         row_number() over (partition by l.entity_id order by l.created_at) as rn
    from public.activity_logs l
   where l.entity_type = 'employees'
     and l.old_value->>'department_id' is not null
     and l.new_value->>'department_id' is not null
     and l.old_value->>'department_id' <> l.new_value->>'department_id'
     and exists (select 1 from public.employees e where e.id = l.entity_id)
     and exists (select 1 from public.departments d where d.id = (l.new_value->>'department_id')::uuid)
     and exists (select 1 from public.departments d where d.id = (l.old_value->>'department_id')::uuid)
)
insert into public.employee_dept_history (employee_id, department_id, from_month, note)
select emp, old_dept, date '2000-01-01', 'Khởi tạo (dựng lại từ nhật ký)' from moves where rn = 1
union all
select emp, new_dept, from_month, 'Dựng lại từ nhật ký' from moves
on conflict (employee_id, from_month) do update set department_id = excluded.department_id, note = excluded.note;

-- (b) Nguyễn Việt Cường: user xác nhận TCHC đến hết 31/5/2026, Trạm KT-SC từ T6/2026
--     (nhật ký ghi ngày đổi 06/7 → dựng (a) ra T7; sửa lại T6).
update public.employee_dept_history h
   set from_month = date '2026-06-01', note = 'Chuyển công tác từ T6/2026 (user xác nhận)'
 where h.from_month = date '2026-07-01'
   and h.employee_id in (select id from public.employees where ho_ten = 'Nguyễn Việt Cường')
   and not exists (select 1 from public.employee_dept_history x
                    where x.employee_id = h.employee_id and x.from_month = date '2026-06-01');

-- (c) Mọi NV còn lại: phòng hiện tại từ đầu
insert into public.employee_dept_history (employee_id, department_id, from_month, note)
select e.id, e.department_id, date '2000-01-01', 'Khởi tạo'
  from public.employees e
 where e.department_id is not null
   and not exists (select 1 from public.employee_dept_history h where h.employee_id = e.id)
on conflict (employee_id, from_month) do nothing;
