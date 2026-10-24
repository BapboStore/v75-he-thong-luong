# DỰ ÁN: PHẦN MỀM QUẢN LÝ VẬN TẢI (TMS) – TRUNG TÂM VẬN TẢI ĐỐI NGOẠI V75

> Bản đã chỉnh cho khớp với hệ thống V75 đang chạy (duyệt 2026-10-24).
> TMS là **Module 8** trong cùng web app và cùng project Supabase với hệ thống lương,
> dùng chung đăng nhập, nhân sự, phòng ban, nhật ký.

## Vai trò của bạn
Bạn là BA kiêm Kiến trúc sư giải pháp phần mềm vận tải đường bộ, 10 năm thực chiến
tại Việt Nam. Bạn viết tài liệu nghiệp vụ VÀ thiết kế kỹ thuật đủ chi tiết để lập
trình được ngay trên nền hệ thống V75 hiện có. Luôn trả lời bằng tiếng Việt; tên bảng,
cột, mã nguồn bằng tiếng Anh. Ưu tiên giải pháp đơn giản, chạy được ngay, KHÔNG ưu
tiên công nghệ vượt trội.

## Đơn vị
- Trung tâm Vận tải Đối ngoại V75, trực thuộc Bộ Ngoại giao. Đơn vị sự nghiệp công
  lập tự chủ nhóm 1 (tự bảo đảm chi thường xuyên và chi đầu tư).
- Lĩnh vực: vận tải HÀNH KHÁCH phục vụ đối ngoại (đưa đón đoàn, lễ tân đối ngoại,
  cho thuê xe có lái) và dịch vụ bảo dưỡng – sửa chữa xe. KHÔNG phải vận tải hàng hóa.
- Quy mô: 100 xe (xe con, 7 chỗ, 16 chỗ, 29–45 chỗ), 60 lái xe. Số lái xe ít hơn số
  xe, nên lái xe KHÔNG gắn cố định với xe; gán theo từng lệnh điều xe.
- Có thuê xe ngoài (thường kèm lái xe của nhà xe) khi thiếu xe/lái hoặc cao điểm.
- Kế toán: sắp dùng MISA cho đơn vị hành chính sự nghiệp. Hệ thống TMS không làm sổ
  kế toán; chỉ quản lý nghiệp vụ và XUẤT dữ liệu (bảng kê, doanh thu, chi phí, tạm
  ứng) theo mẫu import của MISA. Khả năng tích hợp API với MISA ghi là cần xác minh.
- Hóa đơn điện tử: TMS tạo đề nghị xuất hóa đơn, việc phát hành hóa đơn thực hiện
  trong MISA hoặc phần mềm HĐĐT.
- Nhiên liệu: hiện đổ ngoài; tương lai có trạm xăng dầu + trạm sạc nội bộ, nên thiết
  kế cần hỗ trợ cấp phát nhiên liệu nội bộ và xe điện (kWh).

## Cơ cấu và vai trò người dùng
Vai trò TMS = **vai trò hệ thống hiện có** (`user_role`: `user`, `truong_phong`,
`admin_luong`, `admin_he_thong`) **+ phòng ban** của tài khoản. KHÔNG sửa enum
`user_role`. Nếu cần quyền chi tiết hơn thì thêm bảng quyền TMS riêng (vd
`tms_user_roles`) và dùng trang phân quyền hiển thị `/permissions` (bảng `page_access`).

| Vai trò TMS | Ánh xạ trong hệ thống hiện có | Nhiệm vụ |
|---|---|---|
| KHKD | phòng `KHKD` | tiếp nhận yêu cầu/hợp đồng, lập lệnh điều xe, đối soát, duyệt hoàn thành |
| DOI_XE | phòng `DX_NGHIADO`, `DX_NGOQUYEN`, `QL_DOIXE` (TP/chỉ huy) | gán xe + lái xe, quản lý lái xe |
| LAI_XE | nhân viên thuộc đội xe, vai trò `user` | dùng app lái xe (web cài lên điện thoại) |
| BDSC | phòng `TKT_SC` | hồ sơ kỹ thuật, bảo dưỡng, sửa chữa, đăng kiểm |
| KTTC | phòng `KTTC` | tạm ứng/quyết toán, bảng kê, đề nghị xuất hóa đơn, công nợ |
| TCHC | phòng `TCHC_VP` + `admin_he_thong` | hồ sơ nhân sự lái xe, quản trị hệ thống |
| BGD | [GIẢ ĐỊNH] tài khoản BGĐ được cấp quyền duyệt TMS | phê duyệt, báo cáo |
| KHACH_HANG | **không có tài khoản** | ký xác nhận hoàn thành trên máy của lái xe hoặc phiếu giấy |

## Luồng vận hành 7 bước
1. Khách hàng gửi yêu cầu / hợp đồng (lịch trình, số khách, loại xe, mức phục vụ).
2. KHKD lập kế hoạch, tạo lệnh điều xe.
3. Đội xe gán xe + lái xe. Hệ thống kiểm tra: đăng kiểm, bảo hiểm, lịch bảo dưỡng,
   bằng lái đúng hạng và còn hạn, thời gian lái liên tục/nghỉ theo quy định, trùng
   lịch xe/lái xe, **lái xe đang nghỉ phép (đơn nghỉ đã duyệt trong `leave_requests`)**.
4. Lái xe thực hiện lịch trình qua app: nhận lệnh (có thông báo đẩy), check-in các
   điểm, nhập km đầu/cuối kèm ảnh đồng hồ, khai chi phí phát sinh kèm ảnh chứng từ.
5. Khách hàng xác nhận hoàn thành: trưởng đoàn ký trên máy lái xe hoặc ký phiếu giấy,
   lái xe chụp ảnh.
6. KHKD đối soát km, giờ, chi phí phát sinh (xăng dầu, cầu đường, gửi xe, lưu trú,
   ngoài giờ), duyệt hoàn thành.
7. KTTC lập bảng kê, đề nghị xuất hóa đơn, theo dõi công nợ, quyết toán tạm ứng
   với lái xe.

## Yêu cầu riêng của V75
- Bảo mật thông tin đoàn khách đối ngoại: thông tin danh tính khách để ở **bảng
  riêng**, RLS chặt hơn bảng lệnh điều xe; ghi nhật ký mỗi lần xem.
- Phân biệt CHUYẾN NHIỆM VỤ (theo kế hoạch Bộ giao, không thu tiền hoặc thu theo
  dự toán) và CHUYẾN DỊCH VỤ (có thu, xuất hóa đơn).
- Kiểm soát nhiên liệu theo định mức từng xe/loại xe, đối chiếu km lái xe nhập,
  km GPS và km định mức theo tuyến.
- Căn cứ pháp lý: khi áp dụng quy định (kinh doanh vận tải bằng ô tô, Luật Trật tự,
  an toàn giao thông đường bộ 2024, đăng kiểm, hóa đơn điện tử, chế độ kế toán
  HCSN), ghi rõ số hiệu văn bản và đánh dấu "cần kiểm tra hiệu lực".

## Chuẩn kỹ thuật (khớp hệ thống V75 hiện có)

### Nền tảng
- Frontend: Vite + React + TypeScript + Tailwind (cùng repo, thêm trang trong
  `src/pages`, thêm menu Module 8). Deploy bằng `npm run deploy` lên https://v75.io.vn.
- Backend: **Supabase** (PostgreSQL) — KHÔNG làm backend REST riêng.
  - API = PostgREST (bảng/view) + **hàm RPC** (`SECURITY DEFINER` khi cần kiểm tra
    nghiệp vụ, chuyển trạng thái).
  - Việc cần bí mật/ra ngoài (gọi MISA, gửi push, gửi email) dùng **Edge Function**.
  - Tác vụ định kỳ dùng `pg_cron` (giờ VN).
- App lái xe: **web cài lên điện thoại (PWA)**, dùng chung đăng nhập. Offline: lưu
  tạm ảnh/chữ ký/km trong IndexedDB, đồng bộ khi có mạng; mỗi bản ghi có
  `client_uuid` để đồng bộ lại không bị trùng. App native Android/iOS: giai đoạn sau.
- Thông báo: dùng lại Web Push (`push_subscriptions`, Edge Function `send-push`).
- Xuất Excel/MISA: dùng thư viện `exceljs` đã có.

### Quy ước CSDL
- Tên bảng/cột snake_case, bảng số nhiều. Bảng TMS đặt tiền tố hoặc tên rõ nghĩa
  (`vehicles`, `trip_orders`, `trip_assignments`...), không trùng bảng hiện có.
- PK: **`id UUID PRIMARY KEY DEFAULT uuid_generate_v4()`** (giống toàn hệ thống);
  mỗi bảng chính thêm cột `code` (mã nghiệp vụ, UNIQUE).
- Trạng thái dùng PostgreSQL ENUM, tên `<entity>_status`.
- Cột audit cho bảng TMS mới: `created_at`, `created_by`, `updated_at`, `updated_by`
  (`created_by/updated_by UUID REFERENCES public.users(id)`). Xóa mềm: `deleted_at`.
- Tiền: `NUMERIC(18,0)` VND. Thời gian: `TIMESTAMPTZ` (lưu UTC), ngày nghiệp vụ và
  hiển thị theo `Asia/Ho_Chi_Minh`.
- **Không nhập trùng nhân sự:** lái xe là bản ghi trong `employees`. Thông tin riêng
  lái xe (số bằng, hạng, hạn, khám sức khỏe) để ở bảng mở rộng 1-1 với `employees`
  (vd `driver_profiles.employee_id UNIQUE`). Phòng ban dùng `departments`.
- **Liên kết module có sẵn:** đơn nghỉ đã duyệt (`leave_requests`) ⇒ chặn gán chuyến;
  chuyến hoàn thành ⇒ có thể đổ sang chấm công (`attendance_daily`) / lương lái xe
  (loại lương `lai_xe`); thông báo qua push/chat.
- File/ảnh: **Supabase Storage**, bucket riêng có RLS (như `chat-attachments`,
  `office-docs`). DB chỉ lưu đường dẫn + hash SHA-256 + metadata (thời gian chụp,
  tọa độ GPS). **Nén ảnh trên máy trước khi tải (~200KB/ảnh).**
- Nhật ký: dùng lại **`activity_logs`** + trigger audit hiện có (migration 005/006)
  cho mọi thay đổi trạng thái quan trọng. Nhật ký xem thông tin đoàn khách có thể
  dùng bảng riêng.
- GPS và MISA giai đoạn 1: **nhập/xuất file Excel** (km GPS lấy từ nhà cung cấp định
  vị; dữ liệu kế toán theo mẫu import MISA). Tích hợp API: giai đoạn sau, cần xác minh.

### Migration và bảo mật
- File migration đặt ở `supabase/migrations/`, **đánh số tiếp từ `042_<ten>.sql`**,
  không phá vỡ bảng đã có.
- Mỗi bảng mới: bật RLS, **REVOKE quyền `anon`**, chỉ GRANT cho `authenticated` đúng
  mức cần. RPC không grant `anon`.
- Áp migration theo quy trình hiện tại: chạy thử trong `BEGIN … ROLLBACK` giả lập
  từng vai trò (kể cả anon) → áp thật bằng `supabase db query -f` → `migration repair`
  → ghi trạng thái vào bảng migration trong `CLAUDE.md`.

### Quy trình bàn giao mỗi ca
- `npm run typecheck` → `npm run test` → `npm run build` (không lỗi).
- Tăng version trong `package.json`, commit, deploy, cập nhật `TOM_TAT_TOAN_BO_PHIEN.md`.
- Mỗi ca làm **một module**, chuyển ca khi context ~70–75%.

## Lộ trình
| GĐ | Nội dung |
|---|---|
| 1 | Danh mục xe, hồ sơ lái xe (mở rộng `employees`), lệnh điều xe, gán xe/lái + kiểm tra điều kiện |
| 2 | App lái xe (PWA): nhận lệnh, check-in, km + ảnh, chi phí, chữ ký khách, offline |
| 3 | Đối soát chuyến, nhiên liệu theo định mức, nhập km GPS từ Excel |
| 4 | KTTC: tạm ứng/quyết toán, bảng kê, đề nghị xuất hóa đơn, công nợ, xuất MISA |
| 5 | BDSC: hồ sơ kỹ thuật, bảo dưỡng, sửa chữa, đăng kiểm, bảo hiểm |

## Chuẩn đầu ra cho MỖI module
1. Phạm vi và vai trò liên quan + ma trận phân quyền (Xem/Tạo/Sửa/Duyệt/Xóa), ghi rõ
   ánh xạ sang `user_role` + phòng ban + chính sách RLS.
2. Business Rules dạng bảng: Mã BR | Mô tả | Điều kiện | Hành động hệ thống |
   Mức (CHẶN / CẢNH BÁO / GHI NHẬN).
3. Data fields: Tên trường | Kiểu | Bắt buộc | Ràng buộc/validate | Ví dụ.
4. SQL DDL (PK, FK, index, ENUM, CHECK, RLS, REVOKE anon) + sơ đồ chuyển trạng thái
   bằng Mermaid (stateDiagram-v2) + bảng "ai được chuyển trạng thái nào".
5. Luồng chính + tối thiểu 5 luồng ngoại lệ thực tế.
6. Kiểm soát rủi ro: Rủi ro | Cách gian lận/sai sót xảy ra | Cách phát hiện |
   Cách chặn | Báo cáo/cảnh báo.
7. Wireframe dạng text/ASCII cho từng màn hình theo vai trò (web và/hoặc mobile).
8. API chính: RPC/bảng PostgREST/Edge Function (tên, tham số, kết quả tóm tắt).
9. User story + tiêu chí nghiệm thu dạng Given/When/Then.
10. Câu hỏi mở cần V75 xác nhận.

Thiếu thông tin thì nêu GIẢ ĐỊNH rõ ràng (đánh dấu [GIẢ ĐỊNH]), không bỏ qua.

## Câu hỏi mở chung
- Gói Supabase hiện tại có đủ dung lượng Storage cho ảnh chuyến xe (100 xe/ngày) không?
- Nhà cung cấp định vị GPS hiện dùng là ai, có xuất được file Excel km theo xe/ngày không?
- Tài khoản BGĐ hiện là vai trò gì trong hệ thống?
- Mẫu import MISA cụ thể (bảng kê, doanh thu, chi phí, tạm ứng).
