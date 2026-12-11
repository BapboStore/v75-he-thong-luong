# Module 10 – Quản lý Tài sản & Kiểm kê hằng năm · THIẾT KẾ

> Lập 2026-12-11. Đầu vào: bản yêu cầu "Phần mềm Quản lý Tài sản & Kiểm kê hằng năm" của V75.
> Nơi chạy: mục **Tài sản** trong https://v75.io.vn. Migration: `064_assets.sql`.

## 0. Những điểm khác với bản yêu cầu, và vì sao

| Bản yêu cầu | Đã làm | Lý do |
|---|---|---|
| Thông tư 23/2023/TT-BTC | **Thông tư 141/2025/TT-BTC** | TT 141 có hiệu lực 01/01/2026, thay thế TT 23/2023 từ năm tài chính 2026 (Điều 19). Đã đọc trực tiếp bản scan Điều 9–18 và Phụ lục I. |
| Xe ngân sách tính hao mòn, xe dịch vụ tính khấu hao | Chọn **chế độ theo từng tài sản**: hao mòn / khấu hao / hỗn hợp / không tính | Điểm a khoản 2 Điều 11: đơn vị tự bảo đảm chi thường xuyên **và** chi đầu tư phải trích khấu hao, trừ khi giá dịch vụ không gồm chi phí khấu hao. V75 ghi trong hồ sơ dự án là nhóm này. **Kế toán trưởng phải quyết định**, phần mềm không tự chọn thay. |
| 3 phòng ban | 3 **khối quản lý** ánh xạ từ 8 phòng đang có trong hệ thống nhân sự | Không tạo phòng ban trùng. Bảng `asset_unit_departments`. |
| Bảng riêng cho xe, bảo dưỡng | Nối với **Vận tải** (`vehicles`, giấy tờ, số km) theo biển số | Một xe chỉ khai một lần. Xe chưa có bên Vận tải vẫn khai được ở Tài sản. |
| Next.js, Node, máy chủ riêng | Giữ React + Supabase đang chạy | Không tốn thêm chi phí, dùng chung đăng nhập, sao lưu, nhật ký. |
| Email cảnh báo 30/15/7 ngày | Cảnh báo trên Dashboard Tài sản; push và email dùng cơ chế Vận tải cho xe đã nối | Tránh gửi trùng hai nơi. |

## 1. Kiến trúc

- **Giao diện:** Vite + React + TypeScript, cùng repo. Trang: `/tai-san` (Tổng quan), `/tai-san/list` (Sổ tài sản), `/tai-san/movements` (Biến động), `/tai-san/inventory` (Kiểm kê), `/tai-san/depreciation` (Hao mòn, khấu hao), `/ts` (quét QR trên điện thoại), `/ts/<mã QR>` (mở thẳng tài sản).
- **Dữ liệu:** Supabase PostgreSQL. Mọi nghiệp vụ ghi qua hàm RPC kiểm tra quyền ở máy chủ; giao diện không ghi thẳng bảng.
- **File:** bucket riêng tư `asset-docs` (15 MB): hồ sơ theo tài sản, ảnh kiểm kê theo đợt.
- **QR:** nội dung là `https://v75.io.vn/ts/<mã ngẫu nhiên 12 ký tự>`. Quét bằng máy ảnh điện thoại thường cũng mở được; không đăng nhập thì không thấy thông tin.
- **In ấn:** in hoặc lưu PDF từ trình duyệt; Excel qua `exceljs`.

## 2. Cơ sở dữ liệu

| Bảng theo yêu cầu | Bảng thực tế | Nội dung chính |
|---|---|---|
| Departments | `asset_units`, `asset_unit_departments` | `code` text PK (TCHCKT, KHDV, KTDV); `department_id` uuid → khối |
| Users_Roles | `asset_user_roles` | `user_id` uuid, `role` (bgd, quan_tri, truong_phong, can_bo), `unit_code`; một người nhiều dòng |
| Asset_Categories | `asset_categories` | `code`, `kind`, `life_years` numeric, `rate_percent` numeric, `legal_ref`, `is_vehicle`, `needs_tech` |
| Assets | `assets` | `code` unique, `qr_token` unique, `unit_code`, `holder_employee_id`, `original_cost` numeric(18,0), `funding`, `dep_mode`, `opening_accum`, `status` |
| Vehicle_Details | `asset_vehicle_details` | `asset_id` PK, `vehicle_id` → Vận tải, biển số, số khung, số máy, hạn đăng kiểm, bảo hiểm, định mức, km |
| Maintenance_Logs | `asset_service_logs` | báo hỏng, bảo dưỡng, sửa chữa, nâng cấp; `cost`, `next_due_date` |
| Inventory_Sessions | `asset_inv_sessions`, `asset_inv_members` | trạng thái: chuẩn bị → đang kiểm kê → đối soát → đã khoá; Hội đồng, Tổ kiểm kê |
| Inventory_Snapshots | `asset_inv_snapshots` | bản chụp số liệu sổ theo tài sản, `pre_mark` (đi công tác, nằm xưởng) |
| Inventory_Records | `asset_inv_records` | kết quả, số lượng, km, ảnh, kết luận kỹ thuật, hướng xử lý |
| Asset_Movements | `asset_movements` | ghi tăng, bàn giao, điều chuyển, đổi nguyên giá, ghi giảm; người lập, người duyệt |
| Digital_Signatures | `asset_inv_signatures` | người ký, thời điểm, IP, thiết bị, số liệu lúc ký, mã băm SHA-256 |
| Audit_Logs | `activity_logs` (có sẵn) | trigger ghi mọi thay đổi |
| — | `asset_dep_years`, `asset_dep_entries` | sổ hao mòn, khấu hao theo năm, chốt năm |

**Khoá dữ liệu (kiểm ở CSDL):**
- Tài sản đã vào kỳ kiểm kê hoặc sổ hao mòn đã chốt: đổi phòng, nguyên giá, số lượng phải qua phiếu biến động.
- Người lập phiếu không tự duyệt phiếu của mình.
- Đang kiểm kê: tạm dừng điều chuyển giữa các phòng và đổi nguyên giá.
- Phòng đã ký: không ghi tăng, ghi giảm thêm cho phòng đó trừ khi thu hồi chữ ký.
- Lúc BGĐ khoá kỳ, máy chủ tính lại mã băm từng phòng; lệch với lúc ký thì từ chối.
- Kỳ đã khoá: không ai sửa được, kể cả tài khoản máy chủ.

## 3. Luồng nghiệp vụ

### (a) Xe, đăng kiểm, bảo dưỡng
1. TCHC-KT ghi tăng xe (biển số, nguyên giá, nguồn vốn) → in tem QR.
2. KH-ĐV bàn giao cho lái xe: áp dụng ngay, lưu vết người giữ cũ, mới.
3. KT-DV theo dõi hạn đăng kiểm, bảo hiểm; Dashboard tô đỏ ≤ 7 ngày, cam ≤ 15, vàng ≤ 30.
4. Lái xe quét QR hoặc mở "Tài sản tôi giữ" → **Báo hỏng** → KT-DV xử lý, ghi chi phí.
5. Nâng cấp đủ điều kiện → KT-DV đề xuất **đổi nguyên giá** → BGĐ duyệt. Bảo dưỡng, đăng kiểm, bảo hiểm định kỳ không cộng nguyên giá (khoản 6 Điều 5).
6. Hết niên hạn, hỏng → phiếu **ghi giảm** → KT-DV xác nhận kỹ thuật → BGĐ duyệt.

### (b) Kiểm kê 5 bước
1. **Lập kế hoạch, chốt sổ** (TCHC-KT): tạo đợt, Hội đồng, Tổ kiểm kê → *Chốt sổ đầu kỳ*. KH-ĐV đánh dấu xe đi công tác, KT-DV đánh dấu xe nằm xưởng.
2. **Quét hiện trường** (Tổ kiểm kê): quét QR → chọn tình trạng → chụp ảnh → nhập km với xe → Lưu.
3. **Đối soát** (khi đã kiểm 100%): KT-DV kết luận tài sản hỏng; TCHC-KT chọn *Ghi giảm / Chờ quyết định thanh lý / Giữ lại*; ghi tăng tài sản mới, thừa.
   - "Chờ quyết định thanh lý" giữ tài sản trên sổ, chuyển trạng thái chờ thanh lý và ngừng tính hao mòn. Dùng khi chưa có quyết định của cấp có thẩm quyền trước ngày khoá kỳ.
4. **Ký chốt:** Trưởng 3 phòng ký bảng số liệu phòng mình → BGĐ *Phê duyệt & Khoá kỳ*.
   `Cuối kỳ = Đầu kỳ + Ghi tăng − Ghi giảm`.
5. **In, lưu trữ:** biên bản kiểm kê (toàn Trung tâm và từng phòng), bảng hư hỏng, báo cáo chênh lệch; Excel hoặc PDF.

> "Ký chốt online" là xác nhận nội bộ có định danh, thời gian, IP. Đây **không phải chữ ký số** theo pháp luật giao dịch điện tử; hồ sơ lưu trữ vẫn in ra ký tay, đóng dấu.

### Phân quyền

| Vai trò | Được làm |
|---|---|
| Ban Giám đốc (`bgd`) | Xem tất cả; duyệt ghi giảm, đổi nguyên giá, điều chuyển; khoá kỳ kiểm kê |
| TCHC-KT (`quan_tri`) | Hồ sơ tài sản, ghi tăng, hao mòn, đợt kiểm kê, xử lý chênh lệch, báo cáo |
| Trưởng phòng (`truong_phong` + khối) | Xem tài sản khối mình, bàn giao, đề xuất điều chuyển/ghi giảm, **ký chốt** |
| Cán bộ (`can_bo` + khối) | Như trưởng phòng, trừ đề xuất và ký |
| Tổ kiểm kê (theo đợt) | Quét QR, ghi phiếu trong thời gian đợt mở |
| Lái xe, người giữ tài sản | Xem tài sản mình giữ, gửi báo hỏng |

Khối KT-DV xem được tài sản của cả Trung tâm để bảo dưỡng, thẩm định. Admin hệ thống có quyền quản trị nghiệp vụ nhưng **không tự động có quyền ký hay duyệt thay**: phải được cấp vai trò đích danh (có nhật ký).

## 4. Hao mòn, khấu hao

| Trường hợp | Công thức | Căn cứ (TT 141/2025) |
|---|---|---|
| Hao mòn | Nguyên giá × tỷ lệ; mỗi năm một lần, tháng 12 | K1 Đ12, K1 Đ14 |
| Năm cuối | Phần còn lại | K11 Đ14 |
| Chuyển tiếp từ TT 23/2023 | (Nguyên giá − luỹ kế 31/12/2025) ÷ số năm còn lại | K1 Đ18 |
| Sau nâng cấp theo dự án | Nguyên giá mới × tỷ lệ, đến khi hết giá trị | K6 Đ14 |
| Hỗn hợp | Tổng theo mức hao mòn, tách khấu hao theo % khai | K2 Đ15 |
| Khấu hao | Nguyên giá ÷ số năm × số tháng dùng ÷ 12 | K1 Đ15: theo quy định cho doanh nghiệp |
| Không tính | Đất; tài sản đã tính đủ; tài sản hỏng không dùng được | K3 Đ11 |

**Cần kế toán xác nhận:** ngưỡng nguyên giá ghi nhận TSCĐ (khoản 3 Điều 3 dẫn sang tiêu chuẩn của doanh nghiệp với đơn vị nhóm này), khung năm khấu hao xe, tháng bắt đầu trích (phần mềm đang tính từ tháng kế tiếp tháng đưa vào sử dụng), và mẫu biểu in theo chế độ kế toán đang áp dụng.

**Chưa tự động hoá:** tài sản bị thiên tai, mất một phần (K8 Đ14), tài sản nhận điều chuyển chưa có hao mòn (K2 Đ14): kế toán nhập luỹ kế đầu kỳ và số năm còn lại bằng tay.

## 5. Màn hình

```
TỔNG QUAN                                          KIỂM KÊ TRÊN ĐIỆN THOẠI (/ts)
┌ Số tài sản ┬ Nguyên giá ┬ Còn lại ┬ Xe ──┐       ┌──────────────────────┐
├ Theo 3 phòng (số lượng, nguyên giá, còn lại)┤    │  [ khung camera QR ] │
├ Theo nguồn vốn ─┬ Đội xe: chạy/xưởng/chờ TL ┤    │  hoặc gõ mã tài sản  │
├ Cảnh báo đỏ: đăng kiểm, BH, bảo dưỡng ──────┤    ├ XLT-0001 Xe lễ tân ──┤
└ Kiểm kê: % đã quét + chữ ký từng phòng ─────┘    │ Tốt │ Công tác│ Xưởng│
                                                   │ Sai VT│ Hỏng │ K.thấy│
ĐỐI SOÁT & KÝ CHỐT (trưởng phòng)                  │ Số km [      ]       │
┌ Đầu kỳ + Tăng − Giảm = Cuối kỳ ─────────────┐    │ [Chụp ảnh] Ghi chú   │
├ Việc còn tồn: chưa kiểm, chờ kỹ thuật, duyệt┤    │ [ Lưu phiếu ]        │
├ Bảng chi tiết, lọc theo tình trạng ─────────┤    └──────────────────────┘
└ [ Xác nhận & Ký chốt online ] ──────────────┘
```

## 6. Lộ trình

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| 1 | Danh mục, ghi tăng, nhập Excel, tem QR, hồ sơ đính kèm, biến động, kiểm kê 5 bước, ký chốt, biên bản | Bản 0.51.0 |
| 2 | Hao mòn, khấu hao, sổ TSCĐ, danh sách xe ô tô, cảnh báo hạn, báo hỏng/bảo dưỡng | Bản 0.51.0 |
| 3 | Đồng bộ MISA Mimosa (file nhập hoặc API), đúng mẫu kê khai xe công, quét khi mất mạng, ký số | Chưa làm: cần mẫu file MISA và mẫu biểu đơn vị đang nộp |
