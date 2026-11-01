/**
 * Danh sách chi thưởng lễ, Tết (v0.47, migration 050) — hàm thuần + in/Excel.
 * Mức chi chưa thống nhất ⇒ mỗi đợt có "mức mặc định" nhập tay, sửa từng người.
 */
import { ORG, PRINT_HEADER } from '@/lib/org'
import { escapeHtml, printHtml } from '@/lib/printDoc'
import { soTienBangChu } from '@/lib/vnWords'

export const DIP_OPTIONS: { value: string; label: string }[] = [
  { value: 'tet_duong_lich', label: 'Tết Dương lịch' },
  { value: 'tet_nguyen_dan', label: 'Tết Nguyên đán' },
  { value: 'gio_to', label: 'Giỗ Tổ Hùng Vương' },
  { value: '30_4_1_5', label: '30/4 và 1/5' },
  { value: '2_9', label: 'Quốc khánh 2/9' },
  { value: 'khac', label: 'Khác' },
]
export const dipLabel = (v: string) => DIP_OPTIONS.find(o => o.value === v)?.label ?? v

/** Phòng mặc định KHÔNG lấy vào danh sách khi "Lấy danh sách NV" (NV vẫn thêm tay được). */
export const EXCLUDED_DEPT_CODES = ['LUAN_CHUYEN', 'NGHI_CHO_VIEC']

export interface BonusLine {
  hoTen: string
  deptName: string
  chucVu: string
  mucChi: number
  ghiChu: string
}

export interface BonusGroup { deptName: string; lines: BonusLine[]; total: number }

/** Gom theo phòng (giữ thứ tự phòng như danh sách đưa vào), cộng từng phòng. */
export function groupByDept(lines: BonusLine[]): { groups: BonusGroup[]; total: number; count: number } {
  const map = new Map<string, BonusGroup>()
  for (const l of lines) {
    const g = map.get(l.deptName) ?? { deptName: l.deptName, lines: [], total: 0 }
    g.lines.push(l); g.total += l.mucChi
    map.set(l.deptName, g)
  }
  const groups = [...map.values()]
  return { groups, total: groups.reduce((s, g) => s + g.total, 0), count: lines.length }
}

const vnd = (n: number) => n.toLocaleString('vi-VN')

const CSS = `
  .bn { font-size: 12pt; }
  .head { display: flex; justify-content: space-between; text-align: center; }
  .head > div { width: 48%; }
  .up { text-transform: uppercase; }
  .b { font-weight: bold; }
  .i { font-style: italic; }
  h1 { text-align: center; font-size: 14pt; margin: 16px 0 2px; }
  .sub { text-align: center; margin-bottom: 8px; }
  table.g { width: 100%; border-collapse: collapse; }
  table.g th, table.g td { border: 1px solid #000; padding: 3px 5px; font-size: 11pt; }
  table.g th { text-align: center; }
  table.g td.n { text-align: right; white-space: nowrap; }
  table.g td.c { text-align: center; }
  table.g tr.dept td { font-weight: bold; background: #f0f0f0; }
  table.g tr.tot td { font-weight: bold; }
  .words { margin-top: 6px; }
  .sign { display: grid; grid-template-columns: 1fr 1fr 1fr; text-align: center; margin-top: 14px; }
  .sign .space { height: 70px; }
  @media print { tr { page-break-inside: avoid; } }
`

export function buildBonusHtml(batch: { ten_dot: string; dip: string; ngay_chi: string | null }, lines: BonusLine[]): string {
  const { groups, total, count } = groupByDept(lines)
  let tt = 0
  const body = groups.map(g => `<tr class="dept"><td colspan="6">${escapeHtml(g.deptName)} (${g.lines.length} người)</td></tr>${
    g.lines.map(l => `<tr><td class="c">${++tt}</td><td>${escapeHtml(l.hoTen)}</td><td>${escapeHtml(l.chucVu)}</td><td class="n">${vnd(l.mucChi)}</td><td>${escapeHtml(l.ghiChu)}</td><td></td></tr>`).join('')
  }<tr class="tot"><td></td><td colspan="2">Cộng ${escapeHtml(g.deptName)}</td><td class="n">${vnd(g.total)}</td><td colspan="2"></td></tr>`).join('')
  const [y, m, d] = (batch.ngay_chi ?? '').split('-')
  const ngay = batch.ngay_chi ? `ngày ${d} tháng ${m} năm ${y}` : 'ngày …… tháng …… năm ……'
  return `<div class="bn">
  <div class="head">
    <div><div class="up">${escapeHtml(PRINT_HEADER.parentName)}</div><div class="b up">${escapeHtml(ORG.name)}</div></div>
    <div><div class="b">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div><div class="b">Độc lập - Tự do - Hạnh phúc</div>
      <div class="i" style="margin-top:4px">${escapeHtml(PRINT_HEADER.place)}, ${ngay}</div></div>
  </div>
  <h1>DANH SÁCH CHI THƯỞNG</h1>
  <div class="sub b">${escapeHtml(batch.ten_dot)}</div>
  <table class="g">
    <colgroup><col style="width:6%"><col style="width:28%"><col style="width:20%"><col style="width:16%"><col style="width:15%"><col style="width:15%"></colgroup>
    <thead><tr><th>TT</th><th>Họ và tên</th><th>Chức vụ</th><th>Số tiền (đồng)</th><th>Ghi chú</th><th>Ký nhận</th></tr></thead>
    <tbody>${body}
      <tr class="tot"><td></td><td colspan="2">TỔNG CỘNG (${count} người)</td><td class="n">${vnd(total)}</td><td colspan="2"></td></tr>
    </tbody>
  </table>
  <div class="words">Số tiền bằng chữ: <i>${escapeHtml(soTienBangChu(total))}</i></div>
  <div class="sign">
    <div><b>NGƯỜI LẬP</b><div class="i">(Ký, họ tên)</div><div class="space"></div></div>
    <div><b>KẾ TOÁN TRƯỞNG</b><div class="i">(Ký, họ tên)</div><div class="space"></div></div>
    <div><b>GIÁM ĐỐC</b><div class="i">(Ký, họ tên)</div><div class="space"></div><b class="up">${escapeHtml(PRINT_HEADER.directorName)}</b></div>
  </div>
</div>`
}

export function printBonus(batch: { ten_dot: string; dip: string; ngay_chi: string | null }, lines: BonusLine[]): void {
  printHtml({ title: `Danh sách chi thưởng - ${batch.ten_dot}`, body: buildBonusHtml(batch, lines), css: CSS, margin: '15mm 12mm 15mm 20mm' })
}

export async function exportBonusExcel(batch: { ten_dot: string; ngay_chi: string | null }, lines: BonusLine[]): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Chi thưởng', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  const f = (bold = false, size = 11) => ({ name: 'Times New Roman', size, bold })
  ws.columns = [{ width: 6 }, { width: 30 }, { width: 22 }, { width: 16 }, { width: 18 }, { width: 16 }]
  ws.mergeCells('A1:C1'); ws.getCell('A1').value = PRINT_HEADER.parentName.toUpperCase()
  ws.mergeCells('A2:C2'); ws.getCell('A2').value = ORG.name.toUpperCase(); ws.getCell('A2').font = f(true)
  ws.mergeCells('A4:F4'); ws.getCell('A4').value = 'DANH SÁCH CHI THƯỞNG'; ws.getCell('A4').font = f(true, 14)
  ws.mergeCells('A5:F5'); ws.getCell('A5').value = batch.ten_dot; ws.getCell('A5').font = f(true)
  for (const a of ['A1', 'A2', 'A4', 'A5']) ws.getCell(a).alignment = { horizontal: 'center' }
  const hdr = ws.getRow(7)
  hdr.values = ['TT', 'Họ và tên', 'Chức vụ', 'Số tiền (đồng)', 'Ghi chú', 'Ký nhận']
  hdr.font = f(true); hdr.alignment = { horizontal: 'center', vertical: 'middle' }
  const { groups, total, count } = groupByDept(lines)
  let r = 8, tt = 0
  const border = { top: { style: 'thin' as const }, bottom: { style: 'thin' as const }, left: { style: 'thin' as const }, right: { style: 'thin' as const } }
  const line = (vals: (string | number | null)[], bold = false) => {
    const row = ws.getRow(r++)
    row.values = vals
    row.font = f(bold)
    row.getCell(4).numFmt = '#,##0'
    for (let c = 1; c <= 6; c++) row.getCell(c).border = border
  }
  for (let c = 1; c <= 6; c++) hdr.getCell(c).border = border
  for (const g of groups) {
    line([null, `${g.deptName} (${g.lines.length} người)`], true)
    for (const l of g.lines) line([++tt, l.hoTen, l.chucVu, l.mucChi, l.ghiChu, null])
    line([null, `Cộng ${g.deptName}`, null, g.total], true)
  }
  line([null, `TỔNG CỘNG (${count} người)`, null, total], true)
  ws.getCell(r + 1, 1).value = `Số tiền bằng chữ: ${soTienBangChu(total)}`
  ws.getCell(r + 1, 1).font = { ...f(), italic: true }
  const sg = r + 3
  ;[['A', 'NGƯỜI LẬP'], ['C', 'KẾ TOÁN TRƯỞNG'], ['E', 'GIÁM ĐỐC']].forEach(([col, t]) => {
    const c = ws.getCell(`${col}${sg}`); c.value = t; c.font = f(true); c.alignment = { horizontal: 'center' }
  })
  ws.getCell(`E${sg + 5}`).value = PRINT_HEADER.directorName.toUpperCase()
  ws.getCell(`E${sg + 5}`).font = f(true); ws.getCell(`E${sg + 5}`).alignment = { horizontal: 'center' }

  const buf = await wb.xlsx.writeBuffer()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = `ChiThuong_${batch.ten_dot.replace(/[^\p{L}\p{N}]+/gu, '_')}.xlsx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
