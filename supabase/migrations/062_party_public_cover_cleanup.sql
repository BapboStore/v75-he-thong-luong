-- =====================================================================
-- 062 — Module 9 (rà soát sau GĐ5): người tải ảnh bìa lên được tự xoá ảnh
-- của chính mình khi ảnh KHÔNG còn tin nào dùng (lưu tin lỗi / đã thay ảnh).
-- Lý do: bucket party-public là CÔNG KHAI — ảnh mồ côi vẫn xem được qua link.
-- Đảng ủy vẫn xoá được mọi ảnh (policy party_public_obj_delete ở mig 060).
-- =====================================================================
drop policy if exists party_public_obj_delete_own on storage.objects;
create policy party_public_obj_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'party-public'
         and owner_id = auth.uid()::text
         and not exists (select 1 from public.party_public_posts p where p.cover_path = name and p.deleted_at is null));

-- Storage API cần quyền SELECT trên object mới xoá được (cả policy xoá của Đảng ủy ở 060).
-- Người xem công khai đọc ảnh qua link public, không cần policy này.
drop policy if exists party_public_obj_read on storage.objects;
create policy party_public_obj_read on storage.objects for select to authenticated
  using (bucket_id = 'party-public' and public.party_can_write_public());
