-- =====================================================================
-- 051 — TMS GĐ2B (phần 1): thêm giá trị ENUM cho cảnh báo sửa chữa
-- Tách riêng vì giá trị ENUM mới không dùng được trong cùng giao dịch với 052.
-- =====================================================================
alter type public.tms_alert_type add value if not exists 'repair';
