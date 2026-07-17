-- =====================================================================
-- 022 — Bản tin: phân loại theo 3 khối Chính quyền / Đảng / Công đoàn
-- (v0.24) — bài cũ mặc định thuộc khối Chính quyền.
-- =====================================================================

alter table public.news_posts
  add column if not exists category text not null default 'chinh_quyen'
  check (category in ('chinh_quyen', 'dang', 'cong_doan'));

create index if not exists news_posts_category on public.news_posts(category, created_at desc);
