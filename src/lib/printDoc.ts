/**
 * In 1 tài liệu HTML độc lập qua iframe ẩn (v0.47) — dùng cho bảng chấm công
 * mẫu C01a, quyết định nâng lương, danh sách chi thưởng. Không đụng giao diện
 * trang đang mở (khác printMiaElement in vùng có sẵn trên trang).
 */

export const escapeHtml = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

const BASE_CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Times New Roman', Times, serif; color: #000; background: #fff; }
  table { border-collapse: collapse; }
`

export function printHtml(opts: { title: string; body: string; css?: string; landscape?: boolean; margin?: string }): void {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  document.body.appendChild(frame)
  const doc = frame.contentDocument!
  doc.open()
  doc.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(opts.title)}</title>
<style>@page { size: A4 ${opts.landscape ? 'landscape' : 'portrait'}; margin: ${opts.margin ?? '10mm'}; }${BASE_CSS}${opts.css ?? ''}</style>
</head><body>${opts.body}</body></html>`)
  doc.close()
  const win = frame.contentWindow!
  const cleanup = () => setTimeout(() => frame.remove(), 500)
  win.addEventListener('afterprint', cleanup)
  // Chờ font/ảnh trong iframe dựng xong rồi mới in
  setTimeout(() => { win.focus(); win.print(); setTimeout(cleanup, 60_000) }, 250)
}
