/**
 * Thông tin đơn vị dùng cho letterhead phiếu lương / PDF (B2 — v0.18).
 *
 * ► CÁCH THAY TÊN/LOGO THẬT:
 *   - Sửa các giá trị bên dưới thành tên chính thức của đơn vị.
 *   - Logo: đặt file vào `public/logo.png` rồi gán `logoUrl: '/logo.png'`,
 *     hoặc nhúng data URI. Để trống → hiển thị ô chữ viết tắt.
 *
 * Đây là PLACEHOLDER — không phải tên thật, cần đơn vị cung cấp để thay.
 */
export const ORG = {
  /** Đơn vị chủ quản (dòng nhỏ phía trên), có thể để rỗng. */
  parentName: '',
  /** Tên đầy đủ của đơn vị — in đậm trên phiếu lương. */
  name: 'Trung Tâm Vận Tải Đối Ngoại V75',
  /** Tên viết tắt — hiển thị trong ô logo khi chưa có ảnh. */
  shortName: 'V75',
  /** Địa chỉ / dòng phụ dưới tên đơn vị, có thể để rỗng. */
  address: '',
  /**
   * Đường dẫn logo. Đặt file logo vào `public/logo.png` → tự hiển thị.
   * Nếu file chưa tồn tại, letterhead tự fallback về ô chữ viết tắt.
   */
  logoUrl: '/logo.png',
} as const
