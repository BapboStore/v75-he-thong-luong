// Mật khẩu tạm ngẫu nhiên cho từng tài khoản (v0.48.2) — thay cho MK chung 8888V75.
// Dạng XXXX-XXXX, bỏ ký tự dễ nhầm (0/O, 1/I/L) để đọc/gõ từ phiếu giấy.
// 31^8 ≈ 8,5·10^11 tổ hợp; kết hợp khoá 5 lần sai phía máy chủ là đủ an toàn
// cho mật khẩu dùng một lần (người dùng bắt buộc đổi ở lần đăng nhập đầu).
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export function genTempPassword(): string {
  const out: string[] = []
  const buf = new Uint8Array(1)
  while (out.length < 8) {
    crypto.getRandomValues(buf)
    // Loại bỏ lệch phân phối (rejection sampling)
    if (buf[0] >= 248) continue
    out.push(ALPHABET[buf[0] % ALPHABET.length])
  }
  return `${out.slice(0, 4).join('')}-${out.slice(4).join('')}`
}

/** MK chung cũ — chỉ dùng để NHẬN DIỆN tài khoản chưa đổi, không bao giờ cấp lại. */
export const LEGACY_DEFAULT_PASSWORD = '8888V75'
