# Module 9 · GĐ0 — Hạ tầng site Đảng bộ (https://v75.io.vn/dangbo/)

> Trạng thái: **code xong, build OK (2026-11-23), CHƯA deploy.**
> Đổi ngày 2026-11-23 theo yêu cầu người dùng: **không dùng tên miền phụ** mà chạy ở **đường dẫn con `/dangbo/`** của cùng tên miền v75.io.vn.
> Định hướng chung: `docs/dang-bo/DINH_HUONG.md`.

## Vì sao dùng `/dangbo/` mà không dùng tên miền phụ

- **Đăng nhập một lần dùng được cả hai site.** Cùng tên miền nên phiên Supabase (localStorage) dùng chung: đã đăng nhập v75.io.vn thì vào /dangbo là vào thẳng Nội bộ, và ngược lại. Đăng xuất ở một nơi thì thoát cả hai.
- Không cần tạo tên miền, DNS hay SSL mới trên cPanel.
- Vẫn là một ứng dụng riêng (build riêng, thư mục riêng `public_html/dangbo/`, giao diện riêng).

## Đã làm

| Hạng mục | File |
|---|---|
| Build riêng: Vite `base: '/dangbo/'`, root `src-dangbo/`, dev `http://localhost:5174/dangbo/`, ra `dist-dangbo/` | `vite.dangbo.config.ts` |
| Router `basename="/dangbo"`, file tĩnh qua `asset()` (→ `/dangbo/...`) | `src-dangbo/App.tsx`, `src-dangbo/lib/site.ts` |
| Tailwind riêng (quét `src-dangbo/` + `src/components/ui/`, màu `party-*`) | `tailwind.dangbo.config.js` |
| Token màu đỏ cờ #B91C1C / vàng đồng #D97706 / nền #F8FAFC, chỉ giao diện sáng | `src-dangbo/index.css` |
| `.htaccess` cho thư mục con: `RewriteBase /dangbo/`, HTTPS, SPA fallback về `/dangbo/index.html`, không xin camera/GPS. Header bảo mật kế thừa .htaccess gốc | `dangbo/public/.htaccess` |
| **Service worker web lương bỏ qua `/dangbo/`** (trước đó, khi mất mạng nó sẽ trả app lương cho đường dẫn Đảng bộ) | `public/sw.js` |
| Lệnh npm: `dev:dangbo`, `build:dangbo`, `preview:dangbo`, `deploy:dangbo` | `package.json` |
| Deploy `--site dangbo`: đẩy `dist-dangbo/` vào `<FTP_REMOTE_DIR>/dangbo` (mặc định `/public_html/dangbo`), **chặn** nếu đích trùng thư mục gốc web lương. Bước dọn asset chỉ đụng `dangbo/assets/` | `scripts/deploy-ftp.mjs` |
| Cổng công khai: trang chủ + 4 chuyên mục (chưa có bài, GĐ5), nút **Đăng nhập Nội bộ** góc phải | `pages/HomePage.tsx`, `CategoryPage.tsx`, `components/PublicLayout.tsx` |
| Đăng nhập chung (`AuthContext` + `auth-lockout`), chống chuyển hướng ra ngoài (`safeRedirect`) | `pages/LoginPage.tsx` |
| Vùng Nội bộ: bắt buộc đăng nhập; TK còn mật khẩu tạm được dẫn sang `/change-password` của web lương; menu phân hệ (giữ chỗ GĐ2–GĐ6) | `components/RequireAuth.tsx`, `InternalLayout.tsx`, `pages/InternalPages.tsx` |
| Cảnh báo Bí mật Nhà nước (dùng lại ở mọi chỗ đăng bài/tải file) | `components/SecretWarning.tsx` |
| Test vitest `safeRedirect` + chuyên mục | `src-dangbo/lib/site.test.ts` |
| **Nút chuyển hệ thống** (biểu tượng lưới) ở header cả hai site: menu Hệ thống lương / Đảng bộ V75, mục đang dùng có dấu tích. Cùng tên miền nên chuyển không phải đăng nhập lại. GĐ0 hiện cho mọi người đã đăng nhập; GĐ1 truyền `visible` để chỉ hiện với người có vai trò Đảng + admin | `src/components/AppSwitcher.tsx`, `src/components/Header.tsx`, `src-dangbo/components/InternalLayout.tsx` |
| Trang /login web lương **không** có ô chọn hệ thống. Riêng link `/login?den=dangbo` (gửi cho đảng viên): nút thành đỏ "Đăng nhập vào Đảng bộ", đăng nhập xong vào `/dangbo/noi-bo` | `src/pages/LoginPage.tsx`, `src/lib/loginTarget.ts` (+ test) |
| Cấu hình xem trước `dangbo-dev` (mở `http://localhost:5174/dangbo/`) | `.claude/launch.json` |

Kiểm tra: `npm run typecheck` ✓ · `npm run test` 137/137 ✓ · `npm run build` ✓ · `npm run build:dangbo` ✓. Chạy thử trên trình duyệt: trang chủ, chuyên mục, mọi link đều có tiền tố `/dangbo`, ảnh tải được, `/dangbo/noi-bo/...` chuyển sang `/dangbo/dang-nhap` (giữ đường quay lại), giao diện điện thoại 375px không tràn ngang.
**Chưa thử đăng nhập thật** (GĐ1 tạo tài khoản thử).

## Deploy (thứ tự bắt buộc)

```powershell
npm run build
npm run deploy          # 1. web lương TRƯỚC: đưa sw.js mới (bỏ qua /dangbo) lên
npm run build:dangbo
npm run deploy:dangbo   # 2. site Đảng bộ vào public_html/dangbo
```
Không cần tạo gì thêm trên cPanel. Mở https://v75.io.vn/dangbo/ để kiểm tra.

## Ghi chú kỹ thuật

- Hai ứng dụng cùng origin nên dùng chung localStorage (phiên đăng nhập, cache hồ sơ `v75:auth_profile_cache:v1`, cùng định dạng). Vì vậy lỗi bảo mật (XSS) ở site này cũng ảnh hưởng site kia: giữ nguyên quy tắc không render HTML thô do người dùng nhập.
- `.htaccess` trong `/dangbo/` có `RewriteEngine` riêng nên luật SPA của web lương không áp vào đây; ngược lại, web lương không bao giờ nhận các đường dẫn `/dangbo/...`.
- Web lương không có route nào tên `/dangbo`. Trước khi deploy site Đảng bộ, đường dẫn này rơi vào trang 404 của web lương.
- Site Đảng bộ không đăng ký service worker.
- GĐ0 chưa có bảng hay migration nào. Lọc theo vai trò Đảng làm ở GĐ1.
