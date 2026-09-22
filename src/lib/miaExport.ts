/**
 * V75 — Xuất Excel / Word + in cô lập cho các bảng kê Thanh toán Mia (Module 7).
 *
 * - Excel: dùng `xlsx` (SheetJS) đã có sẵn trong dự án, cùng quy ước với
 *   `src/lib/excel.ts` (AOA header + bảng chi tiết).
 * - Word: KHÔNG thêm thư viện docx mới (tránh phình bundle) — dùng kỹ thuật
 *   phổ biến "HTML giả .doc": xuất file HTML có khai báo namespace Office,
 *   đặt phần mở rộng .doc + MIME application/msword. Word/LibreOffice mở
 *   bằng bộ lọc nhập HTML, giữ đúng bảng biểu + tiếng Việt Unicode, người
 *   dùng sửa được bình thường như file Word thật.
 * - In cô lập: chèn 1 thẻ <style> tạm ép @page đúng khổ A4 + ẩn toàn bộ
 *   trang (kể cả Sidebar/Header) trừ vùng bảng kê, gọi window.print(), rồi
 *   gỡ thẻ style — không đụng tới luồng in phiếu lương (Module 5) đang có.
 */
import * as XLSX from 'xlsx'

function safeFileName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9_.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100) || 'bang_ke'
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url) }, 1000)
}

// =============================================================
// In cô lập — đúng khổ A4, chỉ in vùng bảng kê
// =============================================================

/** In 1 element DOM riêng biệt, ép khổ A4 (ngang/dọc tuỳ chọn), ẩn hết phần còn lại của trang. */
export function printMiaElement(element: HTMLElement, orientation: 'portrait' | 'landscape' = 'landscape'): void {
  const printId = 'mia-print-target'
  element.id = printId
  const style = document.createElement('style')
  style.id = 'mia-print-style'
  style.textContent = `
    @page { size: A4 ${orientation}; margin: 10mm; }
    @media print {
      body * { visibility: hidden !important; }
      #${printId}, #${printId} * { visibility: visible !important; }
      #${printId} { position: absolute; left: 0; top: 0; width: 100%; }
    }
  `
  document.head.appendChild(style)
  const cleanup = () => { style.remove(); window.removeEventListener('afterprint', cleanup) }
  window.addEventListener('afterprint', cleanup)
  window.print()
  // Phòng khi trình duyệt không bắn 'afterprint' (một số WebView) — tự dọn sau 5s.
  setTimeout(cleanup, 5000)
}

// =============================================================
// Xuất Word (.doc — HTML tương thích Word)
// =============================================================

export function exportHtmlToWord(innerHtml: string, title: string, fileName: string): void {
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>
  @page { size: 29.7cm 21cm; margin: 1.2cm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 12px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #000; padding: 4px; font-size: 11px; }
  th { background: #f0f0f0; }
</style>
</head>
<body>${innerHtml}</body>
</html>`
  const blob = new Blob(['﻿' + html], { type: 'application/msword' })
  downloadBlob(blob, `${safeFileName(fileName)}.doc`)
}

// =============================================================
// Xuất Excel — dùng chung 1 khung: meta header + bảng + tổng + chữ ký
// =============================================================

export interface MiaExcelSection {
  /** Các dòng meta phía trên bảng (VD: "Từ ngày... đến ngày...", thông tin lái xe). */
  metaRows: (string | number)[][]
  /** Header bảng (1 hoặc nhiều dòng nếu có ô gộp — đơn giản hoá: chỉ 1 dòng header phẳng). */
  header: string[]
  rows: (string | number)[][]
  /** Dòng tổng cộng, cùng số cột với header. */
  totalRow: (string | number)[]
  soTienBangChu: string
  ghiChu?: string
  nguoiKy: string
}

export function exportMiaExcel(title: string, fileName: string, section: MiaExcelSection): void {
  const wb = XLSX.utils.book_new()
  const aoa: (string | number)[][] = [
    [title],
    ...section.metaRows,
    [],
    section.header,
    ...section.rows,
    section.totalRow,
    [],
    [`Tổng số tiền (viết bằng chữ): ${section.soTienBangChu}`],
  ]
  if (section.ghiChu) aoa.push([section.ghiChu])
  aoa.push([], [], ['', '', 'Lái xe'], ['', '', '(Ký, ghi rõ họ và tên)'], [], [], ['', '', section.nguoiKy])

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = section.header.map((_, i) => ({ wch: i === 0 ? 6 : 18 }))
  XLSX.utils.book_append_sheet(wb, ws, 'BangKe')

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  downloadBlob(blob, `${safeFileName(fileName)}.xlsx`)
}
