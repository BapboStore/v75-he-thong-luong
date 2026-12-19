# V75 Hệ thống lương — Tóm tắt toàn bộ phiên làm việc

> **Cập nhật lần cuối: 2026-12-11** (**v0.51.0 LIVE**) — **Module 10 Tài sản & kiểm kê** (/tai-san/*, quét QR /ts, mig 064 đã áp, 16 bảng): sổ tài sản, nhập Excel, tem QR, biến động có duyệt, kiểm kê 5 bước + ký chốt, hao mòn/khấu hao TT 141/2025. DB chưa có tài sản nào, chưa cấp vai trò. Chờ kế toán xác nhận khấu hao hay hao mòn + ngưỡng nguyên giá. CHƯA commit git. Chi tiết: docs/tai-san/THIET_KE.md.
> Trước đó 2026-11-28 (v0.50.1 tại https://v75.io.vn + Cổng Đảng bộ https://v75.io.vn/dangbo/) — v0.50.0–0.50.1: Văn phòng › **Quy trình quy chế** (0.50.1: chế độ Sơ đồ mặc định, cây hiện 3 ngăn, nút Thêm văn bản mới) (/office/regulations, mig 063 đã áp: cây thư mục quy chế QĐ 3575, 3 ngăn 01/02/03, ban hành thay thế, bảng tổng hợp xuất Excel). Module 9 GĐ0–GĐ6 deploy 2026-11-23 (mig 054–062). **CHƯA commit git.** Chi tiết: docs/dang-bo/.
> Đọc TOÀN BỘ mục I + II trước khi bắt đầu ca mới. Không cần đọc phần lịch sử phiên cũ.

---

## I. THÔNG TIN HẠ TẦNG & TÀI KHOẢN

### Tài khoản (tất cả dùng manhcuong.forever@gmail.com + đăng nhập qua Google/Gmail)

| Dịch vụ | Tài khoản | Ghi chú |
|---|---|---|
| **Supabase** | manhcuong.forever@gmail.com | Login qua Google. Project: `V75-hethongluong` |
| **Nhân Hòa** | manhcuong.forever@gmail.com | https://customer.nhanhoa.com — NVMe Hosting HOST059058 + tên miền v75.io.vn. cPanel: https://gir04.nhanhoa.com:2083 (user trong CLAUDE.md) |
| **Netlify** (cũ) | manhcuong.forever@gmail.com | Site `luminous-marigold-a337b6` — bị chặn credit, dừng ở bản 11/10 |
| **Resend** | manhcuong.forever@gmail.com | Login qua Google. Dùng để gửi email cảnh báo nâng bậc |

### Hạ tầng kỹ thuật

| Hạng mục | Chi tiết |
|---|---|
| Folder dự án | `G:\Data\ClaudePro\V75-Hệ thống lương` |
| Frontend | Vite + React 18 + TypeScript + TailwindCSS + shadcn-style UI |
| Backend | Supabase project ref: `qvcqkciobetttltlqqjq` · region: ap-northeast-2 (Seoul) |
| DB password | xem `CLAUDE.md` (gitignored) — KHÔNG ghi mật khẩu vào file được commit |
| **Web chính** | **https://v75.io.vn** (NVMe Hosting Nhân Hòa, SSL Let's Encrypt tự gia hạn) — deploy `npm run build && npm run deploy` (FTPS, `.env.deploy` gitignored) |
| Netlify URL (cũ) | https://luminous-marigold-a337b6.netlify.app — bản 11/10, không deploy nữa |
| Git | Remote `origin` = github.com/BapboStore/v75-he-thong-luong (**CÔNG KHAI**; mật khẩu DB cũ còn trong lịch sử từ v0.4 — user quyết định không đổi/không private 2026-10-22). Local `main` ahead 50 / behind 2 so với origin — **CHƯA push**, khi push phải gộp 2 commit remote (không force) |
| Version live | **0.51.0** ✓ (2026-12-11 — Module 10 Tài sản). Trước đó 0.50.1, 0.49.0 tại https://v75.io.vn + /dangbo/ (2026-11-23 — Module 9 Cổng Đảng bộ GĐ0–GĐ6). Trước đó 0.48.2 (2026-11-19) — **MK tạm riêng**: admin-create-user/admin-reset-password sinh MK ngẫu nhiên XXXX-XXXX (hiện một lần, in phiếu cắt rời / sao chép), nút /users "Cấp MK tạm (TK còn MK chung)" cho các TK còn 8888V75 (mode legacy_default), bỏ hiển thị 8888V75 ở trang đăng nhập. · 0.48.1 (2026-11-19) — **VÁ BẢO MẬT KHẨN**: (1) chặn tự nâng quyền qua bảng users (mig 053); (2) đăng nhập kiểm MK phía máy chủ qua auth-lockout action=login, email Auth ngẫu nhiên (81 tài khoản đã đổi), bỏ increment công khai; (3) tắt sourcemap production (đã xoá .map trên hosting); (4) backup tự động hằng ngày — docs/BACKUP.md. · 0.48.0 (2026-11-10, ca 32) — **TMS GĐ2B Sửa chữa, báo giá, phụ tùng & kho, chống khai khống** (mig 051–052): /tms/repairs (phiếu sửa chữa/bảo dưỡng: yêu cầu → tiếp nhận → báo giá so sánh → duyệt theo ngưỡng cộng dồn → sửa → Đội xe nhận xe; cờ thay sớm / còn bảo hành / giá cao / lặp lại do trigger tính; bắt ảnh phụ tùng cũ, SHA-256 không dùng lại; hoá đơn không trùng, không vượt duyệt; xuất Excel), /tms/parts (danh mục phụ tùng + tồn kho, sổ kho nhập/trả/điều chỉnh, lịch sử giá, nhà cung cấp gara/phụ tùng), tab "Sửa chữa & phụ tùng" ở hồ sơ xe, thẻ Dashboard "Sửa chữa chờ tôi xử lý"; send-push thêm `tms_repair_approval/decided/done/closed`; tms-notify định tuyến cảnh báo `repair`. · 0.47.0 (2026-11-01, ca 31) — diễn biến lương, in chấm công C01a, chi thưởng. · 0.46.0 (2026-10-26, ca 30) — **TMS GĐ4 App lái xe** /lai-xe (mig 047–048): giao diện riêng chữ to nút to; hàng đợi offline IndexedDB (ảnh + thao tác, tự gửi khi có mạng, idempotent client_uuid); camera trong app (getUserMedia, không chọn ảnh thư viện — header `camera=(self)`); nhận/từ chối lệnh, kiểm tra xe, km đầu/cuối/bàn giao kèm ảnh, check-in GPS (cờ > 500 m), chi phí kèm chứng từ (cờ hoá đơn trùng), sự cố, khách ký trên máy / chụp phiếu giấy; khoá thanh toán khi thiếu xác nhận (hạn 48h, job đêm quá hạn). Trang Điều xe: khối Sự cố / Chờ kiểm tra xác nhận / Thiếu xác nhận + Nhật ký chuyến. send-push thêm `tms_driver_reject`, `tms_checklist_fail`, `tms_incident`. Dashboard: thẻ "Mở app lái xe". · 0.45.0 — **TMS GĐ3 Tiếp nhận yêu cầu & điều vận** (mig 046): /tms/orders (KHKD — yêu cầu nhiệm vụ/dịch vụ theo tuần, đoàn bảo mật, danh sách đoàn khách chỉ qua RPC có nhật ký, lập lệnh từ yêu cầu, chi tiết lệnh: điểm dừng/theo tuyến/giao/đổi giờ/huỷ/ghép chuyến) và /tms/dispatch (Đội xe — lịch xe × 7 ngày, chờ gán, chờ duyệt điều chéo, hộp thoại gán/đổi xe-lái kiểm tra trực tiếp ⛔/⚠); chặn trùng lịch bằng exclusion constraint; send-push sự kiện `tms_assignment` báo lái chính/phụ. · 0.44.0 — **TMS GĐ2A Kỹ thuật xe** /tms/fleet (mig 044–045): đội xe theo trạng thái sẵn sàng (Sẵn sàng/Bị chặn/Sửa chữa/Bảo dưỡng/Chờ ĐK/Ngừng — tính, không nhập tay), hồ sơ từng xe 4 tab (giấy tờ + ảnh nén ~200KB vào bucket tms-vehicle-docs, bảo dưỡng kế hoạch/phiếu, số km chặn lùi + cờ bất thường, định mức), đổi trạng thái kỹ thuật có lý do, định mức nhiên liệu BGĐ duyệt hàng loạt + chép cho xe cùng loại, cấp bảo dưỡng, nhập Excel giấy tờ; cảnh báo 30/15/7 (cron 00:20 VN → Edge Function **tms-notify** push gộp theo vai trò/đội + email tóm tắt), khối Cảnh báo vận tải trên Dashboard. `tms_vehicle_can_assign` sẵn cho GĐ3. · 0.43.0 — **Module 8 TMS GĐ1 Danh mục vận tải** /tms/catalog (mig 042–043): 13 tab khách hàng, nhiệm vụ/dự toán, hợp đồng, bảng giá (KHKD soạn → BGĐ kích hoạt, sao chép phiên bản), địa điểm, tuyến (điểm dừng + trạm), trạm thu phí (biểu phí nhóm 1–5), xe (V75/thuê, đổi đội có lý do, nhập Excel), nhà xe, lái xe (V75 tự đồng bộ từ NV, tạo hàng loạt LX-xxx, nhập bằng lái Excel, cảnh báo hạn 30/15/7), loại xe & hạng bằng, phân quyền TMS, tham số. Menu Vận tải chỉ hiện với TK có vai trò TMS (hiện chỉ admin_he_thong). Thiết kế `docs/tms/GD1_danh_muc_nen.md`, prompt chuẩn `docs/TMS_PROMPT.md`. · 0.42.1 — fix "Từ chối đơn nghỉ báo Không xử lý được đơn": (1) Huỷ đơn ở tab Đơn của tôi không bỏ đơn khỏi tab Duyệt đơn → bấm Từ chối đơn đã huỷ, RPC báo "Đơn đã được xử lý" — nay huỷ là bỏ khỏi Duyệt đơn; lỗi "đã được xử lý" thì đóng hộp, báo lý do, tải lại. (2) Lỗi Supabase (PostgrestError, raise exception) không phải instanceof Error nên 113 chỗ / 25 file hiện câu chung chung — thêm `errorText(e, fallback)` trong `src/lib/utils.ts` (+3 test) và thay toàn bộ dạng `e instanceof Error ? e.message : '…'`. Máy chủ leave_decide vẫn đúng (test rollback: admin_he_thong từ chối được, kể cả đơn của mình — CHƯA chặn tự duyệt, đã hỏi user). · 0.42.0 — Lịch trực nối Nghỉ phép + Chấm công (mig 041): mở bảng lịch đã có ⇒ ngày có đơn nghỉ ĐÃ DUYỆT tự thành P (báo số ô, chỉ huy bấm Lưu để giữ); Xếp tự động cũng điền P; ô có đơn mà chưa P có viền cam; nút "Chuyển sang chấm công" (chỉ huy) gọi RPC guard_roster_to_daily ghi vào Chấm công theo ngày: Ca 1/2/HC → X, Ca 3 → Đ, P → P (đơn ốm → Ô, việc riêng → R), N bỏ qua; chỉ ghi ô trống hoặc đang X/Đ/P, giữ ô TP nhập tay khác — sau đó TP dùng "Tổng hợp sang bảng công tháng" như cũ. Bảng lịch CHƯA lập thì đơn nghỉ chỉ hiện khi bấm Xếp tự động. · 0.41.0 — **Lịch trực bảo vệ** /guard-roster (mig 040, `src/pages/GuardRosterPage.tsx`, `src/lib/guardRoster.ts` + 6 test): lưới NV tổ BV (phòng TCHC_BV theo lịch sử công tác, RPC guard_roster_members) × ngày, ký hiệu 1/2/3/HC/N/P, bút tô như chấm công ngày, Xếp tự động xoay 1→2→3→N lệch 1 ngày/người và nối tiếp chu kỳ tháng trước, dòng quân số Ca 1/2/3 mỗi ngày (đỏ = 0 người, cảnh báo trước khi công bố), cột tổng theo người, Lưu nháp / Công bố / Huỷ công bố, in A4 ngang. Chỉ huy (is_guard_book_commander) sửa; tổ BV chỉ xem bản đã công bố, dòng mình tô nổi. Sổ giao ca hiện "Theo lịch trực: ca này … · ca nhận kế tiếp …". Chưa làm: tự lấy đơn nghỉ phép đã duyệt thành P, tự chuyển lịch trực sang chấm công bảo vệ. CHƯA verify UI thật. · 0.40.1 — mig 039: chuyển công tác ⇒ users.department_id của tài khoản vai trò Nhân viên tự đổi theo (trigger trên employees; TP/admin giữ nguyên, sửa ở trang Tài khoản); cron `v75_sync_employee_depts` 17:10 UTC (00:10 VN) hằng ngày đặt employees.department_id = phòng tháng hiện tại theo lịch sử (lo chuyển hẹn tháng sau). Lưu ý ở 0.40.0 về users.department_id không đổi theo ĐÃ XỬ LÝ cho vai trò Nhân viên. · 0.40.0 — **Sổ giao ca bảo vệ** /guard-shift (mig 038, `src/pages/GuardShiftPage.tsx`, `src/lib/guardShift.ts` + 4 test): header đồng hồ sống; I. ngày + Ca 1 (06–14) / Ca 2 (14–22) / Ca 3 (22–06, qua đêm tính ngày bắt đầu) + mục tiêu (lấy từ attendance_sites) + ca trưởng giao/nhận; II. bảng kiểm thiết bị Đủ/Hỏng/Thiếu + ghi chú (8 mục mặc định, kế thừa danh sách ca trước); III. 4 ô ANTT-sự cố / khách-xe ra vào / vật tư / tồn đọng (hiện tồn đọng ca trước); IV. ý kiến chỉ đạo (chỉ huy) + ký 3 bên qua RPC (giờ máy chủ; người nhận phải tài khoản khác; duyệt = TP TCHC_BV/TCHC_VP hoặc admin) — ký giao+nhận khoá nội dung, duyệt khoá hẳn. Lưu DB, Xuất TXT/JSON, In A4 (portal ra body, Times New Roman, quốc hiệu). Menu nhóm "An ninh – Bảo vệ" chỉ hiện cho phòng TCHC_BV + TP TCHC_VP + admin (`MenuItem.deptCodes`, `canSeePage(..., deptCode)`; /permissions mở riêng được). CHƯA verify UI thật (cần đăng nhập). Lưu ý: users.department_id không tự đổi khi chuyển công tác (employee_transfer chỉ đổi employees) → quyền theo phòng (RLS current_user_dept, menu) vẫn theo phòng cũ tới khi sửa ở trang Tài khoản. Tài liệu "Sổ giao ca bảo vệ" (Claude Docs) dừng ở phần Quy định do user chuyển hướng. · 0.39.0 — **Lịch sử công tác theo tháng** (mig 036+037): bảng `employee_dept_history` (from_month luôn ngày 01; phòng của tháng M = mốc gần nhất ≤ M). Bảng lương / chấm công tháng / chấm công ngày lấy NV theo phòng CỦA THÁNG đang xem (`src/lib/deptHistory.ts` — `employeesOfDeptInMonth`, 6 test) và gồm cả NV đã nghỉ nếu `ngay_thay_doi_status` ≥ đầu tháng; salary_records.department_id = phòng của tháng. Trang NV: ô Phòng ban khoá khi sửa, chuyển phòng ở mục "Lịch sử công tác" (`src/components/DeptHistoryPanel.tsx`: chọn phòng + từ tháng, xoá mốc nhầm) qua RPC `employee_transfer` (lùi quá khứ/hẹn tháng sau; employees.department_id tự = phòng tháng hiện tại). Sửa department_id trực tiếp (import Excel) → trigger coi là chuyển từ tháng hiện tại. Dựng lại từ activity_logs: Nguyễn Việt Cường TCHC→Trạm KT-SC từ T6/2026 (user xác nhận); Trương Huy Hoàng TCHC→KTTC, Bích Thuỷ Nghĩa Đô→QL 02 Đội xe, Anh Dũng Ngô Quyền→QL 02 Đội xe từ T10/2026 (suy từ ngày đổi 30/9 — CHƯA xác nhận với user). TP xem được NV từng thuộc phòng mình. · 0.38.1 — lưới chấm công ngày: T7 nền vàng (amber), CN nền cam đậm hơn, lễ đỏ + chú thích màu. · 0.38.0 — **Điểm danh ngoài** (mig 035): thẻ Điểm danh có nút "Điểm danh ngoài" → chọn lý do (Đi công tác / Đi đoàn / Đi họp / Lao động cho thuê / Khác — Khác bắt buộc ghi chú) + ghi chú, bắt buộc GPS; lượt lưu `remote=true, review_status='pending', is_valid=false` (chưa tính công). TP của NV hoặc admin lương duyệt ở khung "Điểm danh ngoài chờ duyệt" (`src/components/RemoteCheckinReview.tsx`) trên trang Chấm công theo ngày (lọc theo phòng đang xem) và /approvals → duyệt = is_valid=true → trigger 031 ghi X (user chốt: mọi lý do đều ghi X). Không tự duyệt lượt của mình (trừ admin lương), chỉ quyết định lượt pending. Lưới ngày: chấm xanh dương = chờ duyệt. Hàm cờ thiết bị tách thành `attendance_device_flags` dùng chung. CHƯA làm: thông báo push cho TP khi có lượt chờ duyệt. · 0.37.1 — mig 034: công tắc "Kiểm soát chặt" (Cài đặt → Điểm danh, `attendance_sync_config.strict_checkin`) đang TẮT theo yêu cầu user — máy tính/điện thoại điểm danh GPS như v0.36, mạng cơ quan vẫn tính hợp lệ, cờ thiết bị vẫn ghi; bật lại khi muốn áp quy tắc IP của 0.37.0. · 0.37.0 — chống điểm danh hộ (mig 033): MÁY TÍNH chỉ điểm danh qua mạng cơ quan (IP lấy từ header `cf-connecting-ip` — đã thử: x-forwarded-for client khai giả được nên KHÔNG dùng; Supabase chỉ IPv4), điện thoại ngoài mạng cơ quan dùng GPS và từ chối sai số >150 m; mỗi lượt ghi device_id (localStorage `v75_device_id`) + IP, cờ `shared_device` (1 máy điểm danh ≥2 NV/ngày, gắn cả 2 phía + tên) và `new_device` → tam giác đỏ/tím trên lưới chấm công ngày (chỉ để soát, không huỷ công); Cài đặt → Điểm danh: ô IP/CIDR mỗi trụ sở + nút "Thêm IP mạng đang dùng" (RPC attendance_my_ip). Trụ sở 1 = `116.96.46.120` (IP do user xác nhận là mạng cơ quan; nếu nhà mạng đổi IP phải khai lại). Lưới chấm công ngày kẻ đậm, vạch tuần, hàng xen màu, STT, tiêu đề cố định. · Trước đó **0.36.0** (2026-10-22, commit `1560928`) — điểm danh GPS theo tài khoản tự ghi X công ngày (mig 031), bỏ Google Sheet/Excel, trang /permissions phân quyền trang (mig 032), 81/81 NV đang làm việc có TK (CCCD / 8888V75). Chi tiết mục "CHUYỂN WEB SANG NVMe HOSTING". · Trước đó **0.34.0** (Netlify) — ⚠ v0.35.0 từng không deploy được: Netlify báo hết credit tháng ("Account credit usage exceeded - new deploys are blocked"). DB (migration 030) + Edge Function `checkin-sync-gsheet` ĐÃ live. v0.35.0 = chấm công theo ngày: `/attendance/daily` (AttendanceDailyPage — lưới NV×ngày, ký hiệu `src/lib/dailyAttendance.ts`, tự điền từ điểm danh/nghỉ phép/lễ, tổng hợp sang bảng công tháng cũ), `/attendance/settings` (địa điểm 2 trụ sở, ngày lễ, đồng bộ Google Form, nhập file, gán lượt chưa khớp), thẻ CheckinCard (Dashboard + Chấm công của tôi, RPC attendance_check_in), netlify.toml đổi `geolocation=(self)` (BẮT BUỘC để GPS chạy). Đồng bộ Google Sheets chờ user gắn secret GOOGLE_SA_B64 (tài khoản dịch vụ, chia sẻ Người xem). (2026-10-11 — **[Ca 27]** v0.34.0: (a) DỮ LIỆU: 60 NV ngạch HD111-01.010 (53, kể cả 2 luân chuyển) + HD111-01.007 (2) + C3 (5) chuyển sang ngạch 235 bậc 1, ngày hưởng 01/10/2026, TNVK=0 — backup giá trị cũ ở `backup.employees_hd111_to_235_20261011` (schema backup, revoke anon/authenticated). (b) migration 029: `salary_config.muc_luong_hd235` — NV ngạch '235' LCB = hệ số × mức này (`mucLuongTinhLcb` trong payroll.ts; PCCV/PCTN vẫn theo LCS; NULL = theo LCS như cũ); phiên bản cấu hình mới hiệu lực 2026-10-01 mức 5.500.000; salary_records.luong_co_so lưu mức đã dùng; ConfigPage có ô nhập + cột; phiếu lương ghi 'Mức lương HĐ 235'. v0.33.2: cột Nội dung chỉ hiện trích yếu + nút "Xem nội dung" mở `src/components/DocViewer.tsx` (PDF vẽ từng trang bằng pdfjs, ảnh, DOCX/TXT dạng chữ); nơi ban hành = cơ quan BAN HÀNH (dòng dưới đầu VB, ghép dòng địa danh) viết hoa theo NĐ 30 (`toOrgCase`), nếu chỉ có số ký hiệu thì mã cơ quan (`issuerCodeFromSo`) → tên đã sửa ở VB trước (`learnIssuers`) → từ điển `ISSUER_ABBR`. v0.33.1: bảng Văn bản đến sắp lại 8 cột (Ngày tải lên · Ngày VB · Nơi ban hành · Nội dung · Đầu mục · Hạn xử lý · VB trả lời/Ghi chú · Thao tác) + upload văn bản trả lời (migration 028) + ghi chú xử lý tại chỗ; OCR tiếng Việt (tesseract.js 5.1.1, dữ liệu `vie` tải CDN jsdelivr lần đầu) khi PDF scan/lớp chữ hỏng (`looksGarbled`) + đọc tên file kiểu `01_2026.09.09_3155-TCCB-QLCB_...` bù trường thiếu; tên file tự đặt `yyyy.mm.dd_Số_Trích yếu`. v0.33.0: mục mới **Văn phòng cá nhân → Văn bản đến** (`/office/incoming`, `src/pages/OfficeIncomingPage.tsx`, migration 027): upload PDF/DOCX → tự đọc số ký hiệu/nơi ban hành/ngày VB/trích yếu/hạn xử lý (`src/lib/docExtract.ts`, 8 test), tự phân loại theo đầu mục công việc người dùng tạo (từ khoá), tự đặt tên file theo văn bản, ô check hoàn thành, 3 thẻ Tổng/Cần xử lý/Đã hoàn thành. Dữ liệu riêng từng tài khoản (RLS owner). Chưa verify tay UI (cần đăng nhập thật). · Trước đó **0.32.4** (2026-10-01 — **[Ca 26]** v0.32.4: TNVK = % × (LCB + PCCV) (bỏ PCTN) và TNVK vào cơ sở đóng BH/CĐP — verify Nguyễn Thị Bích Thuỷ T8/2026 (TNVK 5%) thực lĩnh 14.458.176±1đ; hồ sơ NV này đang tnvk_percent=0, NV cần sửa thành 5. v0.32.3: v0.32.3: cơ sở đóng BH/CĐP = LCB + PCCV (BỎ PCTN) — verify Hoàng Dũng T8/2026 thực lĩnh 26.842.736. Lưu ý: 2 NV trùng tên "Hoàng Anh" — chấm công T8 ngày lễ Tết nhập nhầm sang người hệ số 2,67 (đúng ra người 4,98), đã báo NV sửa. v0.32.2: v0.32.2: (a) thu nhập chịu thuế = tổng chịu thuế − BH NLĐ, KHÔNG trừ đoàn phí công đoàn (verify: Hoàng Anh hệ số 4,98 T8/2026 thuế 121.294, làm tròn thông thường — NV đồng ý); (b) thưởng = khoản đã chi trước: vẫn cộng vào tổng chịu thuế nhưng KHÔNG cộng vào thực lĩnh. v0.32.1: v0.32.1: theo NV chốt — lễ Tết đi làm KCT TOÀN BỘ 300%; ngoài giờ 100% CT + 50% KCT; T7/CN 100% CT + 100% KCT (verify: Đàm Mạnh Cường T8/2026 tổng chịu thuế 11.364.300). v0.32.0: (1) Trang mới Cài đặt → "Ngạch – bậc lương" (`/grades`, `src/pages/GradesPage.tsx`, admin_he_thong): thêm/sửa/xoá ngạch + hệ số từng bậc, sinh nhanh dãy hệ số, nút mẫu "Chuyên viên cao cấp (01.001)" 6 bậc 6,20→8,00; ghi qua RLS `grades_admin_write` có sẵn, không migration. (2) Thuế TNCN (`tienLuongCong` trong `src/lib/payroll.ts`): làm thêm chỉ phần 100% chịu thuế, phần vượt (T7/CN +100%, ngoài giờ +50%, lễ Tết +200%, làm đêm bảo vệ +30%) chuyển sang `tien_luong_kct` — tổng thu nhập không đổi, chỉ giảm thuế; bảng lương cũ phải tính lại mới áp dụng.) · Trước đó **0.31.0** (2026-09-23 — **[Ca 25] Fix thêm 2 lỗi NV báo cáo (đơn vị bán PDF sai + XML không ra số lít) + 2 yêu cầu mới (font Times New Roman 14 + gộp hoá đơn vào Word)**: (1) **Đơn vị bán hàng đọc sai khi đính kèm PDF** — nguyên nhân gốc: `pdfjs` trả text theo từng "item" rời rạc KHÔNG có ký tự xuống dòng giữa các dòng hiển thị; `pdfToText()` (`src/lib/invoiceExtract.ts`) cũ nối tất cả bằng 1 dấu cách, biến CẢ TRANG thành 1 dòng dài — các regex bóc theo nhãn giới hạn 1 dòng (`[^\n\r]...`) vô tình "nuốt" luôn nhãn/dữ liệu ở dòng KHÁC cho tới khi gặp 1 trong 3 từ khoá dừng cứng ("Mã số thuế"/"MST"/"Địa chỉ") — nếu giữa "Đơn vị bán hàng" và điểm dừng có nhãn khác chưa liệt kê (vd "Điện thoại", "Email") thì bị nuốt theo, ra tên đơn vị bán sai/dài lê thê (đã viết test tái hiện đúng lỗi: `"Công ty ABC Điện thoại: 024-xxx"` thay vì chỉ `"Công ty ABC"`). Sửa: viết lại `pdfToText()` dùng toạ độ Y của từng text-item (pdfjs cung cấp `item.transform[5]`) để DỰNG LẠI xuống dòng thật theo đúng bố cục hiển thị trên trang trước khi ghép — regex theo nhãn giờ dừng đúng cuối dòng thật (thêm cờ `m` cho `$`). Nhánh dự phòng (mẫu MISA không có nhãn "Đơn vị bán hàng") cũng đổi từ "lấy hết từ đầu trang" sang "chỉ lấy DÒNG NGAY TRƯỚC Mã số thuế" — chính xác hơn nhiều. (2) **Đính kèm XML không tự điền Số lượng (lít)** — trước đây `so_luong` LUÔN trả `null` cho nhánh XML (comment cũ giải thích "hoá đơn có thể nhiều dòng hàng, sợ lấy nhầm"). Thêm `findFuelSoLuongXml()`: ghép mỗi thẻ `SLuong` với thẻ `DVTinh` nằm CÙNG PHẦN TỬ CHA (cùng 1 dòng hàng theo chuẩn XML TT78/2021), CHỈ cộng dồn dòng nào đơn vị tính là "lít" (bỏ qua dòng phí/dầu nhớt tính đơn vị khác) — khớp đúng use-case hoá đơn xăng dầu chỉ có 1 loại nhiên liệu/lần đổ. **Nhân tiện phát hiện thêm 1 lỗi liên quan** (không do NV báo, tự rà lại logic tiền XML v0.30.1): số lượng XML dùng `parseVnQty` (hàm dành cho PDF, coi dấu phẩy là thập phân) — số trong XML là `decimal` chuẩn (dấu CHẤM là thập phân) giống tiền — đã tách `parseXmlDecimal()` dùng chung cho cả tiền (`parseXmlMoney` giờ gọi hàm này rồi làm tròn) và số lượng (giữ nguyên phần thập phân, lít có thể lẻ). (3) **Định dạng chữ khi in/Word** (yêu cầu mới V75): TOÀN BỘ chữ khi bấm "In" (cả 3 bảng kê) và "Tải Word" đổi sang Times New Roman cỡ 14, áp `!important` đè Tailwind cho nhánh In (`PRINT_FONT_CSS` trong `src/lib/miaExport.ts`, không đụng bản xem trước trên Dialog/nhánh Tải PDF); Word khai lặp lại trên từng thẻ (body/table/th/td/p/h2/li/span) vì bộ lọc HTML của Word không luôn kế thừa font xuống bảng đáng tin cậy. (4) **Gộp hoá đơn đính kèm vào file Word** (yêu cầu mới, CHỈ bảng Xăng dầu — giống PDF/In): `exportFuelWordWithInvoices()` mới — hoá đơn PDF render qua pdfjs-dist thành ảnh rồi nhúng thẳng `<img src="data:...">` base64 (Word đọc ảnh base64 bình thường từ 2007+); XML không có ảnh thì thêm 1 bảng dữ liệu đã bóc tách (giống phụ lục PDF/In) — `PrintPreviewDialog` đổi `onExportWord` thành async có busy/error như PDF. **Test đã làm**: (a) test trực tiếp qua console `import()` module (không cần đăng nhập, hàm bóc tách là pure function) — xác nhận cả regex đơn vị bán (tái hiện đúng lỗi cũ rồi xác nhận bản mới sửa đúng) và so_luong XML (45.5 lít) hoạt động chính xác; (b) capture Blob thực tế xuất ra từ `exportHtmlToWord`/`exportFuelWordWithInvoices` xác nhận CSS Times New Roman 14pt + bảng phụ lục XML (số hoá đơn/đơn vị bán/tiền) đều đúng trong file .doc sinh ra. **CHƯA test qua click UI thật** (mất phiên đăng nhập cache từ ca trước, không có mật khẩu tài khoản thật để đăng nhập lại) — phần render PDF→ảnh (`renderPdfBlobToImages`, dùng chung bởi Tải PDF/In/Word) không tự gọi được qua console script injection trong phiên này (treo ở `page.render()`, nghi do khác biệt lịch trình requestAnimationFrame giữa script CDP tiêm trực tiếp và event handler click thật — cùng hàm này đã xác nhận chạy tốt qua CLICK THẬT ở ca 24) — **đề nghị V75 tự bấm thử Tải Word/In có đính kèm hoá đơn PDF thật 1 lần để chắc chắn**. **Sự cố môi trường build**: `vite build` liên tục crash out-of-memory (Go runtime `esbuild`) — phát hiện máy KHÔNG có pagefile (swap) cấu hình (`Win32_PageFileSetting` rỗng), hết RAM vật lý là crash ngay không có đệm; workaround tạm thời TẮT `sourcemap` trong `vite.config.ts` CHỈ cho lần build này (giảm ~1 nửa bộ nhớ đỉnh do không phải sinh source map cho các chunk vendor nặng như ExcelJS 938KB/xlsx 491KB/jsPDF 357KB) rồi `git checkout` trả lại nguyên trạng file cấu hình trước khi commit — repo KHÔNG đổi mặc định tắt sourcemap. **Đề nghị lâu dài**: V75 cân nhắc cấu hình lại pagefile Windows (hiện = 0/không có) nếu muốn build ổn định hơn không cần workaround mỗi lần. Trước đó **0.30.1** (2026-09-22 — **[Ca 24 tiếp] Fix 2 lỗi NV báo cáo sau khi dùng thử v0.30.0**: (1) số tiền hoá đơn XML bị **thừa 2 số 0** (x100) — `extractFromXml` (`src/lib/invoiceExtract.ts`) dùng nhầm `parseVnMoney` (hàm dành cho text bóc tách từ PDF, coi MỌI dấu chấm là phân cách nghìn kiểu hiển thị tiếng Việt) cho số đọc từ thẻ XML `TgTTTBSo`/`TgTThue` — số trong XML là kiểu `decimal` chuẩn (dấu chấm LÀ phần thập phân, không phải phân cách nghìn), vd thẻ ghi `"1500000.00"` bị đọc thành 150.000.000đ thay vì 1.500.000đ. Thêm hàm riêng `parseXmlMoney()` (parse trực tiếp, không strip dấu chấm) dùng cho nhánh XML, giữ nguyên `parseVnMoney` cho nhánh PDF. (2) **In hoá đơn XML không thể hiện được nội dung** — trước đó chỉ liệt kê TÊN FILE ở trang phụ lục, không có cách nào xem lại số liệu khi in. Từ v0.30.1: trang phụ lục cho file không có ảnh (XML/PDF lỗi) đổi thành 1 BẢNG dữ liệu đã bóc tách sẵn lúc đính kèm (Số hoá đơn/Ngày/Đơn vị bán/MST/Thuế GTGT/Tổng cộng — đọc từ `mia_invoice_files.extracted` đã lưu sẵn trong DB, không cần đọc lại file gốc) — `buildXmlSummaryElement()` dựng bảng HTML thật; nhánh **In** dùng thẳng bảng DOM này (trình duyệt tự ngắt trang đúng theo số dòng, tránh lặp lại đúng lỗi cắt xén v0.29.5 nếu rasterize thành 1 ảnh phẳng không ngắt trang được — thêm cả `tr{break-inside:avoid}` + `addCanvasAcrossPages()` để nhánh **Tải PDF** (bắt buộc chụp ảnh qua html2canvas vì jsPDF không vẽ được tiếng Việt) cũng tự cắt nhiều trang nếu bảng dài hơn 1 A4. Đã test tay: upload lại XML mẫu có `"1500000.00"` → xác nhận dòng bảng kê hiện đúng 1.500.000đ (không phải 150.000.000đ); mở "In" (stub `window.print` để đọc DOM, không bật dialog OS thật) xác nhận trang phụ lục có đủ bảng dữ liệu; "Tải PDF" chạy xong không lỗi console. Trước đó **[Ca 24] Verify tay v0.29.5 (đã đăng nhập, xác nhận In/Tải PDF bảng kê Mia hết cắt xén — 8 dòng + Tổng cộng + chữ ký đều hiện đủ trong dialog xem trước, dev console/network sạch) rồi xây tiếp mục TODO đã chốt: gộp hoá đơn đính kèm vào PDF/In bảng kê Xăng dầu**. `src/lib/pdf.ts`: tách `buildElementPdf()` (dựng jsPDF, KHÔNG `.save()`) khỏi `exportElementToPdf()` (gọi hàm trên rồi lưu) — để bên gọi nối thêm trang trước khi lưu. `src/lib/invoiceExtract.ts`: export `loadPdfjs()` (trước đó private) để dùng chung. `src/lib/miaExport.ts` thêm `exportFuelPdfWithInvoices()` + `printFuelWithInvoices()` — CHỈ áp dụng bảng kê Xăng dầu (Cầu đường/Lưu đêm giữ nguyên hành vi cũ): mỗi hoá đơn PDF đã đính kèm (`mia_invoice_files` itemTable='fuel') được `pdfjs-dist` render từng trang (tối đa 5 trang/file) thành ảnh JPEG rồi nối làm trang phụ lục ngay sau bảng chính trong CÙNG 1 file (`Tải PDF`: `jsPDF.addPage()+addImage()`; `In`: chèn `<img>` với `break-before:page` vào bản sao dùng để in); file không có hình thể hiện (XML/khác) liệt kê tên vào 1 trang phụ lục dạng ẢNH text (dựng qua DOM `createElement`+`textContent` (KHÔNG `innerHTML` — tên file gốc do NV đặt, tránh chèn HTML lạ) + html2canvas — nhất quán với cách né lỗi font Helvetica không dấu tiếng Việt đã dùng cho toàn bộ file này, không vẽ text trực tiếp bằng jsPDF); dialog xem trước hiện thêm dòng phụ "Tải PDF/In sẽ gộp thêm N hoá đơn đính kèm làm phụ lục" khi có file. Đã test tay trên trình duyệt thật (đăng nhập qua session cache có sẵn, không cần mật khẩu): tạo đợt Mia thử + 28 dòng xăng dầu, đính kèm 1 file PDF test qua DataTransfer injection, bấm "Tải PDF" và "In" đều chạy hết luồng (fetch signed URL → tải blob → pdfjs render → nhúng ảnh → lưu/in) không lỗi console/alert — đã xoá đợt thử sau khi test xong. Môi trường build sandbox vẫn ngẫu nhiên out-of-memory (đã gặp lại lần 1-2 trong ca, retry `rm -rf dist && npm run build` là qua) — đã verify nội dung `dist/assets/MiaPaymentPage-*.js` tăng kích thước đúng trước khi deploy, Netlify báo tải lên 119 file (không phải "0 files uploaded"), xác nhận production sống (curl login page sạch, không lỗi console). Trước đó **0.29.5** — **Sửa lỗi in/Tải PDF bảng kê Mia bị cắt xén, sai khổ A4** (NV báo bấm In chỉ ra đúng trang/đoạn cuối, PDF tải về "xấu" không đúng A4). Nguyên nhân: nội dung xem trước nằm trong Dialog có lớp cha `max-h-[90vh] overflow-y-auto` (`src/components/ui/dialog.tsx`) + bản thân div preview có `overflow-x-auto` — kỹ thuật "in cô lập" cũ (đổi visibility ngay trên phần tử đang hiển thị) vẫn nằm trong lớp cha bị giới hạn đó nên html2canvas/window.print() chỉ lấy đúng phần ĐANG HIỂN THỊ trong khung cuộn, cắt mất phần còn lại. Sửa: `createUnconstrainedClone()` trong `src/lib/miaExport.ts` — nhân bản nội dung, gỡ mọi giới hạn `overflow`/`max-height`, gắn THẲNG vào `<body>` (thoát khỏi Dialog) trước khi chụp/in rồi gỡ đi; `printMiaElement` đổi sang kỹ thuật `body > *:not(#target){display:none}` mạnh hơn hẳn visibility-hidden. **CHƯA test thủ công trên trình duyệt thật** (không có tài khoản đăng nhập trong phiên) — chỉ qua được tsc/lint/test tĩnh, đề nghị V75 tự kiểm tra lại nút In/Tải PDF ở cả 3 bảng kê. **TODO phiên sau (người dùng đã xác nhận, CHƯA làm)**: gộp ảnh/nội dung hoá đơn đã đính kèm vào CÙNG 1 file PDF khi "Tải PDF" bảng kê Xăng dầu (áp dụng cả nút In trực tiếp), file XML không có hình thể hiện thì liệt kê tên ở trang phụ lục — chỉ áp dụng cho Xăng dầu, Cầu đường/Lưu đêm giữ nguyên. Trước đó **0.29.4** (2026-09-22 — Đổi thư viện xuất Excel bảng kê Mia từ `xlsx` (SheetJS Community) sang `exceljs`: phát hiện SheetJS Community KHÔNG ghi được style (đã test — set `cell.s` xong đọc lại `styles.xml` thấy bị bỏ qua, giới hạn của bản miễn phí, chỉ Pro trả phí mới ghi style) → file Excel xuất ra trước đó không có định dạng gì, phải tự chỉnh. `exportMiaExcelStyled()` dùng ExcelJS (MIT, nạp động khi bấm nút): tiêu đề gộp ô căn giữa, header bảng bold+nền xám+viền, dòng Tổng cộng bold, định dạng số #,##0, độ rộng cột theo từng loại bảng kê, khổ in cố định A4 ngang + fit-to-page + printArea — mở file bấm in luôn không cần chỉnh. Word (.doc) sửa dùng khối `@page Section1` + `mso-page-orientation` (Word đọc khối này để lấy khổ giấy, bỏ qua CSS `@page` thường) + `<colgroup>` khai độ rộng cột cố định. Các chỗ khác trong dự án (import NV, xuất bảng lương) vẫn dùng `xlsx` bình thường vì không cần style. Trước đó **0.29.3** (2026-09-22 — PWA iOS: thêm meta `apple-mobile-web-app-capable/status-bar-style/title` vào `index.html` (thiếu bộ thẻ này khiến "Thêm vào MH chính" trên iOS chỉ tạo bookmark mở trong Safari, không phải app độc lập như Android/Windows; Apple không hỗ trợ tự động hỏi cài như Android, NV vẫn phải tự Chia sẻ → Thêm vào MH chính). 3 bảng kê Mia: nút "Tải Excel"/"Tải Word" (`src/lib/miaExport.ts` — Word dùng kỹ thuật HTML tương thích .doc, không thêm thư viện mới) + in cô lập ép đúng khổ A4 (chèn `@page` tạm + ẩn Sidebar/Header khi in, trước đây in ra bị lẫn cả khung ứng dụng do thiếu `@page`). Tab Cầu đường: nút "Nhập từ file VETC/gửi xe" (`src/lib/vetcImport.ts`) tự nhận diện file "Danh sách hoá đơn" (cước đường bộ, GTGT) và "Dịch vụ gửi xe" xuất từ tài khoản giao thông, gộp theo tháng vào cột Vé ETC/Vé giấy — đã test khớp với 2 file mẫu thật (31 dòng→3 tháng, 6 dòng→2 tháng). **⚠ Sự cố nghiêm trọng phát hiện trong ca**: `vite build` liên tục crash do hết bộ nhớ heap Node/esbuild linker khi build từ đầu trong môi trường sandbox — vì Vite chỉ ghi đè `dist/` ở bước cuối, build crash giữa chừng để lại `dist/` CŨ nguyên vẹn khiến việc chỉ kiểm tra "file có tồn tại" báo nhầm thành công, khiến vài lần deploy trước đó trong ca có nguy cơ đã đưa NHẦM bản cũ lên production (Netlify báo "0 files uploaded" vì hash trùng bản cũ). Đã đổi quy trình xác minh: luôn `rm -rf dist` trước khi build + grep chuỗi đặc trưng trong file build ra để chắc chắn là bản MỚI trước khi deploy — lần deploy cuối đã xác minh đúng (116 file mới + nội dung production khớp source). Trước đó **0.29.2** (2026-09-22 — sửa lỗi bóc tách PDF theo hoá đơn thật (số tiền kiểu VN "2.000.200" từng ra NaN, "Số hoá đơn" dính nhầm "Số nhà...", số lượng lít đứng sau đơn vị ở mẫu MISA) + input đổi sang controlled để hiện đúng dữ liệu tự động điền + đổi luồng đính kèm Xăng dầu thành 1 nút "tự tạo dòng mới điền sẵn, đẩy lên đầu bảng" (bỏ nút "Chứng từ khác" cấp đợt) + đồng bộ đính kèm sang Cầu đường/Lưu đêm + thêm nút "In bảng kê" cho cả 3 bảng kê (dialog xem trước đúng mẫu giấy C24-HD/C17-HD/phí cầu đường + `src/lib/vnWords.ts` đọc số tiền thành chữ + `exportElementToPdf` trong `src/lib/pdf.ts`, tải PDF hoặc in trực tiếp). Trước đó **0.29.0** (2026-09-22 — **Module 7 Thanh toán Mia** /mia-payment, migration 026: số hoá 4 biểu mẫu giấy của Đội xe Mia — Giấy đề nghị thanh toán C37-HD + Bảng kê xăng dầu C24-HD + Bảng kê phí cầu đường + Bảng kê lưu đêm C17-HD — thành 1 "đợt thanh toán"/lái xe gồm 3 bảng kê con + tab tổng hợp tự tính (không cho gõ tay số tiền được lĩnh, khớp công thức file gốc: nhiên liệu + lưu đêm − tạm ứng − vé cầu); mỗi dòng kê có nút đính kèm hoá đơn PDF/XML lên bucket riêng tư `mia-invoices`; `src/lib/invoiceExtract.ts` tự đọc dữ liệu từ XML hoá đơn điện tử (ưu tiên, độ tin cậy cao — dò theo tên thẻ ứng viên không phụ thuộc nhà cung cấp phần mềm) hoặc PDF (dự phòng — `pdfjs-dist` đọc lớp text + regex nhãn tiếng Việt, luôn cần NV xác nhận trước khi ghi); luồng draft→pending→approved/rejected→paid qua RPC `mia_batch_decide`/`mia_batch_mark_paid` (TP đội hoặc admin_luong duyệt, admin_luong/admin_he_thong đánh dấu đã trả); người đề nghị thanh toán tự lấy theo tài khoản đăng nhập. **⚠ Sự cố deploy trong ca**: lần `netlify deploy --prod --dir=dist` đầu bị Netlify CLI tự chạy lại `npm run build` nội bộ và crash (Go runtime panic hết bộ nhớ) giữa lúc `vite build` đang ghi `dist/` (emptyOutDir đã xoá file cũ) → production tạm 404 toàn trang; đã phát hiện qua kiểm tra trình duyệt, kill tiến trình `node` mồ côi, build lại sạch (`npm run build` xác nhận `dist/index.html` + đủ assets trước khi deploy) rồi `netlify deploy --prod --dir=dist --no-build` để tránh Netlify tự build lại — xác nhận production sống lại (200, console sạch) trước khi commit. Trước đó **0.28.3** (2026-07-25 — **Dấu ấn tác giả**: credit 2 dòng "© <năm> Software Author: Đàm Mạnh Cường" / "Phần mềm lưu hành nội bộ V75" ở footer mọi trang (Layout) + trang login + phiếu lương PDF (trong vùng in) + Props file Excel xuất + meta author/copyright `index.html` + console banner + file `LICENSE` đứng tên cá nhân (khẳng định viết ngoài nhiệm vụ được giao) + `package.json` author/UNLICENSED; logo cá nhân **3D chữ MC** độc quyền `public/author-logo.svg`: tác giả sinh 20/1/1988 dương = **tuổi Đinh Mão, mệnh Hỏa** → khối cầu gradient đỏ-cam lửa bóng gloss, **mèo vàng dáng maneki-neko** (mắt cười, ria, vòng cổ giữ kim cương "Đ", đuôi cong) ngồi trên chữ MC nổi khối kim loại 3 lớp extrusion, bóng đổ đáy; nguồn sự thật `AUTHOR` trong `src/lib/org.ts` — creditLine1/creditLine2/credit). Trước đó **0.27.0** (2026-07-18 đợt 2 — 3 stage: **v0.25 Nghỉ phép** (/leave: định mức phép năm 12ng/NV trừ dần, đơn→duyệt TP/admin, RPC chặn vượt định mức, migration 023, field EmployeesPage + section /approvals); **v0.26 Chat GĐ3** (DM 1-1 — admin KHÔNG đọc DM người khác, @nhắc tên + picker, chuông Header hợp nhất Nhắc-đến-bạn + Nâng bậc, migration 024); **v0.27 Web Push** (bảng push_subscriptions migration 025, Edge Fn `send-push` npm:web-push + VAPID secrets, sw.js push handler, bật/tắt ở /profile; sự kiện: chat + ghim + bản tin + nghỉ phép). Trước đó cùng ngày v0.24.0: Bản tin chia 3 cột **Chính quyền / Đảng / Công đoàn** (migration 022 — `news_posts.category`, màu nhận diện xanh dương/đỏ/xanh lá, bài ghim đầu mỗi cột, editor chọn Khối). Cùng ngày v0.23.0: **Bản tin đơn vị** /news — admin đăng/sửa/xoá/ghim bài viết (ảnh bìa bucket `news-images` private, signed URL), mọi thành viên đọc, menu "Bản tin" cấp cao, migration 021. **⚠ Kèm VÁ BẢO MẬT**: policy chat 019/020 có nhánh `type='general'`/`scope='all'` không phụ thuộc auth → anon key đọc được tin nhắn kênh chung/ghim toàn đơn vị; đã REVOKE anon trên 6 bảng Module 6 + news_posts, verify E2E permission denied. Trước đó 2026-07-17: Sidebar gom nhóm gập/mở — 2 mục cấp cao + 4 nhóm Cá nhân/Tiền lương/Tổ chức/Cài đặt, nhóm chứa route đang mở tự bung, trạng thái lưu localStorage. Trước đó cùng ngày v0.21.1–2: bộ icon PWA 192/512/maskable + manifest.json đúng MIME → Android cài như app thật (WebAPK). **v0.21.0**: **Module 6 GĐ2**: trả lời trích dẫn + reaction 4 emoji realtime + sửa tin ≤15′ ("đã sửa") + tìm kiếm trong kênh + đính kèm ảnh/file 5MB (bucket `chat-attachments` riêng tư, signed URL, storage policy theo kênh) + ghim "yêu cầu xác nhận đã đọc" kèm danh sách người xác nhận — migration 020. Cùng ngày **v0.20.0 Module 6 GĐ1**: trang /chat 3 vùng (kênh chung + kênh phòng ban, tin nhắn Supabase Realtime + polling dự phòng, ghi chú ghim phân loại), badge chưa đọc Sidebar, gỡ tin ≤15′/admin, migration 019. GĐ3 backlog: DM 1-1, @mention, dọn tin cũ. Cùng ngày v0.19.0: nhóm C — tab So sánh 2 kỳ (Reports), cảnh báo biến động ≥30% trước duyệt (Salary), trang /approvals gộp chờ duyệt; nhóm D — trang /security an ninh tài khoản, log đăng nhập/đăng xuất vào Nhật ký (auth-lockout + RPC log_my_logout, migration 018); nhóm E — PWA (manifest + sw.js network-first), vitest 13 test payroll.ts (`npm run test`). Trước đó 2026-07-16: nhóm A trải nghiệm NV — /income, /my-attendance, /profile sửa SĐT/email qua RPC 017, thẻ thu nhập + sparkline Dashboard; nhóm B giao diện — dark mode, letterhead + logo thật "Trung Tâm Vận Tải Đối Ngoại V75", gộp fmtVND/fmtVNDShort, skeleton. Trước đó 0.17.1: dọn 47 file rác repo + fix 6 lint warning + xoá console.log. Ca 21B 2026-07-06: v0.14.2 fix deadlock auth khi quay lại tab + supabase-js 2.110.0; v0.15.0 chuông cảnh báo nâng bậc Header (thay email); v0.16.0 code-splitting (bundle 1.878→453kB) + import NV từ Excel + ăn trưa chỉ tính công ngày thường; **v0.17.0**: migration 016 — khoán điện thoại + khoán công tác phí KHÔNG chịu thuế lưu theo NV (hồ sơ NV + import Excel + dialog Điều chỉnh override theo tháng + phiếu lương + export Excel có cột Công tác phí), tự áp dụng tháng kế tiếp nếu không đổi; trang Cấu hình lương: cột "Hiệu lực từ → đến" (bản cũ kết thúc ngày trước effective_date bản mới, bản mới nhất = hiện hành) + nút SỬA bản cấu hình (updateSalaryConfig, audit trigger ghi). Email alert (010/014 + Resend) giữ tuỳ chọn, KHÔNG cần bật) |

### Supabase CLI — cách login

Supabase CLI phải dùng **Personal Access Token** (không dùng browser vì Edge/Chrome khác tài khoản):
1. Vào https://supabase.com/dashboard/account/tokens (Chrome, đã login manhcuong.forever@gmail.com)
2. **Generate new token** → No expiry → Copy
3. Chạy: `supabase login --token <token>`

> Token hiện tại đã tạo (No expiry). Nếu mất: tạo token mới theo bước trên.
> Token nhạy cảm — lưu trong CLAUDE.md (đã gitignore), KHÔNG lưu ở đây.

---

## II. TRẠNG THÁI HIỆN TẠI (quan trọng nhất)

### Migrations DB

| Migration | Trạng thái |
|---|---|
| 001 initial_schema | ✓ Applied |
| 002 rls_policies | ✓ Applied |
| 003 seed_data | ✓ Applied |
| 004 salary_records_constraints | ✓ Applied |
| 005 audit_triggers | ✓ Applied |
| 006 audit_optimize | ✓ Applied |
| 007 log_cleanup_cron | ✓ pg_cron đã enable (extension có sẵn). Lịch job dọn log: chưa xác minh — kiểm tra `SELECT * FROM cron.job` nếu cần |
| 008 tnvk_promotion_cron | ⚠ **KHÔNG áp trên DB này** — phát hiện ca 21A: `check_upcoming_promotions` + `recalc_tnvk_for_top_grade` từng thiếu (trang Nâng bậc/Dashboard KPI lỗi). Đã khôi phục **an toàn** qua 013 + 014 |
| 009 escalated_lockout | ✓ Applied ca 17A — cột `lockout_count` trong bảng `users` |
| 010 cron_email_alert | ⚠ **KHÔNG áp trên DB này** — bản pg_net gửi email đã gộp vào 014. Muốn bật email: DBA set GUC `app.service_role_key` (không commit key) |
| 011 salary_trend_rpc | ✓ Applied ca 19A — RPC `get_salary_trend(p_months)` |
| 012 rpc_role_guards | ✓ Applied ca 21A — guard role `check_upcoming_promotions`/`get_salary_trend` (chặn anon+user), audit UPDATE `users`, trigger chặn sửa chấm công `locked` |
| 013 rpc_guard_fix | ✓ Applied ca 21A — chặn anon triệt để (`REVOKE ... FROM anon`) + fix lỗi kiểu `get_salary_trend` (varchar→text) |
| 014 tnvk_cron_secure | ✓ Applied ca 21A — `recalc_tnvk` (chỉ service_role) + `run_monthly_tnvk_promotion_job` (pg_net) + lịch cron `v75_monthly_tnvk_promotion` |
| 015 recalc_revoke_anon | ✓ Applied ca 21A — revoke `recalc_tnvk` khỏi `anon` (Supabase default privileges cấp trực tiếp cho anon) |
| 016 khoan_dien_thoai_cong_tac_phi | ✓ Applied ca 21B (qua `supabase db query --linked` + `migration repair 016`) — `employees.khoan_dien_thoai/khoan_cong_tac_phi`, `salary_records.cong_tac_phi`, trigger protect_approved bổ sung cong_tac_phi |
| 017 update_my_contact | ✓ Applied 2026-07-16 (`db push --linked`) — RPC `update_my_contact` cho NV tự sửa SĐT/email (A4 v0.18). Verify grants: authenticated/postgres/service_role, KHÔNG có anon |
| 018 log_logout | ✓ Applied 2026-07-17 (`db push --linked`) — RPC `log_my_logout` ghi log đăng xuất (D2 v0.19). Verify grants: authenticated/postgres/service_role, KHÔNG có anon |
| 019 chat_pinned_notes | ✓ Applied 2026-07-17 (`db push --linked`) — Module 6 GĐ1: 4 bảng chat/ghim + RLS + RPC (`chat_delete_message`, `chat_unread_counts`) + realtime publication `chat_messages` + seed 9 kênh + trigger tự tạo kênh phòng mới + audit `pinned_notes`. Verify grants: KHÔNG có anon |
| 020 chat_phase2 | ✓ Applied 2026-07-17 (`db push --linked`) — Module 6 GĐ2: `chat_reactions` (realtime, replica identity full) + `note_acks` + `pinned_notes.require_ack` + cột đính kèm `chat_messages.attachment_*` + bucket `chat-attachments` (private 5MB, storage policy theo kênh qua helper `chat_can_access_channel`) + RPC `chat_edit_message`. Verify: bucket/policies/grants OK, KHÔNG có anon |
| 021 news_posts | ✓ Applied 2026-07-18 (`db push --linked`) — Bản tin: `news_posts` (RLS: authenticated đọc, admin ghi) + audit + bucket `news-images` (private 5MB) + **vá bảo mật REVOKE anon** trên 6 bảng Module 6 (policy nhánh general/all lọt anon key). Verify E2E: anon curl → permission denied |
| 022 news_category | ✓ Applied 2026-07-18 (`db push --linked`) — `news_posts.category` (chinh_quyen\|dang\|cong_doan, default chinh_quyen) + index |
| 023 leave_requests | ✓ Applied 2026-07-18 — Nghỉ phép: `employees.phep_nam_dinh_muc` (92 NV = 12) + `leave_requests` (RLS NV/TP/admin) + RPC `leave_decide` (chặn vượt định mức) + `leave_balance` + audit. KHÔNG anon |
| 024 chat_dm_mentions | ✓ Applied 2026-07-18 — Chat GĐ3: type 'dm' + `chat_can_access_channel` nguồn sự thật duy nhất (DM chỉ 2 thành viên) + `chat_messages.mentions` + RPC `chat_open_dm`/`chat_directory`. KHÔNG anon |
| 025 push_subscriptions | ✓ Applied 2026-07-18 — Web Push: bảng đăng ký thiết bị, RLS self. KHÔNG anon |
| 026 mia_payments | ✓ Applied 2026-09-22 (`db push --linked`) — Module 7 Thanh toán Mia: `mia_payment_batches` + `mia_fuel_items`/`mia_toll_items`/`mia_overnight_items` + `mia_invoice_files` (đính kèm PDF/XML) + bucket `mia-invoices` (private 15MB) + RPC `mia_batch_decide`/`mia_batch_mark_paid`/`mia_batch_totals` + trigger snapshot NV + validate nộp đợt. KHÔNG anon |
| 027 office_incoming_docs | ✓ Applied 2026-10-11 (`db push --linked`) — Văn phòng cá nhân: `office_doc_categories` (đầu mục + keywords) + `office_incoming_docs` (trigger done_at/updated_at, khoá owner) + bucket `office-docs` (private 20MB, thư mục = auth.uid()). RLS chỉ chủ sở hữu (admin cũng không xem). Không audit trigger (dữ liệu cá nhân). Verify: anon curl → permission denied |
| 028 office_doc_replies | ✓ Applied 2026-10-11 — file văn bản trả lời gắn văn bản đến (bucket office-docs, <uid>/replies/...), RLS owner. Verify: anon → permission denied |
| 029 muc_luong_hd235 | ✓ Applied 2026-10-11 — cột `salary_config.muc_luong_hd235` + phiên bản cấu hình 2026-10-01 (LCS 2.530.000, HĐ 235 = 5.500.000) |
| 030 daily_attendance | ✓ Applied 2026-10-11 — attendance_sites/holidays/checkins/daily/sync_config + checkin_identity_map; RPC attendance_check_in, checkin_import_rows, checkin_map_identity, checkin_sync_secret_ok; pg_net; Vault secret `checkin_sync_secret`; cron `v75_checkin_gsheet_sync` 30' (đã gỡ ở 031). Verify: anon bị chặn mọi bảng/RPC |
| 031 checkin_to_daily | ✓ Applied 2026-10-21 — trigger `trg_checkin_to_daily`: điểm danh hợp lệ → ô công ngày 'X' nếu trống (không ghi đè nhập tay) + backfill + tắt cron/sync Google Sheet |
| 032 page_access | ✓ Applied 2026-10-21 — bảng `page_access` (roles/allow_users/deny_users), RLS đọc authenticated, ghi admin_he_thong. KHÔNG anon |
| 033 checkin_antifraud | ✓ Applied 2026-10-22 — IP mạng cơ quan (`attendance_sites.allowed_ips`, đọc header `cf-connecting-ip`; KHÔNG dùng x-forwarded-for vì client khai giả được) + `device_id`/`client_ip`/`flags` (shared_device, new_device) trên attendance_checkins. Trụ sở 1 = 116.96.46.120 |
| 034 checkin_strict_toggle | ✓ Applied 2026-10-22 — `attendance_sync_config.strict_checkin` (đang TẮT theo user: máy tính dùng GPS như cũ) |
| 035 checkin_remote | ✓ Applied 2026-10-22 — điểm danh ngoài chờ duyệt: RPC `attendance_check_in_remote` + `attendance_remote_decide` + hàm cờ chung `attendance_device_flags` |
| 036 employee_dept_history | ✓ Applied 2026-10-22 — lịch sử công tác theo tháng + RPC `employee_transfer`/`employee_transfer_delete` + trigger + dựng lại từ activity_logs |
| 037 dept_history_tp_read | ✓ Applied 2026-10-22 — TP đọc đủ lịch sử NV từng thuộc phòng mình (`employee_ever_in_dept`) |
| 038 guard_shift_book | ✓ Applied 2026-10-23 — Sổ giao ca bảo vệ `guard_shift_logs` + RPC `guard_shift_sign` + trigger khoá sau ký; quyền `is_guard_book_user`/`is_guard_book_commander` |
| 039 user_dept_follow_transfer | ✓ Applied 2026-10-23 — đổi phòng NV ⇒ users.department_id (vai trò user) đổi theo; cron `v75_sync_employee_depts` 17:10 UTC |
| 040 guard_roster | ✓ Applied 2026-10-23 — Lịch trực bảo vệ `guard_rosters` + RPC `guard_roster_members` |
| 041 guard_roster_links | ✓ Applied 2026-10-24 — RPC `guard_roster_leaves` + `guard_roster_to_daily` |
| 042 tms_master_data | ✓ Applied 2026-10-24 — TMS GĐ1 Danh mục nền (19 bảng, `tms_user_roles`, RLS, RPC bảng giá/đổi đội/`tms_driver_can_drive`) |
| 043 tms_pickers | ✓ Applied 2026-10-24 — RPC `tms_fleet_employees`, `tms_drivers_bulk_from_employees`, `tms_user_directory` |
| 044 tms_vehicle_tech | ✓ Applied 2026-10-24 — TMS GĐ2A giấy tờ/bảo dưỡng/số km/định mức/cảnh báo + cron `v75_tms_daily` 00:20 VN |
| 045 tms_odo_photo_upload | ✓ Applied 2026-10-24 — Đội xe tải ảnh đồng hồ km |
| 046 tms_dispatch | ✓ Applied 2026-10-25 — TMS GĐ3 yêu cầu/lệnh/gán xe-lái/đoàn khách/timeline (rollback 39/39) |
| 047 tms_driver_app | ✓ Applied 2026-10-26 — TMS GĐ4 nhật ký chuyến/ảnh/chi phí/sự cố/xác nhận + payment_locked (rollback 28/28) |
| 048 tms_driver_helpers | ✓ Applied 2026-10-26 — RPC danh mục kiểm tra xe + id sự kiện cho lái |
| 049 salary_history | ✓ Applied 2026-11-01 — thêm phòng LUAN_CHUYEN "Phòng Luân chuyển" + NGHI_CHO_VIEC "Nghỉ chờ việc"; bảng `employee_salary_history` (diễn biến lương) + trigger 2 chiều với employees (mốc ≤ hôm nay = lương hiện tại; sửa trực tiếp hồ sơ ⇒ mốc "Cập nhật") + cron `v75_sync_salary_history` 00:15 VN áp mốc hẹn ngày; backfill 83 mốc Khởi tạo không đổi dữ liệu NV (rollback 14/14, anon bị chặn) |
| 050 bonus_lists | ✓ Applied 2026-11-01 — `bonus_batches` + `bonus_items` (danh sách chi thưởng lễ Tết, chốt ⇒ khoá sửa, NV xem khoản của mình khi đã chốt) (rollback 9/9, anon bị chặn) |
| 051 tms_repair_enum | ✓ Applied 2026-11-10 — `tms_alert_type` thêm `repair` (tách riêng vì giá trị ENUM mới không dùng được trong cùng giao dịch) |
| 052 tms_repair | ✓ Applied 2026-11-10 — TMS GĐ2B: `parts`, `repair_orders` (trạng thái chỉ đổi qua RPC), `repair_quotes`/`repair_quote_items` (trigger khoá khi đã trình + tính cờ chống khai khống), `repair_files` (SHA-256 unique, file phải có trên bucket), `part_stock_moves` (chỉ thêm, tồn không âm, giá xuất bình quân), `vendors.kinds`, 16 RPC `tms_repair_*`/`tms_part_*`, `tms_repair_alerts` trong `tms_daily_job`; thay `tms_maintenance_record_apply` (phiếu BD từ phiếu sửa không ghi km 12:00). Rollback 49/49; anon bị chặn (REST 42501 trên 6 bảng + RPC) |
| 053 auth_hardening | ✓ Applied (2026-11-19) — vá khẩn leo thang quyền users + auth_verify_password cho đăng nhập phía máy chủ |
| 054 party_foundation | ✓ Applied 2026-11-23 — Module 9 (Đảng bộ) GĐ1 nền: chi bộ, đảng viên, vai trò Đảng |
| 055 party_announcements | ✓ Applied 2026-11-23 — Module 9 GĐ2: thông báo, đề trắc nghiệm/tự luận (máy chủ chấm), bài nộp, file, nhật ký xem file |
| 056 party_branches_admin_view | ✓ Applied 2026-11-23 — 3 chi bộ thật, chức vụ cấp ủy, admin được xem, cấp Bộ không xem |
| 057 party_roles_list | ✓ Applied 2026-11-23 — RPC danh sách cấp ủy |
| 058 party_review_reports | ✓ Applied 2026-11-23 — Module 9 GĐ3: theo dõi, kiểm tra/duyệt bài, lịch sử duyệt, báo cáo chi bộ lên Đảng ủy |
| 059 party_overview_documents | ✓ Applied 2026-11-23 — Module 9 GĐ4: tổng quan Đảng ủy, Văn bản & Nghị quyết + theo dõi đã đọc |
| 060 party_public_posts | ✓ Applied 2026-11-23 — Module 9 GĐ5: tin Cổng công khai + RPC đọc cho anon + bucket công khai party-public |
| 061 party_council_reports | ✓ Applied 2026-11-23 — Module 9 GĐ6: chốt số liệu báo cáo định kỳ |
| 062 party_public_cover_cleanup | ✓ Applied 2026-11-23 — vá quyền xoá/đọc ảnh bìa party-public |

> **Cách áp migration ca 29:** `supabase db query --linked -f <file>` rồi `supabase migration repair <số> --status applied --linked`. Trước khi áp: chạy thử cả file trong `begin; … rollback;` có giả lập vai trò bằng `set_config('request.jwt.claims', …)` + `set_config('role','authenticated', true)`. `supabase db query` chỉ trả kết quả câu lệnh CUỐI — gom kết quả kiểm tra vào bảng tạm rồi select ở cuối.

> **Lịch sử migration CLI:** trước ca 21A remote history RỖNG (001–011 áp thủ công qua SQL Editor, không track). Ca 21A đã `supabase migration repair --status applied 001..011` rồi `db push` 012–015 → nay `supabase migration list` khớp local↔remote.
>
> **⚠ Cảnh báo phân quyền RPC:** mọi function `SECURITY DEFINER` mới trong `public` bị Supabase default-privileges cấp EXECUTE **trực tiếp cho `anon` + `authenticated`**. Phải `REVOKE ... FROM anon, authenticated, PUBLIC` tường minh (không chỉ PUBLIC) rồi GRANT lại cho đúng role.

### Edge Functions (Supabase)

| Function | Trạng thái | Ghi chú |
|---|---|---|
| admin-create-user | ✓ Deployed | verify_jwt=true |
| admin-delete-user | ✓ Deployed | verify_jwt=true |
| admin-reset-password | ✓ Deployed ca 17A | verify_jwt=true · có audit log |
| auth-lockout | ✓ Deployed 2026-07-17 (v0.19) | --no-verify-jwt · escalated lockout 5'/15'/60' · ghi log login.users success/failed/locked |
| send-promotion-alert | ✓ Deployed ca 17A | --no-verify-jwt · gọi Resend API |
| send-push | ✓ Deployed 2026-11-10 (v0.48 — thêm 4 sự kiện `tms_repair_*`) | verify_jwt=true · Web Push npm:web-push · VAPID secrets (VAPID_PUBLIC_KEY/PRIVATE_KEY/SUBJECT — giá trị trong CLAUDE.md) · tự suy người nhận từ DB, chặn giả mạo · v0.45: thêm sự kiện `tms_assignment` (người gán/đổi/huỷ gọi → lái chính/phụ; không ghi tên đoàn) · v0.46: `tms_driver_reject`, `tms_checklist_fail`, `tms_incident` (lái gọi → Đội xe/BDSC/KHKD); lệnh mới mở /lai-xe |
| tms-notify | ✓ Deployed 2026-11-10 (v0.48 — thêm loại `repair`) | --no-verify-jwt · cron 00:20 VN (header x-cron-secret = vault `tms_cron_secret`) hoặc admin_he_thong chạy tay · push gộp theo vai trò TMS/đội + email tóm tắt Resend tới ALERT_EMAIL_TO |

### Secrets Supabase (đã set)

| Secret | Giá trị | Ghi chú |
|---|---|---|
| SUPABASE_SERVICE_ROLE_KEY | (lấy ở Project Settings → API) | Dùng bởi admin Edge Functions |
| RESEND_API_KEY | (lấy ở resend.com/api-keys) | Dùng bởi send-promotion-alert |
| ALERT_EMAIL_TO | manhcuong.forever@gmail.com | Email nhận cảnh báo nâng bậc |
| ALERT_EMAIL_FROM | onboarding@resend.dev | Email gửi đi (Resend test domain) |

> Giá trị thực của key nhạy cảm: lưu trong CLAUDE.md (gitignore).

### Lệnh deploy nhanh

```powershell
# Frontend
.\deploy.ps1 -Frontend

# Edge Function cụ thể
.\deploy.ps1 -Functions "send-promotion-alert"

# Cả hai
.\deploy.ps1 -Frontend -Functions "auth-lockout,admin-reset-password"
```

---

## III. 8 DEMO USER

| CCCD | Role | Phòng |
|---|---|---|
| 001199000001 | admin_he_thong | TCHC_VP |
| 001199000002 | admin_luong | KTTC |
| 001199000003 | truong_phong | KTTC |
| 001199000004 | truong_phong | KHKD |
| 001199000005 | user | KTTC |
| 001199000006 | user | KHKD |
| 001199000007 | user | DX_NGHIADO |
| 001199000008 | user | TCHC_BV |

Mật khẩu lần đầu: `8888V75` (đăng nhập lần đầu sẽ buộc đổi).

---

## IV. KIẾN TRÚC MODULE

### Module 1 — Auth & nền tảng
Login bằng CCCD → email `cccd@v75.local`. Lockout server-side qua Edge Function `auth-lockout` (escalated: 5'/15'/60'). Cache AuthProfile localStorage → F5 nhanh kể cả cold start.

### Module 2 — CRUD nghiệp vụ
DepartmentsPage · EmployeesPage (20+ trường, **hard delete có kiểm tra FK**) · ConfigPage (versioned salary_config) · UsersPage (tạo/xoá/reset password/lock).

### Module 3 — Chấm công
AttendancePage: 4 khối (Office/Security/Technician/Driver). Workflow: draft → pending → locked. Driver (RULE-06): 2 nguồn truong_phong + admin_luong phải khớp 11 chỉ tiêu (tolerance 0.001). **Mở chốt** (locked→draft): chỉ admin_luong/admin_he_thong. **Xoá bảng công**: toàn bộ phòng+tháng+khối.

### Module 4 — Bảng lương
SalaryPage + PayslipPage. Workflow: draft → pending → approved → cancelled. Trigger DB chặn sửa sau approved. Thuế TNCN lũy tiến TT 111/2013. **Xoá bảng lương**: từng dòng hoặc cả tháng (kể cả approved — chỉ admin).

### Module 5 — Tiện ích
- `/logs` — Nhật ký hoạt động (filter + paginate 50 + dialog JSON) · Xuất CSV
- SalaryPage — Xuất Excel (SheetJS)
- PayslipPage — Xuất PDF (jsPDF + html2canvas A5)
- `/promotions` — Nâng bậc TNVK (đơn lẻ + hàng loạt) · Gửi email cảnh báo (Resend)
- `/reports` — Báo cáo tổng hợp (BarChart theo phòng + LineChart xu hướng nhiều tháng) · Xuất Excel 2 sheet

### Audit log
Server-side hoàn toàn qua Postgres trigger `trg_audit_<table>` (migration 005+006). Client không gọi logActivity. Các Edge Function ghi thêm audit cho: tạo user, xoá user, reset password, gửi email, cron TNVK.

---

## V. KIẾN TRÚC FILE

```
src/
├── App.tsx                   Router + route guard
├── contexts/AuthContext.tsx  Auth + cache localStorage
├── lib/
│   ├── api.ts                CRUD tập trung (không gọi supabase trực tiếp từ page)
│   ├── supabase.ts           Client + fetch timeout 20s
│   ├── payroll.ts            Tính lương + thuế TNCN
│   ├── payroll.test.ts       Vitest 13 test (npm run test) — v0.19
│   ├── excel.ts              Xuất Excel (SheetJS) + CSV
│   ├── pdf.ts                Xuất PDF (jsPDF + html2canvas)
│   ├── theme.ts              Dark mode (v0.18) · org.ts — tên/logo đơn vị
│   ├── types.ts              TypeScript types toàn dự án
│   └── log.ts                STUB no-op (audit đã server-side từ v0.4.0)
├── pages/                    19 page (v0.18–19 thêm: Income, AttendanceMy,
│                             Profile, Approvals, Security)
└── components/               Header · Sidebar · Layout · ProtectedRoute · ui/

public/                       logo.png · manifest.webmanifest · sw.js (PWA v0.19)

supabase/
├── migrations/               001–018 (tất cả ✓ applied — xem bảng mục II)
├── functions/
│   ├── _shared/cors.ts
│   ├── admin-create-user/
│   ├── admin-delete-user/
│   ├── admin-reset-password/
│   ├── auth-lockout/         (+ ghi log login.users từ v0.19)
│   └── send-promotion-alert/
└── scripts/seed-users.mjs    (không cần nữa — có UI tạo user)

.claude/settings.json         Permissions allowlist (npm, netlify, supabase)
deploy.ps1                    Script deploy tái sử dụng
CLAUDE.md                     Thông tin nhạy cảm + quy trình (gitignore)
```

---

## VI. LỊCH CA LÀM VIỆC (phiên 17+)

> Mỗi ca giữ context ≤ 75%. Đầu ca đọc file này, cuối ca cập nhật trạng thái.

| Ca | Nội dung | Context | Trạng thái |
|---|---|---|---|
| 17A | Deploy v0.12.0 + migration 009 + Edge Functions + secrets | ~25% | ✓ XONG |
| 17B | Permissions + CLAUDE.md + deploy.ps1 | ~32% | ✓ XONG |
| 18A | Fix timestamp UTC→VN (api.ts:461) + driver match batch upsert (api.ts:826) | ~45% | ✓ XONG |
| 18B | Cache salaryGrades module-level + promoteEmployee JOIN 1 query | ~42% | ✓ XONG |
| 19A | Migration 011: aggregate salary trend server-side (GROUP BY tháng) | ~55% | ✓ XONG |
| 19B | Skeleton loader Dashboard + KPI auto-refresh 5 phút | ~65% | ✓ XONG |
| 20A | Mobile responsive: sidebar hamburger + bảng scroll ngang | ~72% | ✓ XONG |
| 20B | Phân trang PromotionsPage + Export PDF báo cáo tổng hợp | ~70% | ✓ XONG |
| 20B+ | Xoá NV/bảng lương/chấm công (hard delete) · Mở chốt chấm công | ~85% | ✓ XONG |
| 21A | Rà soát toàn bộ mã nguồn + vá bảo mật RPC (012–015) + fix UTC config lương + siết reset lockout + deploy đủ 3 bước (DB/Edge/FE) + commit | ~80% | ✓ XONG |
| 21B | Nhập dữ liệu TCHC T6-2026: tạo 6 NV mới + update lương (cần CCCD) | — | ⏳ |
| 22 (2026-07-16→18) | **Phiên lớn v0.17.1→0.27.0**: dọn repo 47 file + lint sạch · nhóm A trải nghiệm NV (income/my-attendance/profile) + nhóm B (dark mode, logo thật, PWA) · nhóm C/D/E (so sánh kỳ, cảnh báo bất thường, /approvals, /security, log login/logout, vitest) · Module 6 chat GĐ1-3 (kênh + ghim → reaction/file/ack → DM/@mention) · Bản tin 3 khối · Nghỉ phép định mức · Web Push · vá bảo mật anon (021) · migrations 017–025 ✓ | — | ✓ XONG |
| 23 (2026-09-22) | **Module 7 Thanh toán Mia** trọn gói: /mia-payment (migration 026) + bóc tách hoá đơn PDF/XML + đính kèm tự điền dòng (3 bảng kê) + In/Tải PDF/Word/Excel (mẫu C24-HD/C17-HD/phí cầu đường, ExcelJS có style) + nhập file VETC/gửi xe cho Cầu đường + PWA iOS + sửa lỗi in bị cắt xén (v0.29.0→0.29.5). Môi trường build sandbox KHÔNG ổn định (esbuild/Node crash ngẫu nhiên hết bộ nhớ) — phải `rm -rf dist` + verify nội dung trước mỗi lần deploy. | ~cao (nhiều vòng) | ✓ XONG (còn 1 TODO chưa test tay) |
| 24 (2026-09-22) | Verify tay v0.29.5 (đăng nhập thật, xác nhận hết lỗi cắt xén) → **v0.30.0**: gộp hoá đơn đính kèm làm phụ lục PDF/In cho riêng bảng kê Xăng dầu (`buildElementPdf` tách khỏi `exportElementToPdf` trong pdf.ts, `exportFuelPdfWithInvoices`/`printFuelWithInvoices` trong miaExport.ts, render qua pdfjs-dist). Test tay đầy đủ bằng trình duyệt (tạo đợt thử + đính kèm PDF test + bấm Tải PDF/In, xoá đợt thử sau khi xong). NV báo lại 2 lỗi ngay sau đó → **v0.30.1**: fix bóc tách XML sai số tiền x100 (`parseXmlMoney` mới, tách khỏi `parseVnMoney` dành cho PDF) + đổi phụ lục XML từ liệt kê tên file sang bảng dữ liệu đầy đủ, dùng bảng DOM thật cho nhánh In (không rasterize, tránh lặp lại lỗi cắt trang). Test tay bằng file XML mẫu có số thập phân thật + kiểm tra DOM phụ lục qua stub `window.print`. | ~55% | ✓ XONG |
| 29 (2026-10-22→24) | **v0.37.0 → v0.42.1** (10 bản, migrations 033–041): lưới chấm công ngày kẻ đậm + T7 vàng/CN cam · chống điểm danh hộ (IP cơ quan, mã thiết bị, cờ cảnh báo; công tắc kiểm soát chặt đang TẮT) · điểm danh ngoài chờ TP duyệt · lịch sử công tác theo tháng (bảng lương/chấm công tháng cũ không mất NV đã chuyển; phòng tài khoản NV tự đổi theo) · **Sổ giao ca bảo vệ** /guard-shift · **Lịch trực bảo vệ** /guard-roster (xếp xoay ca, tự điền P từ đơn nghỉ, chuyển sang chấm công) · fix từ chối đơn nghỉ + `errorText()` hiện đúng lỗi Supabase ở 113 chỗ. Mọi migration đều chạy thử rollback trước khi áp. CHƯA verify UI thật (không đăng nhập được). | — | ✓ XONG |
| 25 (2026-09-23) | NV báo tiếp 2 lỗi + 2 yêu cầu mới → **v0.31.0**: (1) fix đơn vị bán PDF đọc sai — viết lại `pdfToText()` dựng lại xuống dòng thật theo toạ độ Y của text-item pdfjs (trước đó nối hết thành 1 dòng khiến regex nuốt nhầm dòng khác); (2) fix XML không ra số lít — `findFuelSoLuongXml()` ghép SLuong+DVTinh cùng dòng hàng, lọc đơn vị "lít"; (3) font Times New Roman cỡ 14 cho In + Tải Word (không đụng bản xem trước/Tải PDF); (4) `exportFuelWordWithInvoices()` gộp hoá đơn đính kèm vào file Word (ảnh cho PDF, bảng dữ liệu cho XML) — giống PDF/In, chỉ Xăng dầu. Test qua console `import()` module trực tiếp (không cần đăng nhập) xác nhận regex + so_luong + CSS Word đều đúng; KHÔNG test được qua click UI thật (mất session đăng nhập cache, không có mật khẩu) — đề nghị V75 tự bấm thử Tải Word/In có đính kèm PDF thật 1 lần. Phát hiện thêm: máy build KHÔNG có pagefile — build liên tục OOM, phải tắt tạm `sourcemap` trong vite.config.ts cho lần build rồi trả lại nguyên trạng trước khi commit. | ~50% | ✓ XONG (còn 1 TODO: V75 tự verify UI thật) |

### ⛔ TẠM DỪNG DEPLOY FRONTEND (quyết định user 2026-10-11)

- Netlify hết credit tháng → user quyết định **tạm dừng deploy**, sang ngày mới mới deploy.
- Từ giờ **làm & kiểm tra trên localhost:5173** (`npm run dev` / preview `vite-dev` trong `.claude/launch.json`). KHÔNG chạy `netlify deploy` cho tới khi user bảo deploy.
- Khi được phép deploy: `npm run typecheck && npm run test && npm run build && netlify deploy --prod --dir=dist` — đưa lên **v0.35.0 trở đi** (gồm `netlify.toml` `geolocation=(self)` bắt buộc cho điểm danh GPS). Nếu vẫn báo "Account credit usage exceeded" → hỏi user nạp credit / chờ / đổi hosting.
- DB migration + Edge Function vẫn deploy được bình thường (Supabase không liên quan Netlify credit).
- **2026-10-21 (v0.36.0):** build sẵn sàng (typecheck/test 50/50/build OK) nhưng `netlify deploy --prod` báo **`JSONHTTPError: Forbidden`** ở bước tạo deploy production (draft vẫn tạo được) — nghi Netlify chặn production do usage/credit dù API báo credits used 0. Cần user mở https://app.netlify.com → Team MRC → Usage & billing kiểm tra. Lần 2 (sau khi user báo đã nạp) chạy `--no-build` ra lý do rõ: **"Account credit usage exceeded - new deploys are blocked until credits are added"** (403). Mẹo: dùng `--no-build` để thấy thông điệp lỗi đầy đủ. Live vẫn là bản 11/10 (chưa có điểm danh).
- v0.36.0 gồm: điểm danh theo tài khoản → tự X công ngày (mig 031), bỏ Google Sheet/Excel, trang /permissions phân quyền trang (mig 032), nút tạo TK hàng loạt. Đã áp 031+032. Đã tạo 77 TK NV (CCCD / 8888V75, buộc đổi MK) bằng `supabase/scripts/create-employee-accounts.mjs` → 81/81 NV đang làm việc có TK.
- Edge Function `checkin-sync-gsheet` vẫn ACTIVE (cron đã gỡ) — có thể `supabase functions delete checkin-sync-gsheet`.

### ▶ VIỆC CÒN MỞ (Ca 33 làm tiếp)
**Ca 32 (2026-11-10) — v0.48.0 TMS GĐ2B** (mig 051–052 đã áp; LIVE 2026-11-10; thiết kế `docs/tms/GD2B_sua_chua_vat_tu.md`):
- ⏳ **12 câu hỏi mở** mục 10 tài liệu GĐ2B — quan trọng nhất: ngưỡng duyệt (đang [GIẢ ĐỊNH] ≤ 5 tr Trưởng trạm, > 5 tr BGĐ; gara ≥ 10 tr cần 2 báo giá — tham số `repair_approval_levels`, `repair_min_quotes` sửa ở Danh mục › Tham số); Trưởng trạm = tài khoản `truong_phong` có vai trò TMS `bdsc` (hàm `tms_is_bdsc_head`); Trạm có kho riêng hay quản trên MISA; tuổi thọ phụ tùng (15 dòng seed [GIẢ ĐỊNH] ở /tms/parts).
- Chưa verify UI bằng đăng nhập (đã verify: rollback 49/49 trên DB thật, anon bị chặn qua REST, typecheck/test 127/build, app khởi động sạch + nạp được 3 module mới trên localhost).
- Chưa thử thật: cảnh báo `repair` (chưa có phiếu nào — `tms_daily_job()` chạy được, trả 0); 4 sự kiện push sửa chữa; lập phiếu từ sự cố GĐ4 (DB chưa có lệnh/sự cố).
- Ảnh phụ tùng cũ/hoá đơn dùng ô chụp của trình duyệt (`capture="environment"`), CHƯA dùng camera trong app như GĐ4 → vẫn chọn được ảnh thư viện trên một số máy; đang dựa vào chặn trùng SHA-256. Nếu cần chặt hơn: dùng lại camera `src/components/driver`.
- Tab "Nhà xe" ở Danh mục vận tải vẫn liệt kê cả gara/NCC phụ tùng (ô chọn nhà xe của xe/lái đã lọc chỉ loại cho thuê xe).
- Thí điểm GĐ2B: admin cấp vai trò `bdsc` cho cán bộ Trạm (TP Trạm phải là `truong_phong`), `doi_xe` theo đội, `bgd`; BDSC thêm gara ở /tms/parts › Nhà cung cấp; nhập tồn đầu kỳ bằng "Nhập kho".
- Giai đoạn kế: **GĐ5** (đối soát, tạm ứng, quyết toán chuyến — cần file Quy chế chi tiêu nội bộ). Migration tiếp từ `053_`.

**Ca 31 (2026-11-01) — v0.47.0** (mig 049–050 đã áp; LIVE 2026-11-01):
- ⏳ **NỢ: user sẽ gửi MẪU QUYẾT ĐỊNH NÂNG LƯƠNG** chính thức → thay `buildSalaryDecisionHtml` trong `src/lib/salaryDecision.ts` (hiện là mẫu tạm, có dòng chú thích "Mẫu tạm" ở cuối bản in; dữ liệu QĐ đã đủ: số/ngày QĐ, bậc/hệ số cũ → mới, ngày hưởng).
- ⏳ **Mức chi thưởng lễ Tết chưa thống nhất** — trang /bonus đang dùng "mức mặc định" nhập tay mỗi đợt. Khi user chốt mức (theo phòng/chức vụ/thâm niên…) thì thêm quy tắc tính tự động.
- Giả định cần user xác nhận: (1) bản in chấm công C01a cột "Số công hưởng lương thời gian" = ngày đi làm (trừ Đ) + nghỉ hưởng lương P/L/H/R; "Ca đêm" = Đ; "BHXH" = Ô + TS; in ký hiệu của app (X…) chứ không đổi sang "+" như mẫu giấy. (2) Đầu trang in dùng "Bộ Ngoại giao" + GĐ "Hoàng Dũng" lấy từ mẫu (`PRINT_HEADER` trong `src/lib/org.ts`, CHƯA đổi `ORG.parentName` của phiếu lương). (3) "Lấy DS NV" ở /bonus bỏ qua phòng Luân chuyển / Nghỉ chờ việc. (4) 6 NV trạng thái `luan_chuyen` CHƯA chuyển sang phòng Luân chuyển (user tự chuyển ở Lịch sử công tác nếu muốn).
- Chưa verify UI bằng đăng nhập (chỉ verify DB rollback + render bản in chấm công/QĐ trên localhost).

0. **TMS (Module 8)** — chuẩn: `docs/TMS_PROMPT.md`; GĐ1 xong (v0.43.0). Việc tiếp:
   - Admin vào Vận tải › Danh mục › Phân quyền TMS **cấp vai trò** (KHKD, Đội xe theo đội, BDSC, KTTC, TCHC, BGĐ) — hiện chưa ai ngoài admin_he_thong thấy menu.
   - TCHC bấm "Tạo từ NV đội xe" (tạo 53 hồ sơ LX-001…), rồi "Nhập bằng lái Excel"; BDSC "Nhập Excel" 100 xe.
   - 11 câu hỏi mở ở mục 10 `docs/tms/GD1_danh_muc_nen.md` (vai trò, mẫu mã, biển xanh/NG, bảng giá hiện hành, VAT, quy đổi hạng bằng…).
   - Chưa verify UI thật bằng đăng nhập (chỉ verify DB bằng rollback + app khởi động sạch).
   - GĐ2A xong (v0.44.0): BDSC nhập giấy tờ (Excel) + "Áp cấp BD chuẩn" + km lần BD gần nhất; 9 câu hỏi mở mục 10 `docs/tms/GD2A_giay_to_bao_duong.md` (cấp BD thật, giấy tờ bắt buộc, dung sai 500 km, email từng cán bộ cần xác minh domain v75.io.vn trên Resend…).
   - tms-notify chưa thử gửi thật (chưa có cảnh báo/vai trò trên DB thật) — chỉ thử secret sai/đúng, 0 cảnh báo.
   - **Trước GĐ4 (app lái xe chụp ảnh trong trang):** hosting đang gửi `Permissions-Policy: camera=()` — phải đổi thành `camera=(self)` (file `.htaccess`/script deploy) thì getUserMedia mới chạy.
   - GĐ3 xong (v0.45.0): 10 câu hỏi mở mục 10 `docs/tms/GD3_dieu_van.md` (ai giao/gán lệnh, cách tính thời gian lái dự kiến, nghỉ giữa 2 lệnh, điều chéo khi QL 02 đội gán, ai xem danh tính đoàn…). Chưa verify UI bằng đăng nhập; push `tms_assignment` chưa thử gửi thật.
   - GĐ4 xong (v0.46.0) — **MVP TMS đủ (GĐ1+2A+3+4)**. 10 câu hỏi mở mục 10 `docs/tms/GD4_app_lai_xe.md` (danh mục kiểm tra xe, hạn 48h + mức phạt, mẫu phiếu giấy, nút gọi trưởng đoàn, máy lái dùng…). Chưa thử app trên điện thoại thật + đăng nhập thật (đã thử: hàng đợi IndexedDB, SHA-256, ô ký, camera báo lỗi rõ khi máy không có camera).
   - Thí điểm: cấp vai trò, tạo hồ sơ lái (Danh mục › Lái xe › Tạo từ NV đội xe), nhập giấy tờ xe, chạy thử 1 lệnh từ đầu đến cuối với 1 lái + điện thoại thật.
   - Giai đoạn kế theo lộ trình: **GĐ2B** (sửa chữa, vật tư, chống khai khống) rồi **GĐ5** (đối soát, tạm ứng — cần file Quy chế chi tiêu nội bộ).
1. **Chờ user báo tháng chuyển công tác thật** của Trương Huy Hoàng (TCHC→KTTC), Nguyễn Thị Bích Thuỷ (Nghĩa Đô→QL 02 Đội xe), Nguyễn Anh Dũng (Ngô Quyền→QL 02 Đội xe) — hiện đang ghi từ **T10/2026** (suy từ ngày đổi 30/9, user nói CHƯA đúng). Sửa: xoá mốc T10 + thêm mốc đúng (Nhân viên → Lịch sử công tác, hoặc RPC `employee_transfer`). Nguyễn Việt Cường TCHC→Trạm từ T6/2026 đã đúng.
2. **Verify tay UI thật** (cần đăng nhập — Claude không đăng nhập được vì đi qua Supabase production): /guard-shift, /guard-roster, điểm danh ngoài + khung duyệt, Lịch sử công tác ở hồ sơ NV, cờ thiết bị trên lưới chấm công, ô IP ở Cài đặt điểm danh, điểm danh GPS điện thoại, /permissions.
3. **Giả định chưa xác nhận:** chỉ huy duyệt sổ giao ca / lập lịch trực = TP phòng TCHC_BV hoặc TCHC_VP + admin; giờ ca 1/2/3 = 06–14 / 14–22 / 22–06 (HC 08–17). Nếu khác → sửa `is_guard_book_commander` (038) và `SHIFTS`/`ROSTER_CODES`.
4. Quyết định của user (KHÔNG tự đổi): công tắc "Kiểm soát chặt" điểm danh đang TẮT (bật lại ở Cài đặt → Điểm danh khi muốn dùng quy tắc IP); người duyệt vẫn tự duyệt được đơn nghỉ của chính mình (user chọn "giữ như cũ"); phòng TCHC_VP chưa có tài khoản TP.
5. Tài liệu Claude Docs "Sổ giao ca bảo vệ" (bản giấy) dừng ở phần Quy định — user chuyển sang làm trang web, chưa yêu cầu viết tiếp.
6. **Push GitHub** các commit 756e966 → 267ec98 (v0.37.0–0.42.1) cùng v0.36.0 khi user bảo (gộp commit remote trước, không force).
7. Việc cũ từ Ca 28 chưa rõ kết quả: ticket Nhân Hòa **TIC1084993** (gỡ chặn IP Viettel 171.224.180.131); user đổi mật khẩu cPanel + cập nhật `.env.deploy`; có thể xoá Edge Function `checkin-sync-gsheet`; khoá trang chưa xong ở /permissions trước khi phát link cho NV.
8. Gợi ý chưa làm (user chưa yêu cầu): thông báo push cho TP khi có điểm danh ngoài chờ duyệt; danh sách tính năng gợi ý theo phòng ban (điều xe, nhật trình, hồ sơ phương tiện, phiếu sửa chữa, tạm ứng…) đã tư vấn trong chat ca 29.

### 🏠 CHUYỂN WEB SANG NVMe HOSTING NHÂN HÒA (2026-10-21)
- Gói **NVMe Hosting STARTUP 2** · HOST059058 · máy chủ GiaRe-04 · IP `103.124.95.115` · cPanel user: xem `CLAUDE.md` (cPanel: https://gir04.nhanhoa.com:2083) · hạn 21/01/2027. Tên miền chính của hosting: `v75.gov.vn`.
- Deploy: `npm run build && npm run deploy` (scripts/deploy-ftp.mjs, FTPS, tự retry khi máy chủ ngắt kết nối; env `.env.deploy` gitignored, mật khẩu do user tự điền). `public/.htaccess` thay netlify.toml (HTTPS, SPA fallback, Permissions-Policy geolocation, no-cache index/sw, assets immutable).
- **Đã upload v0.36.0 (167 file)** → verify qua IP + Host v75.gov.vn: app 200, route SPA 200, header GPS + bảo mật đủ, asset cache OK.
- ⚠ **Chưa truy cập được từ ngoài:** `v75.gov.vn` chưa đăng ký (NXDOMAIN, .gov.vn cần hồ sơ cơ quan nhà nước); `v75.name.vn` cũng NXDOMAIN tại DNS gốc .vn và **chưa gắn vào hosting** (Host v75.name.vn trả site khác trên máy chủ chung). SSL hiện là chứng chỉ tự ký → cần AutoSSL khi tên miền chạy.
- Đổi mật khẩu trên cổng Nhân Hòa KHÔNG áp sang cPanel (mật khẩu cũ vẫn dùng) — đổi trong cPanel → Password & Security.
- Netlify (bản 11/10) vẫn chạy song song tới khi tên miền mới hoạt động.
- **2026-10-22: tên miền chạy chính thức `v75.io.vn`** (ORD2519646, hạn 22/10/2027, DNS zonedns.vn của Nhân Hòa). Bản ghi A `@` + `www` → 103.124.95.115 (tạo trên cổng khách hàng → Tên miền VN → DNS Record). User tự tạo domain trong cPanel (share document root public_html) + Run AutoSSL. Verify: app 200, route SPA 200, header GPS/bảo mật đủ. `.env.deploy` SITE_URL=https://v75.io.vn.
- **SSL chưa có:** gói không có AutoSSL (cPanel không có nút Run AutoSSL; Status báo "installed certificate does not cover this domain"). Đã gửi ticket **TIC1084990** (Phòng Kỹ thuật, 22/10/2026 19:03) nhờ bật AutoSSL/cấp SSL cho v75.io.vn + www. → **19:14 cùng ngày Nhân Hòa đã cấp Let's Encrypt cho v75.io.vn + www (hạn 20/01/2027, tự gia hạn qua AutoSSL).** Verify: http→https 301, app 200, route SPA 200, header GPS/bảo mật đủ, isSecureContext=true, không lỗi console. **v0.36.0 LIVE tại https://v75.io.vn.**
- Vào cPanel bằng **https://gir04.nhanhoa.com:2083** (cert hợp lệ) thay vì IP.
- Lỗi `ERR_CONNECTION_TIMED_OUT` từ 1 máy mạng Viettel (IP 171.224.180.131) trong khi máy khác vào được: DNS Viettel trả đúng IP → nghi tường lửa máy chủ chặn IP sau các lần đăng nhập cPanel sai. Gửi ticket **TIC1084993** (22/10/2026 20:05) nhờ gỡ chặn. Bài học: đăng nhập cPanel sai nhiều lần sẽ khoá cả web cho IP đó.
- Lưu ý cổng Nhân Hòa: nút "Đăng nhập Hosting" nhét mật khẩu cPanel vào URL (không an toàn) và dùng mật khẩu đổi trên cổng — mật khẩu này KHÔNG đồng bộ sang cPanel. Trình duyệt trong app chặn https://103.124.95.115:2083 (cert lỗi) → mở bằng trình duyệt ngoài (Start-Process).

### Backlog — TẠM KHÓA, gói vào bản update sau (quyết định 2026-07-17)

> Các mục dưới đây user chủ động hoãn. KHÔNG tự làm/deploy khi chưa có yêu cầu mới.

1. **Nhập dữ liệu TCHC T6-2026** (= dòng 21B ở trên) — chờ user cung cấp danh sách CCCD 6 NV mới.
2. **3 file mơ hồ ở root** chưa quyết giữ/xoá: `rollback_audit_test.sql` · `update phiên bản.ps1` · `V75_Prompt_Cho_Claude.md` — giữ nguyên hiện trạng.
3. **Letterhead phiếu lương** còn 2 trường trống trong `src/lib/org.ts`: `address` (địa chỉ đơn vị) + `parentName` (đơn vị chủ quản) — chờ user cung cấp.
4. **[Quan trọng — Ca 26 làm trước tiên] Verify tay UI thật v0.31.0**: đăng nhập thật (phiên Ca 25 mất session cache, không có mật khẩu để đăng nhập lại), mở 1 đợt Mia Xăng dầu có đính kèm hoá đơn PDF thật, bấm "Tải Word" + "In" xem có nhúng đúng ảnh hoá đơn + đúng font Times New Roman 14 không (logic đã test qua console/blob capture, nhưng bước render PDF→ảnh `renderPdfBlobToImages` không tự động hoá được qua UI click trong ca 25 do mất đăng nhập).

> Mục 4 cũ (gộp hoá đơn vào PDF Xăng dầu) + mục 5 cũ (verify tay v0.29.5) đã làm xong ở Ca 24 (v0.30.0) — xem dòng Ca 24 ở bảng trên.

---

## VII. CHANGELOG VERSION

| Version | Nội dung | Deploy |
|---|---|---|
| 0.1–0.2 | Module 1+2: Auth + CRUD | ✓ |
| 0.3.0–0.3.4 | Module 3+4: Attendance + Salary + hotfix batch/timeout | ✓ |
| 0.4.0–0.4.3 | Audit server-side + loadProfile parallel + cache localStorage | ✓ |
| 0.5.0 | /logs: Nhật ký hoạt động | ✓ |
| 0.6.0 | Xuất Excel + CSV + pg_cron log cleanup | ✓ |
| 0.7.0 | Xuất PDF phiếu lương + cron TNVK (migration 008) | ✓ |
| 0.8.0 | /promotions + Edge Function reset password + lockout server-side | ✓ |
| 0.9.0 | Edge Function admin-create-user + UI tạo tài khoản | ✓ |
| 0.10.0 | Edge Function admin-delete-user + audit log tạo/xoá user | ✓ |
| 0.11.0 | Nâng bậc hàng loạt + /reports báo cáo tổng hợp + biểu đồ | ✓ |
| **0.12.0** | Audit reset password · Escalated lockout · Email Resend · Xu hướng lương | ✓ |
| **0.12.1** | Fix timestamp UTC→VN filter nhật ký · Driver match batch upsert 1 request | ✓ |
| **0.12.2** | Bulk promote song song Promise.all · Skeleton loader 8 trang | ✓ |
| **0.12.3** | Cache salaryGrades module-level · promoteEmployee 2 round-trip (grades từ cache) | ✓ |
| **0.13.0** | Migration 011 RPC get_salary_trend · fetchSalaryTrend server-side GROUP BY | ✓ |
| **0.13.1** | Dashboard KPI cards (4 chỉ số) + skeleton loader + auto-refresh 5 phút | ✓ |
| **0.14.0** | Mobile sidebar hamburger · Phân trang PromotionsPage · Export PDF báo cáo | ✓ |
| **0.14.1** | Xoá nhân viên hard-delete · Xoá bảng lương/chấm công · Mở chốt chấm công | ✓ Live |
| **0.14.1** (hardening 21A) | Guard phân quyền RPC (chặn anon/user thường) · audit UPDATE users · trigger khoá chấm công locked · fix UTC config lương · siết reset lockout · khôi phục cron TNVK (008/010 thiếu) · fix kiểu get_salary_trend | ✓ Live |
| **0.28.0** | Dấu ấn tác giả Đàm Mạnh Cường: footer mọi trang + login + phiếu lương PDF + Excel Props + meta/console banner + LICENSE + logo chữ C độc quyền (author-logo.svg) | ✓ |
| **0.28.1** | Credit 2 dòng nhãn tiếng Anh "Software Author" + logo 3D chữ MC (khối cầu gloss, extrusion kim loại, kim cương vàng) | ✓ |
| **0.28.2–3** | Logo theo tuổi tác giả (Đinh Mão, mệnh Hỏa): cầu đỏ-cam lửa + mèo vàng maneki-neko ngồi trên MC (mắt cười, vòng cổ kim cương "Đ", đuôi cong) | ✓ Live |
| **0.29.0** | **Module 7 Thanh toán Mia** (migration 026): /mia-payment — 1 "đợt thanh toán"/lái xe gồm 3 bảng kê con (xăng dầu C24-HD, phí cầu đường, lưu đêm C17-HD) + tab Giấy đề nghị TT (C37-HD) tự tổng hợp = tiền nhiên liệu + lưu đêm − tạm ứng − vé cầu (khớp công thức file gốc); mỗi dòng kê có nút đính kèm hoá đơn PDF/XML (bucket `mia-invoices`); `src/lib/invoiceExtract.ts` bóc tách XML (dò tên thẻ ứng viên, không phụ thuộc nhà cung cấp) + PDF (`pdfjs-dist` đọc text + regex, luôn cần NV xác nhận); luồng draft→pending→approved/rejected→paid (RPC `mia_batch_decide`/`mia_batch_mark_paid`, TP đội/admin_luong duyệt, admin_luong đánh dấu đã trả) | ✓ Live |
| **0.29.1–2** | Sửa lỗi bóc tách PDF theo hoá đơn thật + đính kèm tự điền dòng mới (bỏ "Chứng từ khác") + đồng bộ sang Cầu đường/Lưu đêm + nút "In bảng kê" PDF cho cả 3 bảng kê | ✓ Live |
| **0.29.3** | PWA iOS (apple-mobile-web-app-capable) + in bảng kê Mia cô lập đúng khổ A4 + tải Word/Excel + nhập file VETC/gửi xe cho Cầu đường | ✓ Live |
| **0.29.4** | Đổi `xlsx`→`exceljs` cho xuất Excel bảng kê Mia — file có style thật (bold/viền/màu/khổ in A4 cố định), mở lên in luôn không cần chỉnh | ✓ Live |
| **0.29.5** | Sửa lỗi in/Tải PDF bảng kê Mia bị cắt xén do nằm trong Dialog giới hạn overflow — dùng clone gắn vào `<body>`. CHƯA test tay trên trình duyệt thật | ✓ Live (cần V75 tự kiểm tra lại) |
| **0.30.0** | Verify tay v0.29.5 xác nhận hết lỗi cắt xén, sau đó gộp hoá đơn đính kèm làm phụ lục PDF/In riêng cho bảng kê Xăng dầu (render qua pdfjs-dist, phụ lục text cho file XML không có hình) — đã test tay end-to-end trên trình duyệt | ✓ Live |
| **0.30.1** | Fix bóc tách XML sai số tiền x100 (dùng nhầm hàm parse của PDF cho số thập phân chuẩn XML) + đổi phụ lục XML từ liệt kê tên file sang bảng dữ liệu đầy đủ (Số hoá đơn/Ngày/Đơn vị bán/MST/Thuế/Tổng cộng) cho cả In và Tải PDF | ✓ Live |
| **0.31.0** | Fix đơn vị bán PDF đọc sai (dựng lại xuống dòng thật theo toạ độ Y trước khi regex, tránh nuốt nhầm sang dòng khác) + fix XML không ra số lít (ghép SLuong+DVTinh cùng dòng hàng, chỉ nhận đơn vị "lít") + font Times New Roman cỡ 14 cho In/Word + gộp hoá đơn đính kèm vào file Word (giống PDF/In, chỉ Xăng dầu) | ✓ Live |
| **0.37.0** | Chống điểm danh hộ: IP mạng cơ quan + mã thiết bị + cờ shared_device/new_device; lưới chấm công ngày kẻ đậm (mig 033) | ✓ Live |
| **0.37.1** | Công tắc "Kiểm soát chặt" điểm danh, mặc định TẮT (mig 034) | ✓ Live |
| **0.38.0** | Điểm danh ngoài (công tác/đi đoàn/đi họp/cho thuê/khác) chờ TP duyệt (mig 035) | ✓ Live |
| **0.38.1** | Lưới chấm công ngày: T7 vàng, CN cam, chú thích màu | ✓ Live |
| **0.39.0** | Lịch sử công tác theo tháng — bảng lương/chấm công tháng cũ giữ NV đã chuyển phòng/đã nghỉ (mig 036–037) | ✓ Live |
| **0.40.0** | Sổ giao ca bảo vệ /guard-shift: 4 phần, ký 3 bên, xuất TXT/JSON, in A4 (mig 038) | ✓ Live |
| **0.40.1** | Phòng tài khoản NV tự đổi theo chuyển công tác + cron đồng bộ hằng ngày (mig 039) | ✓ Live |
| **0.41.0** | Lịch trực bảo vệ /guard-roster: xếp xoay ca, quân số, công bố, in A4 ngang (mig 040) | ✓ Live |
| **0.42.0** | Lịch trực tự điền P từ đơn nghỉ đã duyệt + chuyển sang chấm công (mig 041) | ✓ Live |
| **0.42.1** | Fix từ chối đơn nghỉ báo "Không xử lý được đơn" + `errorText()` hiện đúng lỗi Supabase toàn web | ✓ Live |
| **0.43.0** | Module 8 TMS GĐ1 — Danh mục vận tải /tms/catalog (mig 042–043) | ✓ Live |
| **0.44.0** | TMS GĐ2A — Kỹ thuật xe /tms/fleet + cảnh báo + tms-notify (mig 044–045) | ✓ Live |
| **0.45.0** | TMS GĐ3 — Yêu cầu & lệnh /tms/orders, Điều xe /tms/dispatch, push báo lệnh (mig 046) | ✓ Live |
| **0.46.0** | TMS GĐ4 — App lái xe /lai-xe (offline, camera trong app, ký xác nhận) + theo dõi sự cố/xác nhận (mig 047–048) | ✓ Live |
| **0.47.0** | Phòng Luân chuyển + Nghỉ chờ việc · Diễn biến lương trong hồ sơ NV (lương hiện tại tự cập nhật, hạn nâng lương kế tiếp nối cảnh báo cũ, in QĐ nâng lương mẫu tạm) · In/tải Excel bảng chấm công theo mẫu C01a · Danh sách chi thưởng /bonus (mig 049–050) | ✓ Live |
| **0.48.0** | TMS GĐ2B — Sửa chữa /tms/repairs (báo giá, duyệt theo ngưỡng, cờ chống khai khống, nghiệm thu 2 bên), Phụ tùng & kho /tms/parts, push sửa chữa (mig 051–052) | ✓ Live |

---

## CHỐT BẢNG CHẤM CÔNG 2 BÊN + BỘ IN THANH TOÁN LƯƠNG (2026-12-19, ĐÃ áp DB 065–066, ĐÃ deploy v75.io.vn, CHƯA commit)

- Luồng: BCC ngày → đơn vị + TCHC cùng xác nhận → tổng hợp công tháng → bảng lương. Bắt buộc từ tháng 2026-11.
- Migration `065_attendance_month_close.sql`: bảng `attendance_month_close`, RPC `attendance_close_confirm` / `attendance_close_reopen`, trigger khoá `attendance_daily` và chặn ghi `salary_records` khi chưa chốt. Test rollback 22/22. Đã áp.
- Code: `src/lib/attendanceClose.ts`, `src/lib/payrollReports.ts`, `src/components/AttendanceCloseBar.tsx`, `src/components/PayrollPrintPanel.tsx`, trang `/salary-print`.
- Bộ in: BCC, tổng hợp công, bảng lương (từng đơn vị); ngân hàng, thuế TNCN, tổng hợp đơn vị (toàn Trung tâm). Khối lao động = ngạch 235, còn lại là khối viên chức; luôn in riêng.
- Công thức lương mới từ 2026-11 (`src/lib/payroll202611.ts`, gọi qua `computePayrollForMonth`; tháng cũ vẫn dùng `payroll.ts`): lái xe PA 03 (hệ số loại xe, thưởng công K từ công 13), thuế 5 bậc, ăn trưa 35.000/770.000, km 1.500, bảo vệ dưới 14 công không đóng BH, lễ đi làm +300% (trạm +200%), lượt hỗ trợ/trực KT nhập ở nút Điều chỉnh.
- Ký hiệu + quy tắc tổng hợp từ 2026-11: `src/lib/attendanceRules.ts` (thêm xĐ, NC, BV, CK, NB; VĐ của trạm); in BCC qua `src/lib/attendancePrint.ts`.
- Migration `066_payroll_rules_2026_11.sql`: cột công mới, cấu hình lương hiệu lực 2026-11-01, ngày lễ 24/11. Đã áp cùng 065 trong một giao dịch ngày 2026-12-19.
- Đối chiếu thực lĩnh với Sheet T11: 79/81 người khớp (sai số ≤ 1 đồng). 2 lái xe MIA (ND, NQ) lệch 35.000 đ vì Sheet nhập tay 30 công MIA, BCC là 29 M + 1 L.
- Trang Tổng hợp công (`AttendancePage.tsx`) hiện đủ cột mới từ 2026-11; tháng cũ giữ cột cũ.
- Còn thiếu: hồ sơ NV trên web chưa có số tài khoản, khoán ĐT/CTP của lái xe và trạm.
- Quyền file đã sửa (CUONGDAM\HP có quyền ghi cả thư mục); `npm run build` chạy bình thường.
- Sao lưu: `G:\Data\V75-Backup\backup.log` và `LAST_STATUS.txt` HP chỉ đọc ⇒ từ 2026-12-14 script dừng ngay sau bước dump DB (LastTaskResult 1), KHÔNG sao lưu Storage.
