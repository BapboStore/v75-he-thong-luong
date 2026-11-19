# Sao lưu & khôi phục V75 (từ v0.48.1)

## Sao lưu tự động

| Hạng mục | Chi tiết |
|---|---|
| Script | `scripts/backup-v75.ps1` (DB) + `scripts/backup-storage.mjs` (file Storage) |
| Cấu hình | `.env.backup` (gitignored; mẫu `.env.backup.example`) |
| Lịch | Task Scheduler **"V75 Backup"**, 12:15 hằng ngày; máy tắt lúc đó thì chạy bù ngay khi bật (StartWhenAvailable) |
| Thư mục | `G:\Data\V75-Backup` (đổi bằng `BACKUP_DIR`) |
| Giữ lại | `db\`: 30 bản mới nhất · `monthly\`: bản đầu mỗi tháng, 24 tháng · `storage\`: bản sao tăng dần mọi bucket |
| Kiểm tra | `LAST_STATUS.txt` (dòng cuối phải là `OK`), nhật ký `backup.log` |

Nội dung bản dump: schema `public` (toàn bộ dữ liệu nghiệp vụ), `auth` (tài khoản + mật khẩu băm), `storage` (metadata file). Mỗi bản được tự kiểm tra bằng `pg_restore -l` và phải có các bảng `salary_records`, `employees`, `users`, `auth.users`.

**Nên làm thêm:** chép `G:\Data\V75-Backup` ra một nơi khác máy (ví dụ thư mục Google Drive của đơn vị, hoặc ổ USB/NAS mỗi tuần). Nếu chỉ để trên một ổ đĩa thì hỏng máy là mất cả bản gốc lẫn bản sao.

Chạy tay:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup-v75.ps1
```

## Khôi phục (khi mất dữ liệu)

1. Không ghi thêm gì vào DB. Chọn bản dump: `G:\Data\V75-Backup\db\v75_<ngày>.dump`.
2. Xem nội dung: `pg_restore -l <file>.dump`.
3. Khôi phục **một bảng** (vd. bảng lương bị xoá nhầm) vào schema tạm rồi chép lại:
   ```powershell
   $env:PGPASSWORD='<DB password>'
   & 'C:\Program Files\PostgreSQL\17\bin\pg_restore.exe' -h aws-1-ap-northeast-2.pooler.supabase.com -p 5432 -U postgres.qvcqkciobetttltlqqjq -d postgres --data-only -t salary_records -f restore_salary.sql <file>.dump
   ```
   Lệnh trên chỉ xuất ra file SQL `restore_salary.sql` (không đụng DB); mở xem, lọc dòng cần rồi chạy bằng `supabase db query --linked -f`.
4. Khôi phục **toàn bộ** sang project Supabase mới: tạo project → chạy migrations 001→mới nhất → `pg_restore --data-only --disable-triggers -n public -n auth -d <url project mới> <file>.dump` → upload lại thư mục `storage\<bucket>` → đổi `VITE_SUPABASE_URL/ANON_KEY` và deploy lại.

Nên **diễn tập khôi phục** ít nhất 1 lần/quý vào một project thử.
