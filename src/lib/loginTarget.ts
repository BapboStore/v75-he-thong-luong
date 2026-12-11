/**
 * Module 9 — liên kết giữa Hệ thống lương (/) và Cổng thông tin Đảng bộ
 * (/dangbo/). Hai ứng dụng cùng tên miền nên dùng chung phiên đăng nhập.
 *
 * - Nút chuyển đổi trong trang: `AppSwitcher` (src/components/AppSwitcher.tsx).
 * - Link đăng nhập đi thẳng vào Đảng bộ: /login?den=dangbo (trang đăng nhập
 *   KHÔNG hiện ô chọn; chỉ link này mới chuyển sang Đảng bộ sau khi đăng nhập).
 */
export type AppKey = 'luong' | 'dangbo'

export const DANGBO_HOME = '/dangbo/noi-bo'

export const APP_LINKS: Record<AppKey, string> = {
  luong: '/',
  dangbo: DANGBO_HOME,
}

/** Đọc ?den= trên URL trang /login; chỉ nhận 'dangbo', còn lại về Hệ thống lương. */
export function loginTargetFromSearch(search: string): AppKey {
  return new URLSearchParams(search).get('den') === 'dangbo' ? 'dangbo' : 'luong'
}
