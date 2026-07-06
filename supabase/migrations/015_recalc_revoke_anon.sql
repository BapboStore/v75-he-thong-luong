-- =====================================================================
-- Migration 015 — Khoá recalc_tnvk_for_top_grade khỏi anon (phiên 21A)
-- =====================================================================
-- Supabase đặt DEFAULT PRIVILEGES cấp EXECUTE trực tiếp cho role `anon`
-- (và `authenticated`) trên mọi function mới trong schema public. Do đó
-- REVOKE ... FROM PUBLIC ở migration 014 KHÔNG gỡ được grant trực tiếp của
-- `anon` → anon vẫn gọi được recalc (một SECURITY DEFINER có UPDATE).
--
-- Fix: revoke đích danh anon + authenticated + PUBLIC; chỉ chừa service_role.
-- =====================================================================

REVOKE EXECUTE ON FUNCTION public.recalc_tnvk_for_top_grade() FROM anon, authenticated, PUBLIC;
GRANT  EXECUTE ON FUNCTION public.recalc_tnvk_for_top_grade() TO service_role;

-- VERIFY: anon gọi rpc/recalc_tnvk_for_top_grade → 42501 (permission denied).
