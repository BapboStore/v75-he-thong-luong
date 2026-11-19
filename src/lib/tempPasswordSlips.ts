/**
 * Phiếu cấp mật khẩu tạm (v0.48.2) — mỗi nhân viên một phiếu, cắt rời để
 * giao tận tay. Mật khẩu chỉ hiển thị một lần ngay sau khi cấp; hệ thống
 * KHÔNG lưu lại bản rõ.
 */
import { escapeHtml } from '@/lib/printDoc'
import { ORG } from '@/lib/org'

export interface IssuedPassword {
  user_id: string
  cccd: string
  ho_ten: string | null
  department: string | null
  password: string
}

export const LOGIN_URL = 'https://v75.io.vn'

export function buildPasswordSlipsHtml(rows: IssuedPassword[], issuedAt: Date = new Date()): string {
  const date = issuedAt.toLocaleDateString('vi-VN')
  const sorted = [...rows].sort((a, b) =>
    (a.department ?? '').localeCompare(b.department ?? '', 'vi') ||
    (a.ho_ten ?? '').localeCompare(b.ho_ten ?? '', 'vi'))
  const slips = sorted.map(r => `
    <div class="slip">
      <div class="org">${escapeHtml(ORG.name)}</div>
      <div class="title">PHIẾU CẤP MẬT KHẨU ĐĂNG NHẬP</div>
      <table>
        <tr><td>Họ tên</td><td><b>${escapeHtml(r.ho_ten ?? '—')}</b></td></tr>
        <tr><td>Phòng/đội</td><td>${escapeHtml(r.department ?? '—')}</td></tr>
        <tr><td>Trang web</td><td>${escapeHtml(LOGIN_URL)}</td></tr>
        <tr><td>Tên đăng nhập</td><td class="mono">${escapeHtml(r.cccd)} <i>(số CCCD)</i></td></tr>
        <tr><td>Mật khẩu tạm</td><td class="mono pw">${escapeHtml(r.password)}</td></tr>
      </table>
      <div class="note">Gõ đúng chữ IN HOA và dấu gạch ngang. Lần đầu đăng nhập hệ thống bắt buộc đổi mật khẩu mới.
        Không đưa phiếu này cho người khác; đổi xong hãy huỷ phiếu. Cấp ngày ${escapeHtml(date)}.</div>
    </div>`).join('')
  return `<div class="grid">${slips}</div>`
}

export const PASSWORD_SLIPS_CSS = `
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0; }
  .slip { border: 1px dashed #555; padding: 8px 10px; page-break-inside: avoid; break-inside: avoid; font-size: 12px; }
  .org { font-size: 11px; text-transform: uppercase; }
  .title { font-weight: bold; font-size: 13px; margin: 2px 0 6px; }
  .slip table { width: 100%; }
  .slip td { padding: 1px 0; vertical-align: top; }
  .slip td:first-child { width: 34%; color: #333; }
  .mono { font-family: 'Courier New', monospace; }
  .pw { font-size: 16px; font-weight: bold; letter-spacing: 1px; }
  .note { margin-top: 6px; font-size: 10px; font-style: italic; }
`

/** Văn bản thuần để sao chép (dán vào tin nhắn riêng từng người). */
export function passwordsAsText(rows: IssuedPassword[]): string {
  return rows.map(r => `${r.ho_ten ?? r.cccd} — Tên đăng nhập: ${r.cccd} — Mật khẩu tạm: ${r.password}`).join('\n')
}
