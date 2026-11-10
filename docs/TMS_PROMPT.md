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
- **Không nhập trùng nhân sự:** bảng `drivers` chứa cả lái xe V75 và lái xe nhà xe;
  mỗi dòng có đúng một trong hai: `employee_id UUID UNIQUE` (lái V75 — hồ sơ cá nhân
  lấy từ `employees`) hoặc `vendor_id` (lái nhà xe), ràng buộc bằng CHECK. Thông tin
  riêng (số bằng, hạng, hạn, khám sức khỏe) để ở `drivers`. Đội gốc của lái V75 =
  phòng hiện tại trong `employees` (lịch sử: `employee_dept_history`).
- **Đội xe = `departments`** (đánh dấu bằng cờ, vd `is_fleet_team`), không tạo bảng
  đội mới.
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
- File migration đặt ở `supabase/migrations/`, **đánh số tiếp từ `053_<ten>.sql`** (049–050 = diễn biến lương + chi thưởng, v0.47) (042–043 = GĐ1, 044–045 = GĐ2A, 046 = GĐ3, 047–048 = GĐ4, 051–052 = GĐ2B),
  không phá vỡ bảng đã có.
- Mỗi bảng mới: bật RLS, **REVOKE quyền `anon`**, chỉ GRANT cho `authenticated` đúng
  mức cần. RPC không grant `anon`.
- Áp migration theo quy trình hiện tại: chạy thử trong `BEGIN … ROLLBACK` giả lập
  từng vai trò (kể cả anon) → áp thật bằng `supabase db query -f` → `migration repair`
  → ghi trạng thái vào bảng migration trong `CLAUDE.md`.

### Quy trình bàn giao mỗi ca
- `npm run typecheck` → `npm run test` → `npm run build` (không lỗi).
- Tăng version trong `package.json`, commit, deploy, cập nhật `TOM_TAT_TOAN_BO_PHIEN.md`.
- Mỗi giai đoạn tách **ca thiết kế** và **ca làm** (xem "Quy trình làm mỗi giai đoạn"),
  chuyển ca khi context ~70–75%.

## Lộ trình (cập nhật 2026-10-24)
| Thứ tự | GĐ | Nội dung | MVP |
|---|---|---|---|
| 1 | GĐ1 | Danh mục nền | ✓ |
| 2 | GĐ2A | Giấy tờ xe, cảnh báo hạn, kế hoạch bảo dưỡng, trạng thái xe | ✓ |
| 3 | GĐ3 | Tiếp nhận yêu cầu & điều vận (bước 1–3) | ✓ |
| 4 | GĐ4 | App lái xe & xác nhận hoàn thành (bước 4–5) | ✓ |
| 5 | GĐ2B | Sửa chữa, báo giá, vật tư, chống khai khống sửa chữa | |
| 6 | GĐ5 | Đối soát, tạm ứng & quyết toán chuyến (bước 6) | |
| 7 | GĐ6 | Bảng kê, đề nghị xuất hóa đơn, công nợ, xuất MISA (bước 7) | |
| 8 | GĐ7 | Rà soát tổng thể + kế hoạch triển khai | |

MVP (GĐ1 + GĐ2A + GĐ3 + GĐ4) là bản chạy thật được đầu tiên.

## Quy trình làm mỗi giai đoạn
1. **Ca thiết kế:** đọc file này + các migration TMS đã áp (`supabase/migrations/042_…`
   trở đi) — KHÔNG cần người dùng dán DDL. Viết thiết kế đủ 10 mục "Chuẩn đầu ra" vào
   `docs/tms/GD<n>_<ten>.md` → người dùng duyệt.
2. **Ca làm:** viết migration → chạy thử `BEGIN … ROLLBACK` giả lập vai trò (kể cả anon)
   → áp thật → làm giao diện → typecheck/test/build → deploy → cập nhật
   `TOM_TAT_TOAN_BO_PHIEN.md` và bảng migration trong `CLAUDE.md`.
3. Dữ liệu mà giai đoạn sau cần phải được khai báo ngay từ giai đoạn trước (xem từng
   prompt), tránh sửa lại bảng.

## Prompt từng giai đoạn
Người dùng chỉ cần nói "Làm GĐ<n>" — Claude lấy prompt tương ứng dưới đây.

### GĐ1 – DANH MỤC NỀN
Đọc `docs/TMS_PROMPT.md`, áp dụng chuẩn trong đó. Thực hiện theo "Quy trình làm mỗi
giai đoạn".
Phạm vi:
- Khách hàng (cơ quan, đối tác); phân biệt khách thuộc Bộ/nhiệm vụ và khách dịch vụ.
- Hợp đồng/khung giá dịch vụ (theo chuyến, theo km, theo ngày, phụ phí ngoài giờ/ngày
  lễ) — **theo phiên bản có ngày hiệu lực** (như cấu hình mức lương HĐ 235), đổi giá
  không làm sai chuyến cũ.
- **Danh mục nhiệm vụ / dự toán Bộ giao** (GĐ3 phân loại chuyến, GĐ6 báo cáo).
- Tuyến/địa điểm thường đi + **trạm thu phí trên tuyến** (GĐ5 đối chiếu vé cầu đường).
- Loại xe, xe (của V75 và xe thuê ngoài) — có **dung tích bình (lít) / dung lượng pin
  (kWh)**, loại nhiên liệu (GĐ5 chặn đổ vượt bình, hỗ trợ xe điện).
- Nhà xe cho thuê.
- Lái xe: bảng `drivers` gồm lái V75 (`employee_id`, hồ sơ cá nhân lấy từ `employees`)
  và lái nhà xe (`vendor_id`) — CHECK đúng một trong hai.
- Hạng bằng lái: theo Luật TTATGT 2024 (B, C1, C, D1, D2, D, BE, C1E, CE, D1E, D2E,
  DE…) từ 01/01/2025, kèm **bảng quy đổi hạng cũ (B2, C, D, E, FC…) → hạng mới**; bằng cũ
  còn dùng đến khi hết hạn — đánh dấu "cần kiểm tra hiệu lực".
- Đơn vị/đội xe: **dùng `departments`** (cờ đánh dấu đội xe), không tạo bảng mới.
- Người dùng + vai trò + phân quyền: **đã có** (`users`, `user_role`, `page_access`) —
  chỉ thiết kế **ánh xạ vai trò TMS**, không thiết kế lại người dùng.
Lưu ý: một xe thuộc một đội; lái xe thuộc một đội (= phòng hiện tại), được **điều chéo
đội theo từng lần gán khi có duyệt** — không phải chuyển công tác. Đây là nền tảng;
các giai đoạn sau tham chiếu FK tới đây.

### GĐ2A – GIẤY TỜ XE, BẢO DƯỠNG, TRẠNG THÁI XE (Trạm BDSC)
Đọc `docs/TMS_PROMPT.md` + migration TMS đã áp. Thực hiện theo "Quy trình làm mỗi
giai đoạn".
Phạm vi: giấy tờ xe (đăng ký, đăng kiểm, bảo hiểm TNDS/vật chất, phù hiệu, thiết bị
giám sát hành trình) kèm ngày hết hạn; kế hoạch bảo dưỡng theo km và theo thời gian
(cấp bảo dưỡng); **bảng ghi số km (`odometer_readings`)** — GĐ4 (km lái xe nhập) và GĐ5
(km GPS) ghi tiếp vào; **định mức nhiên liệu theo xe** (chỉ khai báo — GĐ5 tính tiêu hao
thực tế); trạng thái xe.
Trạng thái xe tách hai lớp:
- Trạng thái kỹ thuật do BDSC đặt: sẵn sàng / bảo dưỡng / sửa chữa / chờ đăng kiểm /
  ngừng.
- "Đang chạy" **tự tính từ lệnh điều xe (GĐ3)**, không nhập tay.
Bắt buộc: cảnh báo trước hạn 30/15/7 ngày (job `pg_cron` hằng ngày, gửi push + email
Resend + hiện trên dashboard); CHẶN gán xe khi giấy tờ hết hạn hoặc quá hạn bảo dưỡng
(cung cấp hàm kiểm tra cho GĐ3 gọi).
Xe thuê ngoài: chỉ quản lý giấy tờ tối thiểu do nhà xe cung cấp.

### GĐ3 – TIẾP NHẬN YÊU CẦU & ĐIỀU VẬN (bước 1–3)
Đọc `docs/TMS_PROMPT.md` + migration TMS đã áp. Thực hiện theo "Quy trình làm mỗi
giai đoạn".
Phạm vi: phiếu yêu cầu/đơn đặt xe → kế hoạch → lệnh điều xe (một yêu cầu có thể cần
nhiều xe; một lệnh có nhiều điểm dừng) → gán xe + lái xe hoặc thuê xe ngoài. Phân loại
chuyến NHIỆM VỤ (gắn danh mục nhiệm vụ/dự toán) / DỊCH VỤ (gắn hợp đồng/khung giá).
Phân quyền xem thông tin đoàn khách (bảng riêng, RLS chặt, ghi nhật ký mỗi lần xem).
Kiểm tra khi gán:
- Trùng lịch xe/lái xe — **chặn ngay trong CSDL bằng exclusion constraint**
  (`tstzrange` + `btree_gist`), hai người gán cùng lúc cũng không lọt.
- **Lái xe đang nghỉ phép** (đơn đã duyệt trong `leave_requests`) → CHẶN.
- Hạng bằng phù hợp loại xe (dùng bảng quy đổi GĐ1), bằng còn hạn.
- Giờ lái liên tục và nghỉ ngơi theo **giờ kế hoạch** (Luật TTATGT 2024 Điều 64: ≤4h
  liên tục, ≤10h/ngày, ≤48h/tuần — cần kiểm tra hiệu lực); giờ thực tế để GĐ5 đối
  chiếu GPS.
- Giấy tờ/bảo dưỡng: gọi hàm kiểm tra của GĐ2A.
- Điều chéo đội: cần duyệt của đội gốc.
Xử lý: đổi xe/đổi lái giữa chừng, hủy, phát sinh thêm điểm, ghép chuyến.
Báo lệnh mới/đổi lệnh cho lái xe bằng Web Push đang có.
Màn hình lịch điều xe dạng timeline (xe × ngày) cho KHKD và Đội xe — tự vẽ bằng lưới
đơn giản, không thêm thư viện.

### GĐ4 – APP LÁI XE & XÁC NHẬN HOÀN THÀNH (bước 4–5)
Đọc `docs/TMS_PROMPT.md` + migration TMS đã áp. Thực hiện theo "Quy trình làm mỗi
giai đoạn".
Nền tảng: **web cài lên điện thoại (PWA)**, giao diện riêng cho lái xe trong cùng web.
Phạm vi: đăng nhập (tài khoản hiện có, giữ phiên lâu), danh sách lệnh, nhận/từ chối
lệnh, checklist xe trước chuyến, check-in điểm (GPS + giờ — tham khảo điểm danh GPS đã
làm ở migration 030/033), km đầu/cuối kèm ảnh đồng hồ (ghi vào `odometer_readings`),
khai chi phí kèm ảnh chứng từ, báo sự cố, ký xác nhận của trưởng đoàn trên app (canvas)
hoặc chụp phiếu giấy.
Bắt buộc:
- Chạy offline: lưu IndexedDB, mỗi bản ghi có `client_uuid`, đồng bộ khi có mạng.
  iPhone không đồng bộ ngầm được → hiện rõ "còn N mục chưa gửi".
- Ảnh chụp trực tiếp từ camera **mở ngay trong app (getUserMedia)**, không dùng ô chọn
  file (vẫn lọt ảnh thư viện). Gắn thời gian + tọa độ + hash SHA-256.
- Lưu **cả giờ trên máy lẫn giờ máy chủ nhận**; chênh lệch bất thường → gắn cờ.
- Nén ảnh ~200KB trước khi tải.
- Xử lý mất/thiếu xác nhận: quy trình bổ sung có thời hạn; mức phạt/khóa thanh toán
  chuyến là **tham số** (theo Quy chế chi tiêu nội bộ), việc khóa thực hiện ở GĐ5.
Thiết kế cho lái xe lớn tuổi: chữ lớn, nút to, ít thao tác.

### GĐ2B – SỬA CHỮA, VẬT TƯ, CHỐNG KHAI KHỐNG (Trạm BDSC)
Đọc `docs/TMS_PROMPT.md` + migration TMS đã áp. Thực hiện theo "Quy trình làm mỗi
giai đoạn".
Phạm vi: phiếu yêu cầu sửa chữa (có thể phát sinh từ báo sự cố GĐ4) → báo giá → duyệt →
thực hiện → nghiệm thu; vật tư/phụ tùng thay thế; cập nhật trạng thái kỹ thuật xe.
Chống khai khống: thay phụ tùng lặp lại bất thường (theo km/thời gian), lấy lại phụ
tùng cũ (ảnh bằng chứng), so sánh giá giữa các lần/nhà cung cấp.

### GĐ5 – ĐỐI SOÁT, TẠM ỨNG & QUYẾT TOÁN CHUYẾN (bước 6)
Đọc `docs/TMS_PROMPT.md` + migration TMS đã áp. Thực hiện theo "Quy trình làm mỗi
giai đoạn". **Cần người dùng cung cấp file Quy chế chi tiêu nội bộ** — chưa có thì
làm theo [GIẢ ĐỊNH].
Phạm vi: tạm ứng cho lái xe, chi phí phát sinh theo loại, đối soát km (lái xe nhập /
GPS nhập từ Excel / định mức tuyến), giờ lái thực tế, nhiên liệu theo định mức (đổ
ngoài; cấp phát nội bộ chỉ thiết kế bảng, chưa làm giao diện), duyệt nhiều cấp theo
ngưỡng tiền (tham số), chi phí thuê xe ngoài, quyết toán tạm ứng, khóa thanh toán
chuyến thiếu xác nhận (tham số từ GĐ4).
Trọng tâm chống gian lận:
- Hóa đơn xăng trùng; đổ vượt dung tích bình (dữ liệu GĐ1).
- Km khai khống.
- Vé cầu đường không khớp tuyến (trạm thu phí GĐ1 + nhập sao kê VETC/ePass từ Excel).
- Chứng từ trùng giữa các chuyến: so hash ảnh **và** số hóa đơn + MST người bán + số
  tiền + ngày (chụp lại cùng hóa đơn sẽ ra hash khác).
- Chi phí ngoài giờ không có xác nhận của khách.
Liên kết: chuyến đã đối soát → đổ sang chấm công (`attendance_daily`) / lương lái xe.
Câu hỏi mở: lương lái xe tính theo chuyến, theo km hay theo ngày công?
Bám Quy chế chi tiêu nội bộ để tham số hóa định mức, không hard-code.

### GĐ6 – BẢNG KÊ, ĐỀ NGHỊ XUẤT HÓA ĐƠN, CÔNG NỢ (bước 7)
Đọc `docs/TMS_PROMPT.md` + migration TMS đã áp. Thực hiện theo "Quy trình làm mỗi
giai đoạn". **Cần mẫu file import MISA thật** — chưa có thì làm theo [GIẢ ĐỊNH].
Phạm vi: bảng kê theo khách hàng/kỳ, đề nghị xuất hóa đơn (chỉ chuyến DỊCH VỤ), theo
dõi công nợ phải thu khách hàng và phải trả nhà xe thuê ngoài, xuất file import sang
MISA cho đơn vị HCSN (exceljs), khóa sổ kỳ — chuyến đã lên bảng kê không được sửa
(trigger chặn sửa, như cách khóa chấm công).
Chuyến NHIỆM VỤ: báo cáo chi phí theo nhiệm vụ/dự toán (danh mục GĐ1), không xuất hóa
đơn.

### GĐ7 – RÀ SOÁT TỔNG THỂ
Đọc `docs/TMS_PROMPT.md`, toàn bộ `docs/tms/` và mọi migration TMS đã áp.
Yêu cầu:
1. ERD tổng (Mermaid erDiagram).
2. Kiểm tra FK thiếu/sai, ENUM trùng nghĩa, trạng thái không nhất quán giữa module.
3. **Kiểm tra bảo mật:** mọi bảng/RPC/bucket TMS có RLS, anon bị chặn (chạy thử
   giả lập vai trò).
4. Bảng tổng hợp toàn bộ Business Rules.
5. Báo cáo/dashboard cho BGĐ (tỷ lệ sử dụng xe, chi phí/km, xe sắp hết hạn giấy tờ,
   công nợ) — **đặt vào `DashboardPage` hiện có**.
6. Chính sách lưu trữ/dọn ảnh để không vượt dung lượng Storage.
7. Kế hoạch triển khai: dữ liệu ban đầu cần nhập, thí điểm tại một đội xe (câu hỏi
   mở: Nghĩa Đô hay Ngô Quyền?), đào tạo.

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
- File Quy chế chi tiêu nội bộ của V75 (định mức, ngưỡng duyệt, mức phạt) — cần cho GĐ4–5.
- Lương lái xe tính theo chuyến, theo km hay theo ngày công?
- Thí điểm tại đội Nghĩa Đô hay Ngô Quyền?
