-- =====================================================================
-- 060 — Module 9 GĐ5: Cổng công khai Đảng bộ V75
-- Thiết kế: docs/dang-bo/GD5_GD6_CONG_CONG_KHAI_BAO_CAO.md
--   - party_public_posts : tin công khai (cấp ủy soạn → Đảng ủy duyệt đăng)
--   - party_public_feed / party_public_post : RPC đọc tin ĐÃ ĐĂNG — NGOẠI LỆ DUY NHẤT
--     cấp cho anon (người chưa đăng nhập). Chỉ trả cột công khai.
--   - bucket CÔNG KHAI party-public (chỉ ảnh, 5MB)
-- Nội dung là văn bản thuần (client hiển thị như text, không render HTML).
-- =====================================================================

create table if not exists public.party_public_posts (
  id               uuid primary key default gen_random_uuid(),
  category         text not null check (category in ('tin-hoat-dong','hoc-tap-lam-theo-bac','guong-dien-hinh','cong-tac-trien-khai')),
  title            text not null check (char_length(btrim(title)) between 1 and 300),
  summary          text check (summary is null or char_length(summary) <= 1000),
  content          text not null default '' check (char_length(content) <= 50000),
  cover_path       text check (cover_path is null or cover_path ~ '^covers/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  is_featured      boolean not null default false,
  status           text not null default 'draft' check (status in ('draft','pending','published','rejected','hidden')),
  review_note      text check (review_note is null or char_length(review_note) <= 1000),
  branch_id        uuid references public.party_branches(id),
  secret_ack       boolean not null check (secret_ack),
  author_id        uuid references public.users(id) on delete set null,
  author_name      text,
  approved_by      uuid references public.users(id) on delete set null,
  approved_by_name text,
  published_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create index if not exists idx_party_public_pub on public.party_public_posts (category, published_at desc)
  where status = 'published' and deleted_at is null;

revoke all on table public.party_public_posts from anon, authenticated;

/** Người được soạn tin: cấp ủy chi bộ hoặc Đảng ủy. */
create or replace function public.party_can_write_public()
returns boolean language sql stable security definer set search_path = public
as $$ select public.party_is_dang_uy() or public.party_has_role('chi_uy') $$;

create or replace function public.party_public_posts_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_du boolean := public.party_is_dang_uy(); v_name text;
begin
  select coalesce(e.ho_ten, u.cccd) into v_name
  from public.users u left join public.employees e on e.id = u.employee_id where u.id = auth.uid();

  if tg_op = 'INSERT' then
    new.author_id := auth.uid(); new.author_name := v_name; new.created_at := now(); new.deleted_at := null;
    new.approved_by := null; new.approved_by_name := null; new.published_at := null;
    if new.branch_id is null and not v_du then
      select r.branch_id into new.branch_id from public.party_roles r
      where r.user_id = auth.uid() and r.deleted_at is null and r.role = 'chi_uy' limit 1;
    end if;
  else
    new.author_id := old.author_id; new.author_name := old.author_name; new.created_at := old.created_at;
    if not v_du and old.status in ('published', 'hidden') then
      raise exception 'Tin đã đăng — chỉ Đảng ủy V75 được sửa hoặc gỡ' using errcode = '42501';
    end if;
  end if;

  if not v_du then
    if new.status not in ('draft', 'pending') then
      raise exception 'Chỉ Đảng ủy V75 được duyệt đăng / trả lại / gỡ tin' using errcode = '42501';
    end if;
    new.is_featured := coalesce(old.is_featured, false) and tg_op = 'UPDATE';
    new.review_note := case when tg_op = 'UPDATE' then old.review_note else null end;
  end if;

  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    new.approved_by := auth.uid(); new.approved_by_name := v_name;
    new.published_at := coalesce(new.published_at, now());
  end if;
  new.title := btrim(new.title);
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_party_public_posts_guard on public.party_public_posts;
create trigger trg_party_public_posts_guard before insert or update on public.party_public_posts
  for each row execute function public.party_public_posts_guard();

alter table public.party_public_posts enable row level security;
grant select, insert, update on table public.party_public_posts to authenticated;

drop policy if exists party_public_read on public.party_public_posts;
create policy party_public_read on public.party_public_posts for select to authenticated
  using (deleted_at is null and (public.party_can_admin() or author_id = auth.uid()));
drop policy if exists party_public_ins on public.party_public_posts;
create policy party_public_ins on public.party_public_posts for insert to authenticated
  with check (deleted_at is null and public.party_can_write_public());
drop policy if exists party_public_upd on public.party_public_posts;
create policy party_public_upd on public.party_public_posts for update to authenticated
  using (deleted_at is null and (public.party_is_dang_uy() or (author_id = auth.uid() and public.party_can_write_public())))
  with check (deleted_at is null and (public.party_is_dang_uy() or (author_id = auth.uid() and public.party_can_write_public())));

create or replace function public.party_public_post_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v public.party_public_posts;
begin
  select * into v from public.party_public_posts where id = p_id and deleted_at is null;
  if v.id is null then raise exception 'Không tìm thấy tin'; end if;
  if not (public.party_is_dang_uy() or (v.author_id = auth.uid() and v.status in ('draft', 'pending', 'rejected'))) then
    raise exception 'Không có quyền xoá tin này' using errcode = '42501';
  end if;
  update public.party_public_posts set deleted_at = now() where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- RPC công khai (anon + authenticated) — chỉ tin đã đăng, chỉ cột công khai
-- ---------------------------------------------------------------------
create or replace function public.party_public_feed(p_category text default null, p_limit integer default 12, p_offset integer default 0)
returns table (id uuid, category text, title text, summary text, cover_path text, is_featured boolean, published_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.id, p.category, p.title, p.summary, p.cover_path, p.is_featured, p.published_at
  from public.party_public_posts p
  where p.status = 'published' and p.deleted_at is null
    and (p_category is null or p.category = p_category)
  order by p.published_at desc
  limit least(greatest(coalesce(p_limit, 12), 1), 50) offset greatest(coalesce(p_offset, 0), 0)
$$;

create or replace function public.party_public_post(p_id uuid)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('id', p.id, 'category', p.category, 'title', p.title, 'summary', p.summary,
                            'content', p.content, 'cover_path', p.cover_path, 'published_at', p.published_at,
                            'branch_name', b.name)
  from public.party_public_posts p left join public.party_branches b on b.id = p.branch_id
  where p.id = p_id and p.status = 'published' and p.deleted_at is null
$$;

-- ---------------------------------------------------------------------
-- Storage: bucket CÔNG KHAI cho ảnh bìa
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('party-public', 'party-public', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists party_public_obj_insert on storage.objects;
create policy party_public_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'party-public' and public.party_can_write_public()
              and name ~ '^covers/[0-9a-f-]{36}\.(jpg|png|webp)$');
drop policy if exists party_public_obj_delete on storage.objects;
create policy party_public_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'party-public' and public.party_is_dang_uy());

-- Audit + quyền
drop trigger if exists trg_audit_party_public_posts_ins on public.party_public_posts;
create trigger trg_audit_party_public_posts_ins after insert on public.party_public_posts
  for each row execute function public.audit_row();
drop trigger if exists trg_audit_party_public_posts_upd on public.party_public_posts;
create trigger trg_audit_party_public_posts_upd after update on public.party_public_posts
  for each row when (old.* is distinct from new.*) execute function public.audit_row();

revoke all on function public.party_can_write_public() from public, anon;
grant execute on function public.party_can_write_public() to authenticated;
revoke all on function public.party_public_post_delete(uuid) from public, anon;
grant execute on function public.party_public_post_delete(uuid) to authenticated;
revoke all on function public.party_public_posts_guard() from public, anon, authenticated;
-- NGOẠI LỆ: đọc tin đã đăng cho người chưa đăng nhập
revoke all on function public.party_public_feed(text, integer, integer) from public;
grant execute on function public.party_public_feed(text, integer, integer) to anon, authenticated;
revoke all on function public.party_public_post(uuid) from public;
grant execute on function public.party_public_post(uuid) to anon, authenticated;
