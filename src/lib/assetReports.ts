/**
 * Module 10 — biểu mẫu in (HTML → in/lưu PDF) và Excel, dùng chung 1 mô tả ReportDoc.
 * Mẫu hành chính nội bộ: số hiệu mẫu theo chế độ kế toán do kế toán xác nhận, KHÔNG tự ghi lên biểu.
 */
import { ORG, PRINT_HEADER } from '@/lib/org'
import { escapeHtml, printHtml } from '@/lib/printDoc'
import {
  DEP_LABEL, DUTY_LABEL, FUNDING_LABEL, KIND_LABEL, RESULT_LABEL, SETTLE_LABEL, STATUS_LABEL, UNIT_FULL, UNITS, dmy, dt, variances, vnd,
  type Asset, type DepEntry, type InvMember, type InvOverview, type InvRow, type InvSession, type UnitCode,
} from '@/lib/assets'

type Cell = string | number | null
export interface ReportCol { label: string; width: number; num?: boolean; center?: boolean }
export interface ReportGroup { title?: string; rows: Cell[][]; total?: Cell[] }
export interface ReportDoc {
  title: string; subtitle?: string; intro?: string[]; cols: ReportCol[]; groups: ReportGroup[]; total?: Cell[]
  outro?: string[]; signers: string[]; fileName: string; date?: string
}

const CSS = `
  body { font-size: 11pt; } .head { display: grid; grid-template-columns: 1fr 1.3fr; text-align: center; }
  .b { font-weight: bold; } .i { font-style: italic; } .up { text-transform: uppercase; }
  h1 { text-align: center; font-size: 14pt; margin: 14px 0 2px; } .sub { text-align: center; margin-bottom: 8px; }
  p { margin: 3px 0; } table.g { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9pt; table-layout: fixed; }
  table.g th, table.g td { border: 1px solid #000; padding: 2px 4px; vertical-align: top; overflow-wrap: anywhere; }
  table.g th { text-align: center; } .n { text-align: right; font-variant-numeric: tabular-nums; } .c { text-align: center; }
  tr.gr td, tr.tot td { font-weight: bold; background: #f2f2f2; } tr { page-break-inside: avoid; } thead { display: table-header-group; }
  .sign { display: grid; text-align: center; margin-top: 16px; page-break-inside: avoid; } .sign .space { height: 72px; }
`
const fmt = (v: Cell, c: ReportCol) => (v === null ? '' : c.num && typeof v === 'number' ? vnd(v) : escapeHtml(v))

export function buildReportHtml(d: ReportDoc): string {
  const tr = (r: Cell[], cls = '') => `<tr class="${cls}">${d.cols.map((c, i) => `<td class="${c.num ? 'n' : c.center ? 'c' : ''}">${fmt(r[i] ?? null, c)}</td>`).join('')}</tr>`
  const w = d.cols.reduce((s, c) => s + c.width, 0)
  const [y, m, day] = (d.date ?? '').split('-')
  return `<div class="head"><div><div class="up">${escapeHtml(PRINT_HEADER.parentName)}</div><div class="b up">${escapeHtml(ORG.name)}</div></div>
    <div><div class="b">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div><div class="b">Độc lập - Tự do - Hạnh phúc</div>
    <div class="i">${escapeHtml(PRINT_HEADER.place)}, ${d.date ? `ngày ${day} tháng ${m} năm ${y}` : 'ngày …… tháng …… năm ……'}</div></div></div>
  <h1>${escapeHtml(d.title)}</h1>${d.subtitle ? `<div class="sub b">${escapeHtml(d.subtitle)}</div>` : ''}
  ${(d.intro ?? []).map(p => `<p>${escapeHtml(p)}</p>`).join('')}
  <table class="g"><colgroup>${d.cols.map(c => `<col style="width:${(c.width / w * 100).toFixed(2)}%">`).join('')}</colgroup>
  <thead><tr>${d.cols.map(c => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr></thead><tbody>
  ${d.groups.map(g => (g.title ? `<tr class="gr"><td colspan="${d.cols.length}">${escapeHtml(g.title)}</td></tr>` : '') + g.rows.map(r => tr(r)).join('') + (g.total ? tr(g.total, 'tot') : '')).join('')}
  ${d.groups.every(g => !g.rows.length) ? `<tr><td class="c i" colspan="${d.cols.length}">Không có tài sản nào</td></tr>` : ''}
  ${d.total ? tr(d.total, 'tot') : ''}</tbody></table>
  ${(d.outro ?? []).map(p => `<p>${escapeHtml(p)}</p>`).join('')}
  <div class="sign" style="grid-template-columns: repeat(${d.signers.length}, 1fr)">${d.signers.map(s => `<div><b class="up">${escapeHtml(s)}</b><div class="i">(Ký, ghi rõ họ tên)</div><div class="space"></div></div>`).join('')}</div>`
}
export const printReport = (d: ReportDoc) => printHtml({ title: d.fileName, body: buildReportHtml(d), css: CSS, landscape: true, margin: '10mm 8mm 10mm 12mm' })

export async function excelReport(d: ReportDoc): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Bao cao', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  const n = d.cols.length
  const font = (bold = false, size = 11) => ({ name: 'Times New Roman', size, bold })
  ws.columns = d.cols.map(c => ({ width: Math.max(6, c.width) }))
  const line = (text: string, bold = false, center = false, size = 11) => {
    const r = ws.addRow([text]); ws.mergeCells(r.number, 1, r.number, n)
    r.getCell(1).font = font(bold, size); r.getCell(1).alignment = { horizontal: center ? 'center' : 'left', wrapText: true }
  }
  line(PRINT_HEADER.parentName.toUpperCase()); line(ORG.name.toUpperCase(), true); ws.addRow([])
  line(d.title, true, true, 14); if (d.subtitle) line(d.subtitle, true, true)
  ;(d.intro ?? []).forEach(t => line(t))
  ws.addRow([])
  const border = { top: { style: 'thin' as const }, bottom: { style: 'thin' as const }, left: { style: 'thin' as const }, right: { style: 'thin' as const } }
  const row = (vals: Cell[], bold = false, head = false) => {
    const r = ws.addRow(d.cols.map((_, i) => vals[i] ?? null))
    for (let i = 1; i <= n; i++) {
      const c = r.getCell(i), col = d.cols[i - 1]
      c.border = border; c.font = font(bold)
      c.alignment = { vertical: 'top', wrapText: true, horizontal: head || col.center ? 'center' : col.num ? 'right' : 'left' }
      if (col.num && !head) c.numFmt = '#,##0'
    }
    return r
  }
  const h = row(d.cols.map(c => c.label), true, true)
  ws.pageSetup.printTitlesRow = `${h.number}:${h.number}`
  for (const g of d.groups) {
    if (g.title) row([g.title], true)
    g.rows.forEach(r => row(r)); if (g.total) row(g.total, true)
  }
  if (d.total) row(d.total, true)
  ;(d.outro ?? []).forEach(t => line(t))
  ws.addRow([])
  const sr = ws.addRow([])
  d.signers.forEach((s, i) => { const c = sr.getCell(Math.floor(i * n / d.signers.length) + 1); c.value = s.toUpperCase(); c.font = font(true) })
  const buf = await wb.xlsx.writeBuffer()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = `${d.fileName}.xlsx`; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

// =============================================================
// Biểu kiểm kê
// =============================================================
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + Number(f(r) || 0), 0)
const placeName = (r: InvRow) => (r.plate_number ? `${r.name} (${r.plate_number})` : r.name)
const unitOf = (u: UnitCode | null) => (u ? UNIT_FULL[u] : 'Toàn Trung tâm')
const scope = (rows: InvRow[], u: UnitCode | null) => rows.filter(r => !u || r.unit_code === u)
const invFile = (name: string, s: InvSession, u: UnitCode | null) => `${name}_${s.code}_${u ?? 'TOAN_TT'}`
const statusLine = (s: InvSession) => (s.status === 'da_khoa' ? `Kỳ kiểm kê đã khoá lúc ${dt(s.locked_at)}.` : 'BẢN NHÁP: kỳ kiểm kê chưa khoá.')

export function inventoryMinutes(s: InvSession, all: InvRow[], members: InvMember[], ov: InvOverview | null, u: UnitCode | null): ReportDoc {
  const rows = scope(all, u)
  const cols: ReportCol[] = [
    { label: 'TT', width: 5, center: true }, { label: 'Mã tài sản', width: 13 }, { label: 'Tên tài sản', width: 30 }, { label: 'ĐVT', width: 7, center: true },
    { label: 'SL sổ sách', width: 8, num: true }, { label: 'Nguyên giá (đồng)', width: 16, num: true }, { label: 'Giá trị còn lại (đồng)', width: 16, num: true },
    { label: 'SL kiểm kê', width: 8, num: true }, { label: 'Chênh lệch SL', width: 9, num: true }, { label: 'Tình trạng thực tế', width: 18 }, { label: 'Xử lý / Ghi chú', width: 24 },
  ]
  let tt = 0
  const line = (r: InvRow): Cell[] => {
    const so = r.is_added ? 0 : Number(r.quantity)
    const thuc = r.is_added ? Number(r.quantity) : r.counted_qty === null ? null : Number(r.counted_qty)
    return [++tt, r.code, placeName(r), r.uom, so, Number(r.original_cost), Number(r.original_cost) - Number(r.accum), thuc, thuc === null ? null : thuc - so,
      r.is_added ? (r.origin === 'thua_kiem_ke' ? 'Phát hiện thừa' : 'Ghi tăng trong kỳ') : r.result ? RESULT_LABEL[r.result] : 'Chưa kiểm kê',
      [r.is_removed ? 'Đã ghi giảm' : r.settle ? SETTLE_LABEL[r.settle] : '', r.found_location ? `Vị trí: ${r.found_location}` : '', r.odometer_km ? `${vnd(r.odometer_km)} km` : '', r.note ?? ''].filter(Boolean).join('; ')]
  }
  const groups: ReportGroup[] = []
  for (const unit of u ? [u] : UNITS) for (const ccdc of [false, true]) {
    const g = rows.filter(r => r.unit_code === unit && (r.kind === 'ccdc') === ccdc)
    if (g.length) groups.push({
      title: `${UNIT_FULL[unit]}: ${ccdc ? 'Công cụ dụng cụ' : 'Tài sản cố định'}`, rows: g.map(line),
      total: [null, null, `Cộng (${g.length} tài sản)`, null, null, sum(g, r => r.original_cost), sum(g, r => r.original_cost - r.accum)],
    })
  }
  const t = u ? ov?.units.find(x => x.unit_code === u)?.totals : ov?.total
  const signs = (ov?.units ?? []).filter(x => !u || x.unit_code === u)
  return {
    title: 'BIÊN BẢN KIỂM KÊ TÀI SẢN CỐ ĐỊNH VÀ CÔNG CỤ DỤNG CỤ', subtitle: `${unitOf(u)}. Thời điểm kiểm kê: ${dmy(s.count_date)}`,
    intro: [`Căn cứ Quyết định số ${s.decision_no ?? '………'}${s.decision_date ? ` ngày ${dmy(s.decision_date)}` : ' ngày ………'} về việc kiểm kê tài sản (${s.name}).`, 'Hội đồng, Tổ kiểm kê gồm:',
      ...members.filter(m => !u || !m.unit_code || m.unit_code === u).map((m, i) => `${i + 1}. ${m.full_name}${m.position ? `, ${m.position}` : ''}: ${DUTY_LABEL[m.duty]}`)],
    cols, groups, total: [null, null, `TỔNG CỘNG (${rows.length} tài sản)`, null, null, sum(rows, r => r.original_cost), sum(rows, r => r.original_cost - r.accum)],
    outro: [
      ...(t ? [`Tổng hợp: đầu kỳ ${t.dau_ky_n} tài sản (${vnd(t.dau_ky_ng)} đồng) + ghi tăng ${t.tang_n} (${vnd(t.tang_ng)} đồng) − ghi giảm ${t.giam_n} (${vnd(t.giam_ng)} đồng) = cuối kỳ ${t.cuoi_ky_n} tài sản (${vnd(t.cuoi_ky_ng)} đồng).`] : []),
      ...signs.filter(x => x.signature).map(x => `${UNIT_FULL[x.unit_code]}: ${x.signature!.signer_name} xác nhận trên hệ thống lúc ${dt(x.signature!.signed_at)}.`),
      ...(ov?.bgd ? [`Ban Giám đốc: ${ov.bgd.signer_name} phê duyệt, khoá kỳ lúc ${dt(ov.bgd.signed_at)}.`] : []), statusLine(s)],
    signers: u ? ['Tổ kiểm kê', 'Trưởng phòng', 'Kế toán trưởng', 'Giám đốc'] : ['Thư ký', 'Kế toán trưởng', 'Chủ tịch Hội đồng', 'Giám đốc'],
    fileName: invFile('BienBanKiemKe', s, u),
  }
}

export function brokenReport(s: InvSession, all: InvRow[], u: UnitCode | null): ReportDoc {
  const rows = scope(all, u).filter(r => r.result === 'hong' || r.result === 'khong_thay' || r.is_removed)
  let tt = 0
  return {
    title: 'BẢNG TỔNG HỢP TÀI SẢN HƯ HỎNG, ĐỀ NGHỊ GHI GIẢM', subtitle: `${unitOf(u)}. ${s.name}`,
    cols: [{ label: 'TT', width: 5, center: true }, { label: 'Mã tài sản', width: 13 }, { label: 'Tên tài sản', width: 28 }, { label: 'SL', width: 6, num: true }, { label: 'Nguyên giá (đồng)', width: 16, num: true },
      { label: 'Hao mòn luỹ kế (đồng)', width: 16, num: true }, { label: 'Giá trị còn lại (đồng)', width: 16, num: true }, { label: 'Hiện trạng', width: 24 }, { label: 'Kết luận kỹ thuật (KT-DV)', width: 24 }, { label: 'Đề nghị xử lý', width: 18 }],
    groups: (u ? [u] : UNITS).map(unit => ({ unit, g: rows.filter(r => r.unit_code === unit) })).filter(x => x.g.length).map(({ unit, g }) => ({
      title: UNIT_FULL[unit], rows: g.map(r => [++tt, r.code, placeName(r), Number(r.quantity), Number(r.original_cost), Number(r.accum), r.original_cost - r.accum, [r.result ? RESULT_LABEL[r.result] : '', r.note ?? ''].filter(Boolean).join(': '),
        r.tech_note ? `${r.tech_ok ? 'Xác nhận hỏng' : 'Còn sử dụng được'}: ${r.tech_note}` : '', r.is_removed ? 'Đã duyệt ghi giảm' : r.settle ? SETTLE_LABEL[r.settle] : 'Chưa xử lý']),
      total: [null, null, `Cộng (${g.length})`, null, sum(g, r => r.original_cost), sum(g, r => r.accum), sum(g, r => r.original_cost - r.accum)],
    })),
    total: [null, null, `TỔNG CỘNG (${rows.length})`, null, sum(rows, r => r.original_cost), sum(rows, r => r.accum), sum(rows, r => r.original_cost - r.accum)],
    outro: [statusLine(s)], signers: ['Người lập', 'Phòng Kỹ thuật Dịch vụ', 'Trưởng phòng quản lý', 'Giám đốc'], fileName: invFile('TaiSanHuHong', s, u),
  }
}

export function varianceReport(s: InvSession, all: InvRow[], u: UnitCode | null): ReportDoc {
  const rows = scope(all, u).filter(r => variances(r).length)
  return {
    title: 'BÁO CÁO CHÊNH LỆCH KIỂM KÊ', subtitle: `${unitOf(u)}. ${s.name}`,
    cols: [{ label: 'TT', width: 5, center: true }, { label: 'Phòng', width: 12 }, { label: 'Mã tài sản', width: 13 }, { label: 'Tên tài sản', width: 28 }, { label: 'Nguyên giá (đồng)', width: 16, num: true }, { label: 'Chênh lệch', width: 16 },
      { label: 'Vị trí theo sổ', width: 18 }, { label: 'Vị trí thực tế', width: 18 }, { label: 'Giải trình', width: 30 }, { label: 'Xử lý', width: 18 }],
    groups: [{ rows: rows.map((r, i) => [i + 1, r.unit_code, r.code, placeName(r), Number(r.original_cost), variances(r).join(', '), r.location, r.found_location,
      [r.note, r.odometer_warn].filter(Boolean).join('; '), r.is_removed ? 'Đã ghi giảm' : r.settle ? `${SETTLE_LABEL[r.settle]}${r.settle_note ? `: ${r.settle_note}` : ''}` : '']) }],
    outro: [statusLine(s)], signers: ['Tổ kiểm kê', 'Kế toán trưởng', 'Giám đốc'], fileName: invFile('ChenhLechKiemKe', s, u),
  }
}

// =============================================================
// Sổ tài sản, hao mòn, xe
// =============================================================
export function registerReport(assets: Asset[], label: string): ReportDoc {
  let tt = 0
  return {
    title: 'SỔ TÀI SẢN CỐ ĐỊNH VÀ CÔNG CỤ DỤNG CỤ', subtitle: label,
    cols: [{ label: 'TT', width: 5, center: true }, { label: 'Mã', width: 12 }, { label: 'Tên tài sản', width: 28 }, { label: 'Loại', width: 12 }, { label: 'Nước SX', width: 9 }, { label: 'Ngày sử dụng', width: 11, center: true }, { label: 'ĐVT', width: 7, center: true }, { label: 'SL', width: 6, num: true },
      { label: 'Nguồn hình thành', width: 16 }, { label: 'Nguyên giá (đồng)', width: 16, num: true }, { label: 'Tỷ lệ %', width: 7, center: true }, { label: 'Hao mòn, khấu hao luỹ kế', width: 16, num: true }, { label: 'Giá trị còn lại', width: 16, num: true }, { label: 'Người giữ / Vị trí', width: 18 }, { label: 'Tình trạng', width: 12 }],
    groups: UNITS.map(u => ({ u, g: assets.filter(a => a.unit_code === u) })).filter(x => x.g.length).map(({ u, g }) => ({
      title: UNIT_FULL[u], rows: g.map(a => [++tt, a.code, a.plate_number ? `${a.name} (${a.plate_number})` : a.name, KIND_LABEL[a.kind], a.country, dmy(a.in_use_date), a.uom, Number(a.quantity), FUNDING_LABEL[a.funding], Number(a.original_cost),
        a.dep_mode === 'khau_hao' ? (a.life_years ? (100 / a.life_years).toFixed(2) : '') : a.dep_mode === 'khong_tinh' ? '' : String(a.rate_percent ?? ''), Number(a.accum), Number(a.residual), [a.holder_name, a.location].filter(Boolean).join('; '), STATUS_LABEL[a.status]]),
      total: [null, null, `Cộng (${g.length})`, null, null, null, null, null, null, sum(g, a => a.original_cost), null, sum(g, a => a.accum), sum(g, a => a.residual)],
    })),
    total: [null, null, `TỔNG CỘNG (${assets.length})`, null, null, null, null, null, null, sum(assets, a => a.original_cost), null, sum(assets, a => a.accum), sum(assets, a => a.residual)],
    signers: ['Người lập', 'Kế toán trưởng', 'Giám đốc'], fileName: 'SoTaiSan',
  }
}

export function depReport(year: number, closed: boolean, rows: DepEntry[]): ReportDoc {
  let tt = 0
  return {
    title: 'BẢNG TÍNH HAO MÒN, KHẤU HAO TÀI SẢN CỐ ĐỊNH', subtitle: `Năm ${year}${closed ? '' : ' (bản nháp, chưa chốt)'}`,
    cols: [{ label: 'TT', width: 5, center: true }, { label: 'Mã', width: 12 }, { label: 'Tên tài sản', width: 28 }, { label: 'Chế độ', width: 12 }, { label: 'Nguyên giá (đồng)', width: 16, num: true }, { label: 'Số năm', width: 7, center: true }, { label: 'Tỷ lệ %', width: 7, center: true },
      { label: 'Luỹ kế đầu năm', width: 16, num: true }, { label: 'Hao mòn trong năm', width: 16, num: true }, { label: 'Khấu hao trong năm', width: 16, num: true }, { label: 'Luỹ kế cuối năm', width: 16, num: true }, { label: 'Giá trị còn lại 31/12', width: 16, num: true }, { label: 'Ghi chú', width: 20 }],
    groups: UNITS.map(u => ({ u, g: rows.filter(r => r.unit_code === u) })).filter(x => x.g.length).map(({ u, g }) => ({
      title: UNIT_FULL[u], rows: g.map(r => [++tt, r.code, r.name, DEP_LABEL[r.dep_mode], Number(r.cost), r.life_years === null ? '' : String(r.life_years), r.dep_mode === 'khau_hao' ? (r.life_years ? (100 / r.life_years).toFixed(2) : '') : String(r.rate_percent ?? ''),
        Number(r.accum_begin), Number(r.hao_mon), Number(r.khau_hao), Number(r.accum_end), Number(r.residual), r.issue ?? r.note]),
      total: [null, null, `Cộng (${g.length})`, null, sum(g, r => r.cost), null, null, sum(g, r => r.accum_begin), sum(g, r => r.hao_mon), sum(g, r => r.khau_hao), sum(g, r => r.accum_end), sum(g, r => r.residual)],
    })),
    total: [null, null, `TỔNG CỘNG (${rows.length})`, null, sum(rows, r => r.cost), null, null, sum(rows, r => r.accum_begin), sum(rows, r => r.hao_mon), sum(rows, r => r.khau_hao), sum(rows, r => r.accum_end), sum(rows, r => r.residual)],
    outro: ['Căn cứ tính: Thông tư 141/2025/TT-BTC ngày 31/12/2025 của Bộ Tài chính.'], signers: ['Người lập', 'Kế toán trưởng', 'Giám đốc'], fileName: `HaoMonKhauHao_${year}`,
  }
}

export function carReport(assets: Asset[]): ReportDoc {
  const cars = assets.filter(a => a.is_vehicle)
  return {
    title: 'DANH SÁCH XE Ô TÔ', subtitle: 'Số liệu phục vụ kê khai tài sản công là xe ô tô',
    cols: [{ label: 'TT', width: 5, center: true }, { label: 'Mã', width: 11 }, { label: 'Mục đích sử dụng', width: 20 }, { label: 'Biển số', width: 12 }, { label: 'Nhãn hiệu', width: 14 }, { label: 'Số chỗ', width: 6, center: true }, { label: 'Năm SX', width: 7, center: true }, { label: 'Nước SX', width: 9 }, { label: 'Số khung', width: 16 }, { label: 'Số máy', width: 14 },
      { label: 'Ngày sử dụng', width: 11, center: true }, { label: 'Nguồn', width: 14 }, { label: 'Nguyên giá (đồng)', width: 16, num: true }, { label: 'Giá trị còn lại (đồng)', width: 16, num: true }, { label: 'Km', width: 10, num: true }, { label: 'Hạn đăng kiểm', width: 11, center: true }, { label: 'Tình trạng', width: 12 }],
    groups: [{ rows: cars.map((a, i) => [i + 1, a.code, a.category_name, a.plate_number, [a.brand, a.model].filter(Boolean).join(' '), a.seat_count === null ? '' : String(a.seat_count), a.made_year === null ? '' : String(a.made_year), a.country, a.vin, a.engine_no, dmy(a.in_use_date), FUNDING_LABEL[a.funding],
      Number(a.original_cost), Number(a.residual), a.odometer_km === null ? null : Number(a.odometer_km), dmy(a.dk_expiry), STATUS_LABEL[a.status]]) }],
    total: [null, null, `Cộng (${cars.length} xe)`, null, null, null, null, null, null, null, null, null, sum(cars, a => a.original_cost), sum(cars, a => a.residual)],
    signers: ['Người lập', 'Kế toán trưởng', 'Giám đốc'], fileName: 'DanhSachXeOto',
  }
}

// =============================================================
// Tem QR
// =============================================================
export async function printQrLabels(assets: Pick<Asset, 'code' | 'name' | 'qr_token' | 'unit_code' | 'plate_number'>[], size: 'nho' | 'lon'): Promise<void> {
  const { QR_BASE } = await import('@/lib/assets')
  const QR = (await import('qrcode')).default
  const body = await Promise.all(assets.map(async a => {
    // Mức H: tem mất mảng nhỏ vẫn đọc được; mất ô định vị thì gõ mã in cạnh QR
    const svg = await QR.toString(QR_BASE + a.qr_token, { type: 'svg', errorCorrectionLevel: 'H', margin: 2 })
    return `<div class="t"><div class="q">${svg}</div><div class="x"><div class="o">${escapeHtml(ORG.shortName)}. TÀI SẢN</div><div class="m">${escapeHtml(a.code)}</div>
      <div class="p">${escapeHtml(a.plate_number ?? '')}</div><div class="d">${escapeHtml(a.name)}</div></div></div>`
  }))
  const [w, h] = size === 'lon' ? [90, 50] : [60, 32]
  printHtml({
    title: 'Tem QR tài sản', body: `<div class="w">${body.join('')}</div>`, margin: '8mm',
    css: `.w { display: flex; flex-wrap: wrap; gap: 2mm; } .t { width: ${w}mm; height: ${h}mm; border: 1px dashed #999; display: flex; align-items: center; padding: 1mm; page-break-inside: avoid; overflow: hidden; font-family: Arial, sans-serif; }
      .q svg { width: ${h - 4}mm; height: ${h - 4}mm; display: block; } .x { flex: 1; min-width: 0; padding-left: 1mm; } .o { font-size: ${size === 'lon' ? 8 : 6}pt; } .m { font-weight: bold; font-size: ${size === 'lon' ? 14 : 9}pt; } .p { font-weight: bold; font-size: ${size === 'lon' ? 11 : 8}pt; }
      .d { font-size: ${size === 'lon' ? 9 : 6.5}pt; max-height: ${size === 'lon' ? 14 : 9}mm; overflow: hidden; }`,
  })
}
