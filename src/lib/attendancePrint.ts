/**
 * In / tải Excel bảng chấm công theo ngày — mẫu C01a-HD của đơn vị (v0.47).
 * Căn cứ file "Mẫu bảng chấm công (Phòng ban, bảo vệ, tạp vụ).xlsx" (Lương2026):
 * đầu trang Bộ Ngoại giao / Trung tâm, tiêu đề + tháng, ô mẫu số; bảng TT · Họ
 * và tên · Ngạch bậc · 31 ngày · Quy ra công (Số công hưởng lương thời gian ·
 * Ca đêm · Số công hưởng BHXH); dòng Cộng; ngày ký; Người chấm công · Trưởng
 * phòng · Giám đốc; ký hiệu chấm công. A4 ngang.
 *
 * Quy ra công (hàm thuần `quyRaCong`, có test):
 *   - Lương thời gian = ngày đi làm (trừ ca đêm Đ) + nghỉ hưởng lương (P, L, H, R)
 *   - Ca đêm          = số ô Đ + xĐ (xĐ tính cả công ngày)
 *   - BHXH            = ốm Ô + thai sản TS
 */
import { codeDef, legendFor } from '@/lib/attendanceRules'
import type { MonthDay } from '@/lib/dailyAttendance'
import { ORG, PRINT_HEADER } from '@/lib/org'
import { escapeHtml, printHtml } from '@/lib/printDoc'

export interface TimesheetRow {
  hoTen: string
  ngachBac: string
  /** ký hiệu theo ngày 1..31 (chỉ mục = ngày − 1) */
  codes: (string | null)[]
}

export interface TimesheetData {
  deptName: string
  monthYear: string
  days: MonthDay[]
  rows: TimesheetRow[]
}

const BHXH = new Set(['Ô', 'TS'])

export function quyRaCong(codes: (string | null)[]): { tg: number; dem: number; bhxh: number } {
  let tg = 0, dem = 0, bhxh = 0
  for (const c of codes) {
    const d = codeDef(c)
    if (!d) continue
    if (d.code === 'xĐ') { tg += d.value; dem += d.value }
    else if (d.code === 'Đ') dem += d.value
    else if (BHXH.has(d.code)) bhxh += d.value
    else if (d.work || d.field.office === 'le_tet_hoc_phep') tg += d.value
  }
  const r = (n: number) => Math.round(n * 100) / 100
  return { tg: r(tg), dem: r(dem), bhxh: r(bhxh) }
}

const fmtN = (n: number) => (n ? String(n).replace('.', ',') : '')

const CSS = `
  .ts { font-size: 9pt; }
  .top { display: grid; grid-template-columns: 1fr 1fr 1fr; align-items: start; text-align: center; }
  .up { text-transform: uppercase; }
  .b { font-weight: bold; }
  .i { font-style: italic; }
  .title { font-size: 13pt; font-weight: bold; text-transform: uppercase; }
  .unit { margin: 6px 0 4px; font-size: 10pt; }
  table.g { width: 100%; table-layout: fixed; border: 1.5px double #000; }
  table.g th, table.g td { border: 1px solid #000; padding: 0 1px; text-align: center; vertical-align: middle; }
  table.g th { font-weight: bold; font-size: 8pt; }
  table.g td { height: 18px; font-size: 8pt; }
  table.g td.name { text-align: left; padding-left: 3px; white-space: nowrap; overflow: hidden; }
  table.g .wk { background: #e5e5e5; }
  table.g .na { background: #bdbdbd; }
  table.g tr.sum td { font-weight: bold; }
  .sign { display: grid; grid-template-columns: 1fr 1fr 1fr; text-align: center; margin-top: 4px; font-size: 10pt; }
  .sign .space { height: 60px; }
  .legend { margin-top: 6px; font-size: 8pt; columns: 4; }
  @media print { tr { page-break-inside: avoid; } }
`

export function buildTimesheetHtml(d: TimesheetData): string {
  const [y, m] = d.monthYear.split('-')
  const dayCells = Array.from({ length: 31 }, (_, i) => d.days[i] ?? null)
  const cls = (md: MonthDay | null) => (!md ? 'na' : md.weekend || md.holiday ? 'wk' : '')
  const tot = { tg: 0, dem: 0, bhxh: 0 }
  const body = d.rows.map((r, i) => {
    const q = quyRaCong(r.codes)
    tot.tg += q.tg; tot.dem += q.dem; tot.bhxh += q.bhxh
    return `<tr><td>${i + 1}</td><td class="name">${escapeHtml(r.hoTen)}</td><td>${escapeHtml(r.ngachBac)}</td>${
      dayCells.map((md, k) => `<td class="${cls(md)}">${md ? escapeHtml(r.codes[k] ?? '') : ''}</td>`).join('')
    }<td>${fmtN(q.tg)}</td><td>${fmtN(q.dem)}</td><td>${fmtN(q.bhxh)}</td></tr>`
  }).join('')
  const legend = legendFor(d.monthYear).map(c => `<div>- ${escapeHtml(c.label)}: <b>${escapeHtml(c.code)}</b></div>`).join('')
  const r2 = (n: number) => fmtN(Math.round(n * 100) / 100)

  return `<div class="ts">
  <div class="top">
    <div><div class="up">${escapeHtml(PRINT_HEADER.parentName)}</div><div class="b up">${escapeHtml(ORG.name)}</div></div>
    <div><div class="title">Bảng chấm công</div><div>Tháng ${Number(m)} năm ${y}</div></div>
    <div><div class="b">Mẫu số C01a - HD</div><div>(Ban hành theo QĐ số 19/2006/QĐ-BTC<br>ngày 30/3/2006 của Bộ trưởng Bộ Tài chính)</div></div>
  </div>
  <div class="unit">Đơn vị: <b>${escapeHtml(d.deptName)}</b></div>
  <table class="g">
    <colgroup><col style="width:2.2%"><col style="width:13%"><col style="width:6.5%">${'<col>'.repeat(31)}<col style="width:5.6%"><col style="width:4%"><col style="width:4.6%"></colgroup>
    <thead>
      <tr><th rowspan="2">TT</th><th rowspan="2">Họ và tên</th><th rowspan="2">Ngạch bậc lương hoặc cấp bậc chức vụ</th>
        <th colspan="31">Ngày trong tháng</th><th colspan="3">Quy ra công</th></tr>
      <tr>${dayCells.map((md, k) => `<th class="${cls(md)}">${k + 1}</th>`).join('')}
        <th style="font-weight:normal">Số công hưởng lương thời gian</th><th style="font-weight:normal">Ca đêm</th><th style="font-weight:normal">Số công hưởng BHXH</th></tr>
    </thead>
    <tbody>${body}
      <tr class="sum"><td></td><td class="name" style="text-align:center">CỘNG:</td><td></td>${dayCells.map(md => `<td class="${cls(md)}"></td>`).join('')}
        <td>${r2(tot.tg)}</td><td>${r2(tot.dem)}</td><td>${r2(tot.bhxh)}</td></tr>
    </tbody>
  </table>
  <div class="sign">
    <div></div><div></div><div class="i">Ngày …… tháng …… năm ……</div>
    <div><b>NGƯỜI CHẤM CÔNG</b><div class="i">(Ký, họ tên)</div><div class="space"></div></div>
    <div><b>TRƯỞNG PHÒNG</b><div class="i">(Ký, họ tên)</div><div class="space"></div></div>
    <div><b>GIÁM ĐỐC</b><div class="i">(Ký, họ tên)</div><div class="space"></div><b class="up">${escapeHtml(PRINT_HEADER.directorName)}</b></div>
  </div>
  <div><b>Ký hiệu chấm công:</b></div>
  <div class="legend">${legend}</div>
</div>`
}

export function printTimesheet(d: TimesheetData): void {
  printHtml({ title: `Bảng chấm công ${d.deptName} T${d.monthYear.slice(5)}-${d.monthYear.slice(0, 4)}`, body: buildTimesheetHtml(d), css: CSS, landscape: true, margin: '6mm 6mm 6mm 8mm' })
}

/** Cùng mẫu dưới dạng Excel (A4 ngang, vừa 1 trang ngang) để sửa tay rồi in. */
export async function exportTimesheetExcel(d: TimesheetData): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Bảng chấm công', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.25, right: 0.2, top: 0.25, bottom: 0.25, header: 0, footer: 0 }, horizontalCentered: true },
  })
  const font = (o: Partial<{ bold: boolean; italic: boolean; size: number }> = {}) => ({ name: 'Times New Roman', size: o.size ?? 9, bold: o.bold, italic: o.italic })
  const N = 3 + 31 + 3
  ws.columns = [{ width: 4 }, { width: 22 }, { width: 10 }, ...Array.from({ length: 31 }, () => ({ width: 3.6 })), { width: 9 }, { width: 6 }, { width: 7.5 }]
  const [y, m] = d.monthYear.split('-')
  const put = (r: number, c: number, v: string, f = font(), align: 'center' | 'left' = 'center') => {
    const cell = ws.getCell(r, c); cell.value = v; cell.font = f; cell.alignment = { horizontal: align, vertical: 'middle', wrapText: true }
  }
  ws.mergeCells(1, 1, 1, 10); put(1, 1, PRINT_HEADER.parentName.toUpperCase(), font({ size: 10 }))
  ws.mergeCells(2, 1, 2, 10); put(2, 1, ORG.name.toUpperCase(), font({ bold: true, size: 10 }))
  ws.mergeCells(1, 12, 1, 30); put(1, 12, 'BẢNG CHẤM CÔNG', font({ bold: true, size: 13 }))
  ws.mergeCells(2, 12, 2, 30); put(2, 12, `Tháng ${Number(m)} năm ${y}`, font({ size: 10 }))
  ws.mergeCells(1, 31, 1, N); put(1, 31, 'Mẫu số C01a - HD', font({ bold: true, size: 10 }))
  ws.mergeCells(2, 31, 3, N); put(2, 31, '(Ban hành theo QĐ số 19/2006/QĐ-BTC ngày 30/3/2006 của Bộ trưởng Bộ Tài chính)', font({ size: 8 }))
  ws.mergeCells(4, 1, 4, 20); put(4, 1, `Đơn vị: ${d.deptName}`, font({ size: 11 }), 'left')

  const H1 = 6, H2 = 7
  ws.mergeCells(H1, 1, H2, 1); put(H1, 1, 'TT', font({ bold: true, size: 8 }))
  ws.mergeCells(H1, 2, H2, 2); put(H1, 2, 'Họ và tên', font({ bold: true, size: 8 }))
  ws.mergeCells(H1, 3, H2, 3); put(H1, 3, 'Ngạch bậc lương hoặc cấp bậc chức vụ', font({ bold: true, size: 8 }))
  ws.mergeCells(H1, 4, H1, 34); put(H1, 4, 'Ngày trong tháng', font({ bold: true, size: 8 }))
  ws.mergeCells(H1, 35, H1, 37); put(H1, 35, 'Quy ra công', font({ bold: true, size: 8 }))
  for (let k = 0; k < 31; k++) put(H2, 4 + k, String(k + 1), font({ size: 8 }))
  put(H2, 35, 'Số công hưởng lương thời gian', font({ size: 8 })); put(H2, 36, 'Ca đêm', font({ size: 8 })); put(H2, 37, 'Số công hưởng BHXH', font({ size: 8 }))
  ws.getRow(H2).height = 45

  const shade = (k: number) => {
    const md = d.days[k]
    return !md ? 'FFBDBDBD' : md.weekend || md.holiday ? 'FFE5E5E5' : null
  }
  const tot = { tg: 0, dem: 0, bhxh: 0 }
  d.rows.forEach((r, i) => {
    const row = H2 + 1 + i
    const q = quyRaCong(r.codes)
    tot.tg += q.tg; tot.dem += q.dem; tot.bhxh += q.bhxh
    put(row, 1, String(i + 1), font({ size: 8 })); put(row, 2, r.hoTen, font({ size: 9 }), 'left'); put(row, 3, r.ngachBac, font({ size: 8 }))
    for (let k = 0; k < 31; k++) put(row, 4 + k, d.days[k] ? r.codes[k] ?? '' : '', font({ size: 8 }))
    ws.getCell(row, 35).value = q.tg || null; ws.getCell(row, 36).value = q.dem || null; ws.getCell(row, 37).value = q.bhxh || null
    ws.getRow(row).height = 20
  })
  const sumRow = H2 + 1 + d.rows.length
  put(sumRow, 2, 'Cộng:', font({ bold: true, size: 8 }))
  ws.getCell(sumRow, 35).value = Math.round(tot.tg * 100) / 100
  ws.getCell(sumRow, 36).value = Math.round(tot.dem * 100) / 100
  ws.getCell(sumRow, 37).value = Math.round(tot.bhxh * 100) / 100

  for (let r = H1; r <= sumRow; r++) {
    for (let c = 1; c <= N; c++) {
      const cell = ws.getCell(r, c)
      cell.border = { top: { style: 'thin' }, bottom: { style: r > H2 && r < sumRow ? 'dotted' : 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } }
      if (c >= 35) { cell.font = cell.font ?? font({ size: 8 }); cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true } }
      const s = c >= 4 && c <= 34 ? shade(c - 4) : null
      if (s && r >= H2) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: s } }
    }
  }

  const sg = sumRow + 3
  ws.mergeCells(sg - 1, 31, sg - 1, N); put(sg - 1, 31, 'Ngày …… tháng …… năm ……', font({ italic: true, size: 10 }))
  ;[[2, 10, 'NGƯỜI CHẤM CÔNG'], [16, 24, 'TRƯỞNG PHÒNG'], [31, N, 'GIÁM ĐỐC']].forEach(([a, b, t]) => {
    ws.mergeCells(sg, a as number, sg, b as number); put(sg, a as number, t as string, font({ bold: true, size: 10 }))
    ws.mergeCells(sg + 1, a as number, sg + 1, b as number); put(sg + 1, a as number, '(Ký, họ tên)', font({ italic: true, size: 8 }))
  })
  ws.mergeCells(sg + 5, 31, sg + 5, N); put(sg + 5, 31, PRINT_HEADER.directorName.toUpperCase(), font({ bold: true, size: 10 }))

  const lg = sg + 7
  put(lg, 2, 'Ký hiệu chấm công:', font({ size: 8 }), 'left')
  legendFor(d.monthYear).forEach((c, i) => {
    const col = [2, 12, 22, 31][i % 4]
    const row = lg + 1 + Math.floor(i / 4)
    ws.mergeCells(row, col, row, col + 8)
    put(row, col, `- ${c.label}: ${c.code}`, font({ size: 8 }), 'left')
  })

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `BangChamCong_${d.deptName.replace(/[^\p{L}\p{N}]+/gu, '_')}_${d.monthYear}.xlsx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
