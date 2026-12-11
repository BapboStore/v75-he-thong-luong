# Module 9 · GĐ3 (Tab 2 Kiểm tra, Kiểm soát Kết quả) + GĐ4 (Điều hành Đảng ủy V75)

> Ngày 2026-11-23, người dùng yêu cầu "gđ3 và 4 luôn". Migration **058_party_review_reports**, **059_party_overview_documents**: ✓ ĐÃ ÁP lên DB (2026-11-23), chạy thử rollback trước, đạt 41/41 mục (cấp ủy, đảng viên, Đảng ủy, admin, người ngoài, anon).
> Giao diện: `ReviewPage` (/noi-bo/chi-bo/kiem-tra), `CouncilPage` (/noi-bo/dang-uy), `DocumentsPage` (/noi-bo/van-ban), `WatermarkViewer`, `ReviewDialog`, `StatusBar`. Build OK, test 155/155. **Chưa deploy, chưa commit.**
> Bảng màu trạng thái đã chạy bộ kiểm tra của dataviz: Đạt #16a34a · Chờ #f59e0b · Bổ sung #9f1239 · Chưa nộp #64748b (xám trung tính có chủ đích; cặp xanh–vàng ở mức cảnh báo CVD ⇒ luôn kèm khe 2px, chú giải, nhãn số và bảng số).
> Quyền giữ nguyên như GĐ2: cấp ủy chi bộ quản lý chi bộ mình; Đảng ủy V75 quản lý mọi chi bộ; **admin chỉ xem**; **cấp Bộ không xem**.

## GĐ3 — Tab 2 "Kiểm tra, Kiểm soát Kết quả"

**Máy chủ (058)**
- `party_branch_tracking(branch, announcement?)`: mỗi dòng = 1 đảng viên đang sinh hoạt × 1 thông báo **có nhiệm vụ** (Bước 1 hoặc 2), không tính bản nháp. Trả về trạng thái `not_submitted / pending / approved / revision_needed`, điểm, số file, nộp muộn, ngày nộp, ngày duyệt. Người xem: cấp ủy chi bộ, Đảng ủy, admin.
- `party_submission_detail(submission)`: bài làm đầy đủ để kiểm tra, gồm đề **có đáp án đúng**, câu trả lời của đảng viên, tự luận, file, lịch sử duyệt.
- `party_review(submission, 'approved' | 'revision_needed', note)`: **chỉ cấp ủy hoặc Đảng ủy** (admin không). "Yêu cầu bổ sung" bắt buộc có nhận xét. Không duyệt được bài chưa nộp. Mỗi lần duyệt ghi một dòng `party_submission_reviews` (lịch sử).
- `party_submissions` đưa vào Realtime: KPI tự cập nhật khi đảng viên nộp bài (RLS vẫn áp).
- **Báo cáo chi bộ lên Đảng ủy**: `party_branch_reports` + RPC `party_branch_report_submit(branch, kỳ, từ ngày, đến ngày, ghi chú)`. **Máy chủ tự tổng hợp** số liệu (snapshot jsonb, khoá sau khi gửi). Gửi lại cùng kỳ thì ghi đè khi Đảng ủy chưa xác nhận nhận. `party_branch_report_receive` để Đảng ủy xác nhận đã nhận.

**Giao diện**
- Thẻ KPI: tổng đảng viên của chi bộ, Đã hoàn thành (Đạt), Đang chờ duyệt, Chưa nộp / Cần bổ sung. Tự làm mới qua Realtime.
- Bộ lọc: theo thông báo, theo trạng thái (Đạt / Chờ kiểm tra / Yêu cầu bổ sung / Chưa nộp), tìm theo tên. Bảng hiện điểm trắc nghiệm, số file, nộp muộn.
- **"Xem & Kiểm tra"**: phần trả lời (tô xanh/đỏ từng câu trắc nghiệm, tự luận), trình xem file **có watermark vẽ thẳng lên canvas** (họ tên + mã đảng viên **người đang xem** + thời điểm, lặp chéo toàn trang). PDF vẽ từng trang bằng pdfjs; ảnh vẽ lên canvas; DOCX hiện phần chữ trên nền có watermark. Không có nút tải ở trình xem (muốn tải phải bấm Tải về riêng, có ghi nhật ký). Ô nhận xét + **Xác nhận Đạt** / **Yêu cầu bổ sung**.
- Nút **"Gửi báo cáo lên Đảng ủy"** (chọn tháng/quý/năm), kèm danh sách các lần đã gửi.

## GĐ4 — Điều hành Đảng ủy V75

**Máy chủ (059)**
- `party_overview(từ ngày, đến ngày)`: theo từng chi bộ: số đảng viên, số thông báo có nhiệm vụ trong kỳ, số lượt yêu cầu (đảng viên × thông báo), Đạt / chờ / bổ sung / chưa nộp, **tỷ lệ hoàn thành = Đạt / yêu cầu**, báo cáo gần nhất. Chỉ Đảng ủy + admin.
- **Văn bản & Nghị quyết** `party_documents`: loại (Nghị quyết, Chỉ thị, Kết luận, Hướng dẫn, Kế hoạch, Thông báo, Khác), số/ký hiệu, trích yếu, ngày ban hành, người ký, nơi nhận (tất cả chi bộ hoặc chọn chi bộ), file PDF/DOCX (bucket riêng tư `party-docs` 20MB), nháp/ban hành, xoá mềm. **Chỉ Đảng ủy V75 ban hành.** Đảng viên và cấp ủy chi bộ nhận được thì đọc được; admin đọc tất cả.
- `party_document_reads`: ai đã mở văn bản, lúc nào (ghi qua `party_document_open`), để Đảng ủy theo dõi tỷ lệ đã đọc.

**Giao diện**
- `/noi-bo/dang-uy`: chọn kỳ (tháng/quý/năm), chỉ số toàn Đảng bộ, biểu đồ tỷ lệ hoàn thành theo chi bộ, bảng giám sát chi bộ (bấm để vào Tab 2 của chi bộ đó), danh sách báo cáo chi bộ gửi lên (xem số liệu, "Xác nhận đã nhận").
- `/noi-bo/van-ban`: danh sách văn bản (lọc theo loại), xem có watermark, Đảng ủy thêm/sửa/ban hành và xem ai đã đọc.

## Ngoài phạm vi
- Xuất PDF/Excel báo cáo định kỳ và mẫu báo cáo (GĐ6).
- Thông báo đẩy khi có bài cần duyệt hoặc văn bản mới (cần sửa Edge Function `send-push`).
