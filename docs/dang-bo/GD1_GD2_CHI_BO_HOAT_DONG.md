# Module 9 · GĐ1 (nền) + GĐ2 — Chi bộ, Đảng viên, Vai trò · Tab 1 "Hoạt động & Thông tin"

> Ngày 2026-11-23. Người dùng yêu cầu "triển khai luôn giai đoạn 2". GĐ2 cần dữ liệu nền của GĐ1 nên làm gộp.
> Migration: **054_party_foundation**, **055_party_announcements**, **056_party_branches_admin_view**, **057_party_roles_list** — ✓ ĐÃ ÁP lên DB (2026-11-23), chạy thử rollback trước: 054+055 đạt 50+ mục, 056 đạt 9/9, 057 đạt 2/2.
> Giao diện: code xong, build OK, **chưa deploy**.

## 0. Điều chỉnh theo xác nhận của người dùng (2026-11-23, mig 056)

- Chi bộ thật: **Chi bộ Phòng Tổ chức Hành chính Kế toán** (`TCHCKT`, thí điểm), **Chi bộ Kế hoạch Điều vận** (`KHDV`), **Chi bộ Trạm Bảo dưỡng Dịch vụ** (`TBDDV`). Hai chi bộ sau tạo sẵn, để trống. (Thay cho "Chi bộ Văn phòng" ở bản đầu.)
- Cấp ủy Chi bộ TCHC-KT đã gán trên DB (không ghi tên vào migration vì repo công khai): Bí thư, Phó Bí thư (cả hai đã là đảng viên của chi bộ), Đảng ủy viên (mới gán vai trò cấp ủy của chi bộ, **chưa** là đảng viên chi bộ này vì thuộc phòng KHKD; chưa cấp vai trò Đảng ủy V75 — chờ xác nhận).
- `party_roles.position`: bi_thu / pho_bi_thu / chi_uy_vien / dang_uy_vien.
- **Admin kỹ thuật ĐƯỢC XEM** bài nộp + file (hàm `party_can_view`), nhưng không đăng/sửa/duyệt.
- **Cấp Bộ KHÔNG xem** dữ liệu: bỏ quyền đọc chi bộ của `cap_bo`; menu bỏ mục "Báo cáo cấp Bộ", thay bằng "Báo cáo định kỳ" (GĐ6 xuất file).
- Bản tin khối Đảng (`news_posts.category='dang'`) sẽ chuyển sang Cổng công khai ở GĐ5.

## 1. Phân quyền

| Vai trò | Lưu ở đâu | Quyền chính (GĐ2) |
|---|---|---|
| `dang_vien` | Có dòng `party_members` đang hoạt động | Xem thông báo đã đăng của chi bộ mình, làm bài trắc nghiệm/tự luận, nộp file, xem trạng thái của mình |
| `chi_uy` | `party_roles(role='chi_uy', branch_id)` | Đăng/sửa/đóng thông báo của chi bộ mình, soạn câu hỏi, xem bài nộp của chi bộ mình (duyệt ở GĐ3) |
| `dang_uy_v75` | `party_roles(role='dang_uy_v75', branch_id NULL)` | Như chi ủy, trên mọi chi bộ; quản lý chi bộ, đảng viên, vai trò |
| `cap_bo` | `party_roles(role='cap_bo')` | **Không xem gì** (người dùng xác nhận 2026-11-23) |
| admin | `users.role='admin_he_thong'` | Quản lý chi bộ, đảng viên, vai trò; **xem** mọi thông báo, bài nộp, file (mig 056). Không đăng/duyệt |

Hàm SQL (security definer, không cấp cho anon): `party_is_admin()`, `party_has_role(role, branch)`, `party_my_member_id()`, `party_my_branch_id()`, `party_can_manage(branch)` (= chi ủy của chi bộ đó hoặc đảng ủy), `party_can_read_branch(branch)` (= quản lý được, hoặc là đảng viên chi bộ đó).

## 2. Bảng

**054 – nền:** `party_branches` (seed duy nhất: **Chi bộ Văn phòng**, mã `VP`; các chi bộ khác thêm trên giao diện), `party_members` (user_id duy nhất, mã đảng viên, chi bộ, chính thức/dự bị, ngày vào Đảng, xoá mềm), `party_roles`. RPC `party_user_directory()` (tìm tài khoản để thêm đảng viên, chỉ admin/đảng ủy), `party_my_context()` (vai trò + hồ sơ đảng viên của người đang đăng nhập).

**055 – Tab 1:**
- `party_announcements`: chi bộ, loại (thông báo/nghị quyết/chuyên đề/hoạt động), tiêu đề, nội dung (văn bản thuần), hạn chót, **chế độ Bước 1** (`none` / `quiz` / `external_url`), link ngoài (chỉ `https://`), **bật/tắt Bước 2 nộp file**, trạng thái nháp/đã đăng/đã đóng, `secret_ack` bắt buộc.
- `party_quiz_questions`: trắc nghiệm 1 đáp án (`single`) hoặc tự luận (`essay`). **Cột đáp án đúng `correct_index` bị chặn đọc** (chỉ cấp SELECT theo cột không chứa đáp án). Chi ủy lưu/sửa đề qua RPC `party_quiz_save`, đọc đề có đáp án qua `party_quiz_for_edit`.
- `party_submissions`: một bài cho mỗi đảng viên và mỗi thông báo. **Chỉ ghi qua RPC** `party_submit`: **máy chủ chấm điểm trắc nghiệm**, lưu tự luận, đánh dấu "đã thực hiện link ngoài", đánh dấu nộp muộn; trạng thái `pending` (chờ kiểm tra). Bài đã `approved` thì khoá. Các cột duyệt (`reviewer_note`, `reviewed_by`…) dùng ở GĐ3.
- `party_submission_files` + bucket riêng tư **`party-submissions`** (10MB; pdf/docx/jpg/png). Đường dẫn `<announcement>/<member>/<uuid>.<ext>`. Storage chỉ cho đảng viên tải lên đúng thư mục của mình, vào thông báo đang mở và có bật nộp file. Sau đó gọi RPC `party_file_add` (kiểm tra file có thật, bắt buộc xác nhận không chứa bí mật nhà nước). Xoá bằng `party_file_remove` khi bài chưa Đạt.
- `party_file_access_logs`: nhật ký xem/tải file, ghi qua `party_file_open` (kiểm quyền rồi trả đường dẫn; client tạo signed URL 60 giây).
- Audit `activity_logs` (trigger `audit_row`) cho announcements, submissions, files, members, roles.

Mọi bảng: bật RLS, REVOKE anon. Bài nộp và file ghi qua RPC, không cấp INSERT/UPDATE trực tiếp.

## 3. Giao diện (site /dangbo)

- `PartyContext`: nạp `party_my_context()` để lọc menu và hiện nút chuyển hệ thống (chỉ đảng viên, cấp ủy, admin; dữ liệu nạp xong mới quyết định).
- **/noi-bo/chi-bo/hoat-dong (Tab 1):** chọn chi bộ (nếu quản lý nhiều chi bộ), danh sách thông báo mới nhất trước. Mỗi thẻ:
  - **Bước 1**: nút "Làm bài" (trắc nghiệm + tự luận, nộp xong biết điểm ngay) hoặc nút mở link ngoài kèm ô "Tôi đã hoàn thành".
  - **Bước 2**: kéo-thả/chọn file, cảnh báo BMNN, ô xác nhận, danh sách file đã nộp (xem/xoá).
  - Trạng thái cá nhân: Chưa nộp / Chờ kiểm tra / Đạt / Yêu cầu bổ sung (+ nhận xét).
- **Cấp ủy:** nút "+ Đăng Thông báo / Hoạt động mới": tiêu đề, loại, nội dung, hạn chót, bật/tắt Bước 1 (soạn đề hoặc nhập link), bật/tắt Bước 2, lưu nháp/đăng; sửa, đóng, xoá (xoá mềm).
- **/noi-bo/quan-tri** (admin + đảng ủy): chi bộ, đảng viên (chọn từ tài khoản V75), vai trò cấp ủy.

## 4. Ngoài phạm vi (làm sau)

Thông báo đẩy (push) khi có thông báo mới (cần sửa Edge Function `send-push`), Tab 2 kiểm tra và duyệt (GĐ3), watermark (GĐ3), tài khoản thử cho 5 vai trò (chạy script cục bộ khi cần).
