/**
 * Module 9 — Cổng thông tin Đảng bộ V75: hằng số + hàm thuần dùng chung.
 * (GĐ0: khung site. Dữ liệu tin/thông báo nối DB ở GĐ2 và GĐ5.)
 */

export const PARTY_ORG = {
  /** Tên đầy đủ của Đảng bộ */
  name: 'Đảng bộ Trung tâm Vận tải đối ngoại V75',
  /** Dòng nhỏ phía trên tên (cấp trên trực tiếp) — sửa khi Đảng ủy xác nhận */
  parentName: 'Đảng Cộng sản Việt Nam',
  shortName: 'Đảng bộ V75',
  /** Nhóm menu nghiệp vụ chi bộ (thí điểm: Chi bộ Phòng TCHC-KT) */
  pilotBranch: 'Chi bộ',
} as const

/** Web Hệ thống lương — nơi đổi mật khẩu, quản lý tài khoản. */
export const MAIN_SITE_URL = 'https://v75.io.vn'

/**
 * Đường dẫn gốc của site Đảng bộ: '/dangbo/' (Vite `base`). Site chạy CÙNG
 * tên miền với web lương ⇒ dùng chung phiên đăng nhập (đăng nhập một nơi là
 * vào được cả hai).
 */
export const BASE_PATH = import.meta.env.BASE_URL

/** Tên basename cho React Router (bỏ dấu '/' cuối): '/dangbo'. */
export const ROUTER_BASENAME = BASE_PATH.replace(/\/+$/, '') || '/'

/** URL file tĩnh trong dangbo/public/ (vd asset('logo.png') → '/dangbo/logo.png'). */
export function asset(name: string): string {
  return `${BASE_PATH}${name.replace(/^\/+/, '')}`
}

/** Cảnh báo bắt buộc tại mọi khu vực đăng bài / tải file. */
export const SECRET_WARNING =
  'Không tải lên tài liệu thuộc danh mục Bí mật Nhà nước (Mật, Tối mật, Tuyệt mật).'

export interface PublicCategory {
  slug: string
  title: string
  description: string
}

/** Chuyên mục của Cổng công khai (bài viết sẽ có từ GĐ5). */
export const PUBLIC_CATEGORIES: readonly PublicCategory[] = [
  {
    slug: 'tin-hoat-dong',
    title: 'Tin hoạt động',
    description: 'Hoạt động nổi bật của Đảng bộ và các chi bộ trực thuộc.',
  },
  {
    slug: 'hoc-tap-lam-theo-bac',
    title: 'Học tập và làm theo Bác',
    description: 'Học tập và làm theo tư tưởng, đạo đức, phong cách Hồ Chí Minh.',
  },
  {
    slug: 'guong-dien-hinh',
    title: 'Gương điển hình tiên tiến',
    description: 'Tập thể, cá nhân tiêu biểu trong Đảng bộ.',
  },
  {
    slug: 'cong-tac-trien-khai',
    title: 'Công tác triển khai',
    description: 'Triển khai nghị quyết, chỉ thị và nhiệm vụ trọng tâm.',
  },
] as const

export function categoryBySlug(slug: string | undefined): PublicCategory | undefined {
  return PUBLIC_CATEGORIES.find((c) => c.slug === slug)
}

/**
 * Đường quay lại sau khi đăng nhập: chỉ chấp nhận đường dẫn nội bộ của site
 * (bắt đầu bằng một dấu "/"), không cho "//host" hay "https://…" để tránh
 * bị lợi dụng chuyển hướng sang trang ngoài.
 */
export function safeRedirect(path: unknown, fallback = '/noi-bo'): string {
  if (typeof path !== 'string') return fallback
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return fallback
  if (path === '/dang-nhap' || path.startsWith('/dang-nhap?')) return fallback
  return path
}
