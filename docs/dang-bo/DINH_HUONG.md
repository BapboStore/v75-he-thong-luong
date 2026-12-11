# Module 9 – Cổng thông tin Đảng bộ V75 · ĐỊNH HƯỚNG TRIỂN KHAI

> Trạng thái: **ĐÃ DUYỆT (2026-11-23)**. GĐ0 code xong (`GD0_HA_TANG_SITE.md`); GĐ1 nền + GĐ2 Tab 1 xong, mig 054–057 đã áp (`GD1_GD2_CHI_BO_HOAT_DONG.md`).
> Trả lời mục 7 (2026-11-23): 3 chi bộ (thí điểm Chi bộ Phòng TCHC-KT); cấp ủy đã gán; **admin được xem**; **cấp Bộ không xem**; bản tin Đảng chuyển sang cổng mới (GĐ5).
> Đầu vào: prompt "Kiến trúc sư phần mềm…" (3 phân hệ, 5 vai trò) mà người dùng gửi ngày 2026-11-23.
> Tài liệu này đối chiếu prompt đó với hệ thống V75 đang chạy (v0.48.2, migration 001–053) và chỉ ra những gì **dùng lại được**, những gì **phải chỉnh lại**, và thứ tự làm.

---

## 1. Kết luận nhanh

| Prompt yêu cầu | Đề xuất cho V75 | Lý do |
|---|---|---|
| Next.js (App Router) | **Giữ Vite + React 18 + TS + Tailwind** như web lương | Hosting Nhân Hòa là hosting tĩnh (cPanel/LiteSpeed), không có máy chủ Node cho Next SSR. Dùng chung code/thư viện/UI sẵn có. |
| Supabase **hoặc** Firebase | **Dùng chung Supabase project `qvcqkciobetttltlqqjq`** | Đăng nhập chung là yêu cầu gốc; RLS, Storage, Edge Function, pg_cron, sao lưu đều đã có. |
| Site riêng | **Đường dẫn con `v75.io.vn/dangbo/`** (đổi 2026-11-23, thay cho tên miền phụ) | Ứng dụng riêng, thư mục riêng, nhưng cùng tên miền ⇒ đăng nhập một lần dùng cả hai. |
| Bảng `users` mới có `role` 5 giá trị | **Không sửa enum `user_role`.** Thêm bảng `party_members` + `party_roles` (giống `tms_user_roles`) | Đã chứng minh hiệu quả ở TMS; không đụng phân quyền lương. |
| `admin` | Dùng lại **`admin_he_thong`** hiện có | Đã quản lý tài khoản, /permissions, nhật ký. |
| `chi_uy_vp` | Tổng quát thành **`chi_uy` + `branch_id`** | Làm thí điểm Chi bộ Văn phòng, các chi bộ khác chỉ cần thêm dữ liệu, không phải code lại. |
| Audit log | Dùng lại **`activity_logs` + trigger `trg_audit_*`** (mig 005) + bảng nhật ký xem file riêng (giống `tms_access_logs`) | Có sẵn và đã được kiểm chứng. |
| Liên thông cấp Bộ ("gửi đồng bộ") | **Giai đoạn 1: cấp tài khoản `cap_bo` để vào xem + xuất PDF/Excel** | Không có API của Đảng ủy cấp trên để đẩy dữ liệu sang. "Gửi" = chốt bản báo cáo (snapshot khoá sửa) mà cấp Bộ đăng nhập vào xem. |

---

## 2. Tài nguyên tận dụng được (đã có sẵn)

### Hạ tầng
- **Supabase** (Postgres + Auth + Storage + Edge Functions + pg_cron + Realtime): cùng project, migration tiếp theo đánh số từ **`054_`**.
- **NVMe Hosting Nhân Hòa**: site chạy ở thư mục con `public_html/dangbo/` → https://v75.io.vn/dangbo/, dùng luôn SSL của tên miền chính, không cần tạo gì thêm trên cPanel.
- **`scripts/deploy-ftp.mjs`**: đã hỗ trợ `FTP_REMOTE_DIR`, chỉ cần thêm lệnh `deploy:dangbo` trỏ thư mục khác.
- **Sao lưu `scripts/backup-v75.ps1`**: đã dump `public/auth/storage` và mirror Storage, nên bảng và bucket mới được sao lưu luôn (chỉ cần kiểm tra danh sách bucket trong script).

### Mã nguồn dùng chung (`src/`)
| Có sẵn | Dùng cho |
|---|---|
| `lib/supabase.ts`, `contexts/AuthContext.tsx`, `pages/LoginPage.tsx` | Đăng nhập (đi qua Edge Function `auth-lockout` action=login, khoá khi sai nhiều lần) |
| `components/ui/*` (kiểu shadcn), `lib/theme.ts` | Nút, bảng, modal, tab, chỉnh sang màu đỏ cờ/vàng đồng |
| `components/DocViewer.tsx` (pdfjs vẽ ra canvas) | Xem trước file nộp, **thêm lớp watermark ngay trên canvas** (khó gỡ hơn lớp phủ CSS) |
| `lib/excel.ts` (exceljs), `lib/pdf.ts` / `printDoc.ts` (jspdf) | Xuất báo cáo tháng/quý/năm |
| `recharts` | Dashboard tỷ lệ hoàn thành |
| `lib/push.ts` + Edge Function `send-push` | Báo "có thông báo mới / bị yêu cầu bổ sung" lên điện thoại |
| Resend (đang gửi email nâng bậc) | Email nhắc hạn chót (tuỳ chọn) |
| `NewsPage` + bảng `news_posts` (đã có khối `dang`, mig 022) | Mẫu soạn bài/ảnh bìa; dữ liệu khối Đảng có thể chuyển sang cổng mới |
| `PageAccessContext` + `/permissions` (mig 032) | Ẩn/hiện menu theo quyền |
| `employees`, `departments`, `employee_dept_history` | Gắn đảng viên với hồ sơ nhân sự (họ tên, phòng) mà không phải nhập lại |

---

## 3. Kiến trúc đề xuất

### 3.1. Một repo, hai ứng dụng
```
src/                       ← web lương (giữ nguyên)
src-dangbo/                ← site Đảng bộ (mới)
  main.tsx, App.tsx
  public/                  ← Cổng công khai (không cần đăng nhập)
  internal/
    chibo/                 ← Module Chi bộ (Tab 1 Hoạt động, Tab 2 Kiểm tra)
    dangbo/                ← Điều hành Đảng ủy V75 (dashboard, văn bản, giám sát chi bộ)
    capbo/                 ← Màn hình cấp Bộ (chỉ xem + nhận báo cáo)
  lib/party*.ts            ← logic thuần + test vitest
vite.dangbo.config.ts      ← build ra dist-dangbo/, alias @shared → src/lib, src/components/ui
public-dangbo/.htaccess    ← SPA fallback + header bảo mật (sao từ public/.htaccess)
```
`package.json` thêm: `dev:dangbo`, `build:dangbo`, `deploy:dangbo`. Kiểm tra `npm run typecheck` và `npm run test` chạy cho cả hai.

### 3.2. Đăng nhập chung
- Cùng tài khoản (CCCD + mật khẩu), cùng `auth-lockout`. Vì chạy cùng tên miền (`/dangbo/`) nên **dùng chung phiên đăng nhập**: đăng nhập một nơi là vào được cả hai.
- Tài khoản **cấp Bộ** (người ngoài V75): `users.cccd` là NOT NULL, còn `employee_id` cho phép trống, nên tạo bằng `admin-create-user` với CCCD của người đó, không gắn nhân viên, `role='user'` + `party_roles.cap_bo`. Cần sửa nhẹ `admin-create-user` để cho phép trường hợp không có nhân viên (kiểm tra lại code trước khi làm).

### 3.3. Phân quyền (5 vai trò trong prompt → V75)
```
party_role enum: cap_bo | dang_uy_v75 | chi_uy | dang_vien
party_roles(user_id, role, branch_id NULL = toàn Đảng bộ, deleted_at …)
admin  →  users.role = 'admin_he_thong' (có sẵn)
```
Hàm SQL: `party_has_role(role, branch)`, `party_is_member()`, `party_branch_of(uid)`. Mọi policy RLS gọi các hàm này (security definer, `search_path=public`, không cấp cho anon), làm giống `tms_has_role`.

**Lưu ý:** "admin kỹ thuật" **không** tự động xem được bài thu hoạch/nhận xét của đảng viên. Chỉ `dang_uy_v75` và `chi_uy` của đúng chi bộ đó được xem. Admin chỉ quản lý tài khoản và nhật ký. Cần Đảng ủy xác nhận điểm này.

---

## 4. Lược đồ CSDL (chỉnh từ "cấu trúc gợi ý" của prompt)

| Prompt | Bảng V75 | Thay đổi so với prompt |
|---|---|---|
| `users` | **dùng `users` có sẵn** + `party_members` | Đảng viên ≠ nhân viên. `party_members(id, user_id, employee_id?, full_name, party_code, branch_id, ngay_vao_dang, ngay_chinh_thuc, status: chinh_thuc/du_bi/chuyen_di/…)` |
| `branches` | `party_branches(id, code, name, secretary_member_id, sort, is_active)` | Dữ liệu mẫu: Chi bộ Văn phòng + các chi bộ thật của V75 (cần danh sách) |
| `announcements` | `party_announcements` | Thêm `scope` (chi_bo / dang_bo), `kind` (thong_bao/nghi_quyet/chuyen_de), `task_mode` (none/quiz/external_url), `quiz_id`, `external_url`, `allow_upload`, `status` (draft/published/closed), `deleted_at` |
| `task_url_or_quiz_id` | `party_quizzes`, `party_quiz_questions` (trắc nghiệm có đáp án + câu tự luận) | **Đáp án đúng chỉ server biết**: chấm điểm bằng RPC `party_quiz_submit`, client không bao giờ đọc được cột đáp án |
| `submissions` | `party_submissions` (1 người/1 thông báo, unique) + `party_submission_files` | Thêm trạng thái `not_submitted` (suy ra, không lưu), lịch sử duyệt `party_submission_reviews` (mỗi lần "Yêu cầu bổ sung" là một dòng), khoá sửa sau khi Đạt |
| — | `party_documents` | Văn bản/Nghị quyết Đảng ủy ban hành xuống chi bộ (file + số/ký hiệu + ngày) |
| `ministry_reports` | `party_branch_reports` (chi bộ → Đảng ủy) + `party_ministry_reports` (Đảng ủy → cấp Bộ) | Lưu **snapshot jsonb** số liệu lúc chốt, trạng thái draft/submitted/received, khoá sau khi gửi |
| — | `party_public_posts` | Tin cổng công khai: chuyên mục (tin hoạt động / Học tập và làm theo Bác / gương điển hình), `status` draft → pending → published, `approved_by` (dang_uy_v75 duyệt) |
| — | `party_file_access_logs` | Ai xem/tải file nào, lúc nào (ghi qua RPC cấp signed URL) |

**Storage:**
- `party-submissions` (riêng tư, 10MB, pdf/docx/jpg/png): đường dẫn `<announcement>/<member>/…`
- `party-docs` (riêng tư): văn bản ban hành
- `party-public` (**công khai**, chỉ ảnh): ảnh bìa tin công khai

**Tải file luôn qua RPC/Edge Function** `party_file_url(file_id)`: kiểm tra quyền, ghi log, trả signed URL hạn 60 giây. Không tạo link cố định.

---

## 5. Những điểm phải lưu ý / chỉnh so với prompt

1. **Dữ liệu công khai cho người chưa đăng nhập (anon).** Quy ước của dự án là REVOKE anon ở mọi nơi. Cổng công khai là ngoại lệ **duy nhất**: chỉ mở **1 view hoặc RPC đọc** `party_public_feed` trả bài `published` (không lộ người soạn, bản nháp), cùng bucket ảnh `party-public`. Mọi bảng `party_*` khác vẫn REVOKE anon. Có bài kiểm tra anon trong rollback.
2. **Vị trí lưu dữ liệu.** Supabase đặt ở Seoul (nước ngoài). Hệ thống chỉ chứa tài liệu **không mật**. Cảnh báo *"Không tải lên tài liệu thuộc danh mục Bí mật Nhà nước (Mật, Tối mật, Tuyệt mật)"* hiện ở mọi chỗ đăng bài/tải file, kèm ô tích "Tôi xác nhận tài liệu không chứa bí mật nhà nước" trước khi nộp. Đề nghị Đảng ủy/Văn phòng xác nhận việc dùng hạ tầng này trước khi đưa vào dùng thật.
3. **Repo GitHub đang CÔNG KHAI.** Không để seed tên/mã đảng viên thật trong migration. Dữ liệu mẫu cho 5 vai trò chỉ tạo bằng script chạy cục bộ (`supabase/scripts/seed-party-test.mjs`, đọc `.env`), có cờ `is_test` và nút xoá tài khoản thử.
4. **Không có DB thử nghiệm riêng**, mọi thứ chạy trên DB thật. Giữ quy trình hiện tại: test migration trong `begin … rollback` giả lập từng vai trò, sau đó mới `db query -f` + `migration repair`.
5. **Watermark** chỉ là biện pháp răn đe (người xem vẫn chụp màn hình được). Vẽ trên canvas: tên + mã đảng viên **người đang xem** + thời gian. File `.docx` không xem trước trong trình duyệt được ổn định: giai đoạn 1 khuyến nghị nộp PDF/ảnh, `.docx` chỉ cho tải về (có log). Nếu cần xem trước docx thì thêm `mammoth` sau.
6. **SEO cổng công khai:** SPA tĩnh khó lên Google. Giai đoạn 1 đặt thẻ meta/OG cơ bản. Nếu cần SEO thật thì thêm bước prerender danh sách tin khi build.
7. **Điểm danh/QR**: không làm (đúng yêu cầu).

---

## 6. Lộ trình (mỗi giai đoạn ra 1 bản thiết kế `docs/dang-bo/GD<n>_*.md`, duyệt xong mới code)

| GĐ | Nội dung | Migration | Kết quả |
|---|---|---|---|
| **GĐ0** | Hạ tầng site: `src-dangbo/`, `vite.dangbo.config.ts`, `.htaccess` thư mục con `/dangbo/`, deploy, đăng nhập chung, khung giao diện đỏ/vàng, nút "Đăng nhập Nội bộ" | — | `v75.io.vn/dangbo/` chạy được, đăng nhập bằng TK V75 |
| **GĐ1** | Nền: chi bộ, đảng viên, vai trò Đảng, hàm quyền, trang quản lý đảng viên/phân vai trò, seed thử 5 vai trò | 054 | Phân quyền chạy đúng, có test rollback + kiểm tra anon |
| **GĐ2** | Chi bộ, **Tab 1**: thông báo, quiz tự chấm, link ngoài, nộp file kéo-thả, cảnh báo BMNN, đẩy thông báo push | 055 | Đảng viên nhận việc và nộp bài |
| **GĐ3** | Chi bộ, **Tab 2**: KPI realtime, bộ lọc, modal "Xem & Kiểm tra" + watermark, Đạt / Yêu cầu bổ sung, nhật ký xem file, gửi báo cáo lên Đảng ủy | 056 | Chi ủy kiểm tra xong một đợt học Nghị quyết |
| **GĐ4** | Đảng ủy V75: dashboard toàn Đảng bộ, giám sát chi bộ, ban hành văn bản/Nghị quyết | 057 | |
| **GĐ5** | Cổng công khai: tin, chuyên mục, duyệt tin, RPC đọc anon | 058 | |
| **GĐ6** | Liên thông cấp Bộ: tài khoản `cap_bo`, mẫu báo cáo tháng/quý/năm, chốt snapshot, xuất PDF/Excel | 059 | |

Thí điểm thực tế được sau **GĐ0 → GĐ3** (Chi bộ Văn phòng dùng thật). GĐ4–6 làm tiếp sau.

Mỗi lần bàn giao chạy: `npm run typecheck`, `npm run test`, `npm run build` + `npm run build:dangbo`.

---

## 7. Cần người dùng / Đảng ủy quyết định trước GĐ0–GĐ1

1. ~~Tên miền phụ~~ → đã chốt đường dẫn `v75.io.vn/dangbo/` (2026-11-23).
2. Danh sách **chi bộ trực thuộc** Đảng bộ V75 và ai là Bí thư/Chi ủy Chi bộ Văn phòng.
3. Đảng viên có tài khoản V75 chưa? (Ai đã là nhân viên thì đã có TK; người ngoài như cấp Bộ hoặc đảng viên sinh hoạt tạm thời thì phải tạo mới.)
4. Admin kỹ thuật có được xem nội dung bài thu hoạch không? (Đề xuất: **không**.)
5. Cấp Bộ có thật sự dùng tài khoản để vào xem không, hay chỉ cần V75 xuất file nộp?
6. Xác nhận việc dùng hạ tầng hiện tại (Supabase Seoul) cho tài liệu Đảng **không mật**.
7. Tin khối Đảng đang có trong Bản tin web lương (`news_posts.category='dang'`) có chuyển sang cổng mới không?
