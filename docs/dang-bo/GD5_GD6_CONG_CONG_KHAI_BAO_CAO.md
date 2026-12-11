# Module 9 · GĐ5 (Cổng công khai) + GĐ6 (Báo cáo định kỳ)

> Ngày 2026-11-23, người dùng yêu cầu "triển khai gđ 5 và 6 luôn rồi sửa 1 thể". Migration **060_party_public_posts**, **061_party_council_reports**, **062_party_public_cover_cleanup**: ✓ ĐÃ ÁP lên DB (2026-11-23). Chạy thử rollback: 060+061 đạt 24/24, 062 đạt 3/3. Đã gọi REST thật bằng anon key: chỉ đọc được RPC tin công khai; bảng tin, bảng đảng viên và các RPC khác đều 42501.
> Giao diện: trang chủ / chuyên mục / đọc tin `/tin/:id` đọc tin thật; nội bộ `/noi-bo/tin-cong-khai` (soạn, duyệt) và `/noi-bo/bao-cao` (xem trước, Excel, In/PDF, chốt số liệu). Test 162/162, build OK. **Chưa deploy, chưa commit.**

## Rà soát toàn Module 9 sau GĐ6 ("sửa 1 thể")
- **Lỗi thật đã sửa (mig 062):** bucket công khai `party-public` thiếu quyền SELECT cho người soạn. Storage API cần SELECT mới xoá được file, nên cả quyền xoá ảnh của Đảng ủy (060) trước đó không chạy. Đã thêm quyền đọc cho cấp ủy/Đảng ủy và cho người tải lên tự xoá ảnh mồ côi của mình. Lý do: ảnh mồ côi ở bucket công khai vẫn xem được qua link.
- Thay file văn bản hoặc ảnh bìa: xoá file cũ sau khi lưu thành công; lưu tin thất bại thì xoá ảnh vừa tải.
- Ngày mặc định (kỳ báo cáo, ngày ban hành) lấy theo giờ địa phương. Trước đó dùng `toISOString()` (giờ UTC) nên lệch sang ngày/tháng trước trong khoảng 0h–7h sáng.
- Trang đọc tin trả lại tiêu đề tab khi rời trang; tab mặc định ở trang Tin công khai chọn đúng sau khi quyền nạp xong.
- Bản in báo cáo theo thể thức văn bản Đảng (tên cơ quan, "ĐẢNG CỘNG SẢN VIỆT NAM", số -BC/ĐU để trống, địa danh, ngày tháng, nơi nhận, T/M Đảng ủy, Bí thư). **Cần Văn phòng Đảng ủy rà lại tên cấp trên trực tiếp ở đầu trang trái** trước khi dùng chính thức.

## GĐ5 — Cổng công khai Đảng bộ V75 (https://v75.io.vn/dangbo/)

**Máy chủ (060)**
- `party_public_posts`: 4 chuyên mục (Tin hoạt động / Học tập và làm theo Bác / Gương điển hình tiên tiến / Công tác triển khai), tiêu đề, tóm tắt, nội dung **văn bản thuần** (không nhận HTML, tránh chèn mã độc), ảnh bìa, tin nổi bật, `secret_ack` bắt buộc.
- Quy trình duyệt: **cấp ủy chi bộ** soạn tin, chuyển trạng thái nháp → **chờ duyệt**. **Đảng ủy V75 duyệt đăng** (đã đăng), trả lại (kèm lý do) hoặc gỡ xuống. Đảng ủy cũng tự soạn và đăng thẳng được. Trigger chặn người không phải Đảng ủy tự đăng hoặc sửa tin đã đăng.
- **Ngoại lệ đọc không cần đăng nhập (anon), duy nhất trong hệ thống**: 2 RPC `party_public_feed(chuyên mục, số tin, bỏ qua)` (tối đa 50 tin) và `party_public_post(id)`. Chỉ trả tin **đã đăng**, chỉ các cột công khai (không có người soạn, không có UUID tài khoản). Bảng vẫn REVOKE anon.
- Bucket **công khai** `party-public` (chỉ ảnh JPG/PNG/WEBP, 5 MB). Chỉ cấp ủy và Đảng ủy được tải lên.

**Giao diện**
- Trang chủ: tin nổi bật + tin mới theo từng chuyên mục. Trang chuyên mục có phân trang "Xem thêm". Trang đọc tin `/tin/:id`.
- Nội bộ `/noi-bo/tin-cong-khai`: cấp ủy soạn và gửi duyệt; Đảng ủy có hàng chờ duyệt (Duyệt đăng / Trả lại / Gỡ / Nổi bật).
- **Bản tin web lương**: khối "Đảng" đổi thành lối dẫn sang Cổng Đảng bộ; bài mới không chọn khối Đảng nữa. Bảng `news_posts` hiện chưa có bài nào thuộc khối Đảng nên không phải chuyển dữ liệu.

## GĐ6 — Báo cáo định kỳ (tháng / quý / năm)

**Máy chủ (061)**
- `party_council_reports`: **chốt số liệu** toàn Đảng bộ theo kỳ. Snapshot jsonb gồm số liệu `party_overview` của từng chi bộ + tình trạng báo cáo chi bộ trong kỳ + ghi chú/đánh giá của Đảng ủy. RPC `party_council_report_finalize` (chỉ Đảng ủy, chốt lại cùng kỳ thì cập nhật). Đọc: Đảng ủy + admin.

**Giao diện** `/noi-bo/bao-cao`
- Chọn kỳ, xem trước báo cáo: tổng hợp toàn Đảng bộ, bảng theo chi bộ, bảng theo từng nhiệm vụ, các chi bộ đã hoặc chưa gửi báo cáo.
- **Xuất Excel** (exceljs, 3 sheet: Tổng hợp, Theo chi bộ, Theo nhiệm vụ) và **In / Lưu PDF** (in qua trình duyệt theo thể thức văn bản Đảng: "ĐẢNG CỘNG SẢN VIỆT NAM", số/ký hiệu để trống, địa danh và ngày tháng, nơi nhận).
- Đảng ủy **Chốt số liệu kỳ**; danh sách các kỳ đã chốt (xem lại hoặc xuất lại từ snapshot).
- **Cấp Bộ không truy cập hệ thống**: file xuất ra được gửi lên theo đường văn bản.
