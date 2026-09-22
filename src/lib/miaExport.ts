/**
 * V75 — Xuất Excel / Word + in cô lập cho các bảng kê Thanh toán Mia (Module 7).
 *
 * - Excel: dùng `exceljs` (KHÔNG dùng `xlsx`/SheetJS Community đang dùng ở
 *   nơi khác trong dự án — bản Community của SheetJS KHÔNG ghi được style
 *   khi xuất file, đã kiểm chứng thực tế: set `cell.s` xong đọc lại XML
 *   thấy bị bỏ qua hoàn toàn, chỉ bản Pro trả phí mới ghi style). ExcelJS
 *   là thư viện mã nguồn mở, ghi đầy đủ font/viền/tô màu/khổ in, cho ra
 *   file "cố định mẫu" — mở lên là đúng định dạng, in luôn không cần sửa.
 *   Nạp động (dynamic import) khi bấm nút, không nằm trong bundle khởi động.
 * - Word: KHÔNG thêm thư viện docx mới (tránh phình bundle) — dùng kỹ thuật
 *   phổ biến "HTML giả .doc": xuất file HTML có khai báo namespace Office +
 *   khối `@page Section1` (Word đọc đúng khổ giấy/hướng trang từ khối này,
 *   khác CSS `@page` thường mà Word bỏ qua), đặt phần mở rộng .doc + MIME
 *   application/msword. Word/LibreOffice mở bằng bộ lọc nhập HTML, giữ
 *   đúng bảng biểu + tiếng Việt Unicode, người dùng sửa được bình thường.
 * - In cô lập: chèn 1 thẻ <style> tạm ép @page đúng khổ A4 + ẩn toàn bộ
 *   trang (kể cả Sidebar/Header) trừ vùng bảng kê, gọi window.print(), rồi
 *   gỡ thẻ style — không đụng tới luồng in phiếu lương (Module 5) đang có.
 */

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
// Bản sao KHÔNG bị giới hạn khổ/cuộn của Dialog — nền tảng chung cho cả
// in và xuất PDF (xem giải thích lỗi ở đầu file, mục sửa lỗi v0.29.5).
// =============================================================

/**
 * Bảng kê hiển thị trong Dialog nằm trong 1 lớp cha có `max-h-[90vh]
 * overflow-y-auto` (xem `src/components/ui/dialog.tsx`) + bản thân nó có
 * `overflow-x-auto` (bảng nhiều cột). html2canvas/window.print() chỉ chụp
 * đúng phần đang HIỂN THỊ trong khung cuộn đó — với bảng dài/rộng thì bị
 * cắt mất, ra file "xấu"/lệch khổ hoặc in chỉ được đúng phần đang cuộn
 * tới. Khắc phục: nhân bản (deep clone) nội dung, gắn THẲNG vào `<body>`
 * (thoát khỏi mọi `overflow`/`max-height` của Dialog), bỏ mọi giới hạn
 * kích thước trên bản sao, dùng bản sao đó để chụp/in, xong gỡ đi.
 */
function createUnconstrainedClone(source: HTMLElement, widthPx: number): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement
  clone.removeAttribute('id')
  clone.style.position = 'fixed'
  clone.style.left = '0'
  clone.style.top = '0'
  clone.style.zIndex = '-1' // không che màn hình khi đang ở chế độ xem thường
  clone.style.width = `${widthPx}px`
  clone.style.maxWidth = 'none'
  clone.style.maxHeight = 'none'
  clone.style.overflow = 'visible'
  clone.style.margin = '0'
  document.body.appendChild(clone)
  return clone
}

// =============================================================
// In cô lập — đúng khổ A4, in ĐỦ toàn bộ nội dung (không chỉ phần đang cuộn)
// =============================================================

/** In 1 element DOM riêng biệt, ép khổ A4 (ngang/dọc tuỳ chọn), ẩn hết phần còn lại của trang. */
export function printMiaElement(source: HTMLElement, orientation: 'portrait' | 'landscape' = 'landscape'): void {
  const printId = 'mia-print-target'
  // Khổ A4 ngang ~277mm vùng in (trừ lề) ≈ 1050px ở 96dpi; dọc hẹp hơn — nới rộng qua clone để chữ không bị vỡ dòng lạ.
  const clone = createUnconstrainedClone(source, orientation === 'landscape' ? 1500 : 1000)
  clone.id = printId

  const style = document.createElement('style')
  style.id = 'mia-print-style'
  style.textContent = `
    @page { size: A4 ${orientation}; margin: 10mm; }
    @media print {
      body > *:not(#${printId}) { display: none !important; }
      #${printId} {
        display: block !important; position: static !important; z-index: auto !important;
        width: 100% !important; max-width: none !important; max-height: none !important; overflow: visible !important;
      }
    }
  `
  document.head.appendChild(style)

  const cleanup = () => {
    style.remove()
    clone.remove()
    window.removeEventListener('afterprint', cleanup)
  }
  window.addEventListener('afterprint', cleanup)
  window.print()
  // Phòng khi trình duyệt không bắn 'afterprint' (một số WebView) — tự dọn sau 8s.
  setTimeout(cleanup, 8000)
}

/**
 * Xuất PDF từ 1 element trong Dialog — LUÔN chụp qua bản sao không giới
 * hạn (xem `createUnconstrainedClone`) để không bị cắt xén như trực tiếp
 * chụp phần tử đang hiển thị trong khung cuộn.
 */
export async function exportMiaElementToPdf(opts: {
  source: HTMLElement
  fileName: string
  title: string
  orientation: 'portrait' | 'landscape'
}): Promise<void> {
  const { exportElementToPdf } = await import('@/lib/pdf')
  const clone = createUnconstrainedClone(opts.source, opts.orientation === 'landscape' ? 1500 : 1000)
  try {
    await exportElementToPdf({
      element: clone, fileName: opts.fileName, title: opts.title,
      format: 'a4', orientation: opts.orientation,
    })
  } finally {
    clone.remove()
  }
}

// =============================================================
// Gộp hoá đơn đính kèm làm phụ lục — CHỈ dùng cho bảng kê Xăng dầu (v0.30).
//
// Quyết định phạm vi 2026-09-22: khi "Tải PDF"/"In" bảng kê Xăng dầu, các
// hoá đơn PDF đã đính kèm (`mia_invoice_files`, itemTable='fuel') được render
// từng trang qua pdfjs-dist thành ảnh rồi nối tiếp vào SAU bảng chính trong
// CÙNG 1 file; file XML không có hình thể hiện thì liệt kê tên ở 1 trang phụ
// lục dạng ảnh text (dựng qua DOM + html2canvas như phần còn lại của file
// này — tránh vẽ text trực tiếp bằng jsPDF vì font mặc định không có dấu
// tiếng Việt). Cầu đường/Lưu đêm KHÔNG áp dụng, giữ nguyên hành vi cũ.
// =============================================================

export interface InvoiceAppendixFile {
  file_name: string
  storage_path: string
  file_type: string | null
}

function isPdfInvoiceFile(f: InvoiceAppendixFile): boolean {
  return f.file_name.toLowerCase().endsWith('.pdf') || (f.file_type ?? '').toLowerCase().includes('pdf')
}

/** Render mỗi trang của 1 file PDF (đã tải về dạng Blob) thành 1 ảnh JPEG. */
async function renderPdfBlobToImages(blob: Blob, maxPages = 5): Promise<{ dataUrl: string; widthPx: number; heightPx: number }[]> {
  const { loadPdfjs } = await import('@/lib/invoiceExtract')
  const pdfjs = await loadPdfjs()
  const buf = await blob.arrayBuffer()
  const doc = await pdfjs.getDocument({ data: buf }).promise
  const n = Math.min(doc.numPages, maxPages)
  const images: { dataUrl: string; widthPx: number; heightPx: number }[] = []
  for (let p = 1; p <= n; p++) {
    const page = await doc.getPage(p)
    const viewport = page.getViewport({ scale: 2 })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    const ctx = canvas.getContext('2d')
    if (!ctx) continue
    await page.render({ canvasContext: ctx, viewport }).promise
    images.push({ dataUrl: canvas.toDataURL('image/jpeg', 0.9), widthPx: viewport.width, heightPx: viewport.height })
  }
  return images
}

/** Dựng 1 trang ảnh (qua html2canvas, KHÔNG dùng innerHTML — tên file do NV đặt, tránh chèn HTML lạ) liệt kê tên các chứng từ không có hình thể hiện (XML...). */
async function buildTextListCanvas(heading: string, items: string[]): Promise<HTMLCanvasElement> {
  const html2canvas = (await import('html2canvas')).default
  const div = document.createElement('div')
  div.style.position = 'fixed'
  div.style.left = '0'
  div.style.top = '0'
  div.style.zIndex = '-1'
  div.style.width = '800px'
  div.style.background = '#ffffff'
  div.style.color = '#000000'
  div.style.fontFamily = 'Arial, Helvetica, sans-serif'
  div.style.padding = '24px'

  const h3 = document.createElement('h3')
  h3.style.margin = '0 0 12px'
  h3.style.fontSize = '16px'
  h3.textContent = heading
  div.appendChild(h3)

  const ol = document.createElement('ol')
  ol.style.fontSize = '13px'
  ol.style.lineHeight = '1.8'
  ol.style.paddingLeft = '20px'
  for (const item of items) {
    const li = document.createElement('li')
    li.textContent = item
    ol.appendChild(li)
  }
  div.appendChild(ol)

  document.body.appendChild(div)
  try {
    return await html2canvas(div, { scale: 2, backgroundColor: '#ffffff', logging: false })
  } finally {
    div.remove()
  }
}

/**
 * Xuất PDF bảng kê Xăng dầu + gộp phụ lục hoá đơn đính kèm (chỉ dùng cho
 * Fuel — xem giải thích phạm vi ở đầu mục). `fetchBlob` do trang gọi truyền
 * vào (đọc file qua signed URL của Supabase Storage).
 */
export async function exportFuelPdfWithInvoices(opts: {
  source: HTMLElement
  fileName: string
  title: string
  orientation: 'portrait' | 'landscape'
  invoiceFiles: InvoiceAppendixFile[]
  fetchBlob: (storagePath: string) => Promise<Blob>
}): Promise<void> {
  const { buildElementPdf } = await import('@/lib/pdf')
  const clone = createUnconstrainedClone(opts.source, opts.orientation === 'landscape' ? 1500 : 1000)
  try {
    const pdf = await buildElementPdf({
      element: clone, fileName: opts.fileName, title: opts.title,
      format: 'a4', orientation: opts.orientation,
    })

    const pageWidth = pdf.internal.pageSize.getWidth()
    const pageHeight = pdf.internal.pageSize.getHeight()
    const margin = 10
    const maxW = pageWidth - margin * 2
    const maxH = pageHeight - margin * 2

    const noImageNames: string[] = []
    for (const f of opts.invoiceFiles) {
      if (!isPdfInvoiceFile(f)) { noImageNames.push(f.file_name); continue }
      try {
        const blob = await opts.fetchBlob(f.storage_path)
        const images = await renderPdfBlobToImages(blob)
        for (const img of images) {
          pdf.addPage()
          const ratio = Math.min(maxW / img.widthPx, maxH / img.heightPx)
          const w = img.widthPx * ratio
          const h = img.heightPx * ratio
          pdf.addImage(img.dataUrl, 'JPEG', margin + (maxW - w) / 2, margin + (maxH - h) / 2, w, h)
        }
      } catch {
        noImageNames.push(`${f.file_name} (không đọc được nội dung để chèn ảnh)`)
      }
    }

    if (noImageNames.length > 0) {
      const canvas = await buildTextListCanvas('Phụ lục — Chứng từ không có hình thể hiện (XML/khác)', noImageNames)
      pdf.addPage()
      const ratio = maxW / canvas.width
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', margin, margin, maxW, Math.min(canvas.height * ratio, maxH))
    }

    pdf.save(`${safeFileName(opts.fileName)}.pdf`)
  } finally {
    clone.remove()
  }
}

/**
 * In bảng kê Xăng dầu + gộp phụ lục hoá đơn đính kèm — dựng thêm các trang
 * ảnh (PDF đính kèm render qua pdfjs-dist) và 1 trang liệt kê tên (XML/khác)
 * ngay trong bản sao dùng để in (xem {@link createUnconstrainedClone}), mỗi
 * trang phụ lục ép ngắt trang bằng CSS `break-before: page` để in đúng khổ
 * A4 nối tiếp bảng chính trong 1 lần in.
 */
export async function printFuelWithInvoices(
  source: HTMLElement,
  orientation: 'portrait' | 'landscape',
  invoiceFiles: InvoiceAppendixFile[],
  fetchBlob: (storagePath: string) => Promise<Blob>,
): Promise<void> {
  const printId = 'mia-print-target'
  const clone = createUnconstrainedClone(source, orientation === 'landscape' ? 1500 : 1000)
  clone.id = printId

  const noImageNames: string[] = []
  for (const f of invoiceFiles) {
    if (!isPdfInvoiceFile(f)) { noImageNames.push(f.file_name); continue }
    try {
      const blob = await fetchBlob(f.storage_path)
      const images = await renderPdfBlobToImages(blob)
      for (const img of images) {
        const wrap = document.createElement('div')
        wrap.style.breakBefore = 'page'
        wrap.style.pageBreakBefore = 'always'
        wrap.style.padding = '10mm'
        const imgEl = document.createElement('img')
        imgEl.src = img.dataUrl
        imgEl.style.width = '100%'
        imgEl.style.height = 'auto'
        imgEl.style.display = 'block'
        wrap.appendChild(imgEl)
        clone.appendChild(wrap)
      }
    } catch {
      noImageNames.push(`${f.file_name} (không đọc được nội dung để chèn ảnh)`)
    }
  }
  if (noImageNames.length > 0) {
    const canvas = await buildTextListCanvas('Phụ lục — Chứng từ không có hình thể hiện (XML/khác)', noImageNames)
    const wrap = document.createElement('div')
    wrap.style.breakBefore = 'page'
    wrap.style.pageBreakBefore = 'always'
    wrap.style.padding = '10mm'
    const imgEl = document.createElement('img')
    imgEl.src = canvas.toDataURL('image/png')
    imgEl.style.width = '100%'
    imgEl.style.height = 'auto'
    imgEl.style.display = 'block'
    wrap.appendChild(imgEl)
    clone.appendChild(wrap)
  }

  const style = document.createElement('style')
  style.id = 'mia-print-style'
  style.textContent = `
    @page { size: A4 ${orientation}; margin: 10mm; }
    @media print {
      body > *:not(#${printId}) { display: none !important; }
      #${printId} {
        display: block !important; position: static !important; z-index: auto !important;
        width: 100% !important; max-width: none !important; max-height: none !important; overflow: visible !important;
      }
    }
  `
  document.head.appendChild(style)

  const cleanup = () => {
    style.remove()
    clone.remove()
    window.removeEventListener('afterprint', cleanup)
  }
  window.addEventListener('afterprint', cleanup)
  window.print()
  setTimeout(cleanup, 8000)
}

// =============================================================
// Xuất Word (.doc — HTML tương thích Word, khổ giấy CỐ ĐỊNH qua mso @page)
// =============================================================

/**
 * @param landscape true = A4 ngang (mặc định — hợp bảng kê nhiều cột).
 * @param innerHtml Nội dung bên trong thẻ `<div class="Section1">` — dùng
 *   `<table>` với `<col>` khai độ rộng cột để Word không tự co giãn lung tung.
 */
export function exportHtmlToWord(innerHtml: string, title: string, fileName: string, landscape = true): void {
  const pageSize = landscape ? '842.0pt 595.0pt' : '595.0pt 842.0pt' // A4: 21×29.7cm quy ra pt
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->
<style>
  @page Section1 {
    size: ${pageSize};
    ${landscape ? 'mso-page-orientation: landscape;' : ''}
    margin: 1.3cm 1cm 1.3cm 1cm;
  }
  div.Section1 { page: Section1; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; }
  table { border-collapse: collapse; width: 100%; table-layout: fixed; }
  th, td { border: 0.5pt solid #000; padding: 3pt 4pt; font-size: 9.5pt; word-wrap: break-word; }
  th { background: #E5E7EB; font-weight: bold; text-align: center; }
  h2 { font-size: 14pt; margin: 4pt 0; }
</style>
</head>
<body><div class="Section1">${innerHtml}</div></body>
</html>`
  const blob = new Blob(['﻿' + html], { type: 'application/msword' })
  downloadBlob(blob, `${safeFileName(fileName)}.doc`)
}

// =============================================================
// Xuất Excel — ExcelJS: style thật + khổ in cố định A4 ngang
// =============================================================

export interface MiaExcelColumn {
  header: string
  key: string
  /** Độ rộng cột (đơn vị ký tự Excel — 1 cột ~ 1 ký tự Calibri 11). */
  width: number
  /** Định dạng số Excel, vd '#,##0' cho tiền VND. Bỏ trống = văn bản. */
  numFmt?: string
  align?: 'left' | 'center' | 'right'
}

export interface MiaExcelSpec {
  /** Tên đơn vị + đội — 2 dòng đầu góc trái. */
  doi: string
  /** Mẫu số + văn bản ban hành — góc phải, có thể để trống nếu bảng kê không có mẫu số chính thức. */
  maSo?: string
  banHanh?: string
  title: string
  subtitle?: string
  /** Cặp nhãn/giá trị hiển thị 2 cột × N hàng phía trên bảng (thông tin lái xe/xe). */
  metaLines: [string, string][]
  columns: MiaExcelColumn[]
  rows: Record<string, string | number | null>[]
  /** key cột đặt nhãn "Tổng cộng" (thường là cột đầu bảng số liệu) và key cột tổng tiền. */
  totalLabelKey: string
  totalValueKey: string
  totalValue: number
  soTienBangChu: string
  ghiChu?: string
  nguoiKy: string
}

const THIN = { style: 'thin' as const, color: { argb: 'FF000000' } }
const BORDER_ALL = { top: THIN, left: THIN, bottom: THIN, right: THIN }

export async function exportMiaExcelStyled(fileName: string, spec: MiaExcelSpec): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'V75 - He thong luong'
  wb.created = new Date()

  const ws = wb.addWorksheet('BangKe', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
    views: [{ showGridLines: false }],
  })

  const colCount = spec.columns.length
  const lastColLetter = ws.getColumn(colCount).letter

  ws.columns = spec.columns.map(c => ({ key: c.key, width: c.width }))

  let r = 1
  // Letterhead — spec.doi có thể chứa nhiều dòng (\n) — bật wrapText + hàng cao hơn để hiện đủ.
  const doiCell = ws.getCell(r, 1)
  doiCell.value = spec.doi
  doiCell.font = { bold: true, size: 12 }
  if (spec.doi.includes('\n')) {
    doiCell.alignment = { wrapText: true, vertical: 'top' }
    ws.getRow(r).height = 15 * (spec.doi.split('\n').length)
  }
  if (spec.maSo) {
    ws.mergeCells(r, colCount - 1, r, colCount)
    const c = ws.getCell(r, colCount - 1)
    c.value = spec.maSo
    c.font = { bold: true, size: 10 }
    c.alignment = { horizontal: 'right' }
  }
  r++
  if (spec.banHanh) {
    ws.mergeCells(r, colCount - 2, r, colCount)
    const c = ws.getCell(r, colCount - 2)
    c.value = spec.banHanh
    c.font = { size: 8, italic: true }
    c.alignment = { horizontal: 'right', wrapText: true }
  }
  r += 2

  // Tiêu đề
  ws.mergeCells(r, 1, r, colCount)
  const titleCell = ws.getCell(r, 1)
  titleCell.value = spec.title
  titleCell.font = { bold: true, size: 14 }
  titleCell.alignment = { horizontal: 'center' }
  r++
  if (spec.subtitle) {
    ws.mergeCells(r, 1, r, colCount)
    const c = ws.getCell(r, 1)
    c.value = spec.subtitle
    c.alignment = { horizontal: 'center' }
    r++
  }
  r++

  // Thông tin lái xe/xe — 2 cột nhãn/giá trị mỗi hàng, 2 cặp/hàng
  for (let i = 0; i < spec.metaLines.length; i += 2) {
    const [l1, v1] = spec.metaLines[i]
    ws.getCell(r, 1).value = l1 + ':'
    ws.getCell(r, 1).font = { size: 10 }
    ws.mergeCells(r, 2, r, Math.ceil(colCount / 2))
    ws.getCell(r, 2).value = v1
    ws.getCell(r, 2).font = { bold: true, size: 10 }
    if (spec.metaLines[i + 1]) {
      const [l2, v2] = spec.metaLines[i + 1]
      const midCol = Math.ceil(colCount / 2) + 1
      ws.getCell(r, midCol).value = l2 + ':'
      ws.getCell(r, midCol).font = { size: 10 }
      ws.mergeCells(r, midCol + 1, r, colCount)
      ws.getCell(r, midCol + 1).value = v2
      ws.getCell(r, midCol + 1).font = { bold: true, size: 10 }
    }
    r++
  }
  r++

  // Header bảng
  const headerRowIdx = r
  spec.columns.forEach((c, i) => {
    const cell = ws.getCell(headerRowIdx, i + 1)
    cell.value = c.header
    cell.font = { bold: true }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } }
    cell.border = BORDER_ALL
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })
  ws.getRow(headerRowIdx).height = 24
  r++

  // Dữ liệu
  for (const row of spec.rows) {
    spec.columns.forEach((c, i) => {
      const cell = ws.getCell(r, i + 1)
      cell.value = row[c.key] ?? ''
      cell.border = BORDER_ALL
      cell.alignment = { horizontal: c.align ?? (c.numFmt ? 'right' : 'left'), vertical: 'middle' }
      if (c.numFmt) cell.numFmt = c.numFmt
    })
    r++
  }

  // Tổng cộng
  const totalIdx = spec.columns.findIndex(c => c.key === spec.totalLabelKey)
  const valueIdx = spec.columns.findIndex(c => c.key === spec.totalValueKey)
  if (totalIdx >= 0 && valueIdx >= 0 && valueIdx > totalIdx) {
    ws.mergeCells(r, 1, r, valueIdx)
  }
  const totalLabelCell = ws.getCell(r, 1)
  totalLabelCell.value = 'Tổng cộng'
  totalLabelCell.font = { bold: true }
  totalLabelCell.alignment = { horizontal: 'center' }
  totalLabelCell.border = BORDER_ALL
  const totalValueCell = ws.getCell(r, valueIdx + 1)
  totalValueCell.value = spec.totalValue
  totalValueCell.font = { bold: true }
  totalValueCell.numFmt = '#,##0'
  totalValueCell.alignment = { horizontal: 'right' }
  totalValueCell.border = BORDER_ALL
  r += 2

  ws.mergeCells(r, 1, r, colCount)
  ws.getCell(r, 1).value = `Tổng số tiền (viết bằng chữ): ${spec.soTienBangChu}`
  ws.getCell(r, 1).font = { italic: true }
  r++
  if (spec.ghiChu) {
    ws.mergeCells(r, 1, r, colCount)
    ws.getCell(r, 1).value = spec.ghiChu
    r++
  }
  r += 2

  ws.mergeCells(r, colCount - 2, r, colCount)
  ws.getCell(r, colCount - 2).value = `Hà Nội, ngày ${new Date().getDate()} tháng ${new Date().getMonth() + 1} năm ${new Date().getFullYear()}`
  ws.getCell(r, colCount - 2).alignment = { horizontal: 'center' }
  r++
  ws.mergeCells(r, colCount - 2, r, colCount)
  const signLabel = ws.getCell(r, colCount - 2)
  signLabel.value = 'Lái xe'
  signLabel.font = { bold: true }
  signLabel.alignment = { horizontal: 'center' }
  r++
  ws.mergeCells(r, colCount - 2, r, colCount)
  const signNote = ws.getCell(r, colCount - 2)
  signNote.value = '(Ký, ghi rõ họ và tên)'
  signNote.font = { italic: true, size: 9 }
  signNote.alignment = { horizontal: 'center' }
  r += 4
  ws.mergeCells(r, colCount - 2, r, colCount)
  const signName = ws.getCell(r, colCount - 2)
  signName.value = spec.nguoiKy
  signName.font = { bold: true }
  signName.alignment = { horizontal: 'center' }

  // Vùng in cố định — khớp toàn bộ nội dung đã vẽ (mở lên bấm in là đúng luôn)
  ws.pageSetup.printArea = `A1:${lastColLetter}${r}`

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  downloadBlob(blob, `${safeFileName(fileName)}.xlsx`)
}
