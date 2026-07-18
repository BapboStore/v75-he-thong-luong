-- =====================================================================
-- 025 — Web Push: bảng đăng ký thông báo đẩy (v0.27)
-- =====================================================================
-- Mỗi thiết bị bật thông báo = 1 dòng (endpoint duy nhất). Edge Function
-- send-push (service_role) đọc bảng này để gửi; client chỉ CRUD dòng
-- của chính mình. Sự kiện gửi: tin nhắn chat, ghim mới, bản tin mới,
-- đơn nghỉ phép (theo chốt 2026-07-18 — KHÔNG gồm lương duyệt).
-- =====================================================================

create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions(user_id);

revoke all on table public.push_subscriptions from anon;

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subs_all on public.push_subscriptions;
create policy push_subs_all on public.push_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
