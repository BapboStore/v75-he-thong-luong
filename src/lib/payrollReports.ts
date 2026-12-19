/**
 * Bộ in thanh toán lương tháng — hàm thuần, test bằng vitest.
 *   - Bảng tổng hợp công, bảng lương từng đơn vị
 *   - Bảng chuyển khoản ngân hàng
 *   - Bảng kê thuế TNCN
 *   - Bảng tổng hợp lương các đơn vị
 * Khối viên chức và khối lao động LUÔN tách bảng riêng, không in chung.
 * Số liệu lấy nguyên từ salary_records (đã tính), không tính lại ở đây.
 */
import { fieldsFor } from '@/lib/attendanceRules'
import { ORG, PRINT_HEADER } from '@/lib/org'
import { NGACH_HD235, type Khoi } from '@/lib/payroll'
import { escapeHtml, printHtml } from '@/lib/printDoc'
import type { SalaryRecord } from '@/lib/types'
import { soTienBangChu } from '@/lib/vnWords'

export type KhoiNhanSu = 'vien_chuc' | 'lao_dong'
export const KHOI_NHAN_SU_LABEL: Record<KhoiNhanSu, string> = {
  vien_chuc: 'Khối viên chức',
  lao_dong: 'Khối lao động',
}
export const KHOI_ORDER: KhoiNhanSu[] = ['vien_chuc', 'lao_dong']

/** Ngạch 235 (hợp đồng lao động) → khối lao động; ngạch còn lại → viên chức. */
export const khoiNhanSu = (ngach: string | null | undefined): KhoiNhanSu =>
  (ngach === NGACH_HD235 ? 'lao_dong' : 'vien_chuc')

export type ReportKind = 'cong' | 'luong' | 'ngan_hang' | 'thue' | 'tong_hop'
/** Báo cáo lập theo từng đơn vị (còn lại: toàn Trung tâm). */
export const isUnitReport = (k: ReportKind) => k === 'cong' || k === 'luong'
export const REPORT_TITLE: Record<ReportKind, string> = {
  cong: 'Bảng tổng hợp công',
  luong: 'Bảng thanh toán tiền lương',
  ngan_hang: 'Bảng thanh toán lương qua ngân hàng',
  thue: 'Bảng kê khấu trừ thuế thu nhập cá nhân',
  tong_hop: 'Bảng tổng hợp lương các đơn vị',
}

const num = (v: unknown) => Number(v ?? 0) || 0
const raw = (r: SalaryRecord, k: string) => num((r.raw_data as Record<string, unknown> | null)?.[k])

export interface ReportColumn { label: string; width: number; kind: 'text' | 'money' | 'count' }
export interface ReportTable {
  khoi: KhoiNhanSu
  /** Tên đơn vị với báo cáo lập theo đơn vị. */
  unit?: string
  columns: ReportColumn[]
  rows: (string | number)[][]
  /** Cùng số cột với rows; ô chữ để rỗng. */
  total: (string | number)[]
  /** Tổng thực lĩnh (hoặc tổng thuế với bảng thuế) để đọc bằng chữ. */
  amount: number | null
}

const T = (label: string, width: number): ReportColumn => ({ label, width, kind: 'text' })
const M = (label: string, width = 10): ReportColumn => ({ label, width, kind: 'money' })
const C = (label: string, width = 5): ReportColumn => ({ label, width, kind: 'count' })

const byName = (a: SalaryRecord, b: SalaryRecord) => a.ho_ten.localeCompare(b.ho_ten, 'vi')

function withTotal(khoi: KhoiNhanSu, columns: ReportColumn[], rows: (string | number)[][], amountCol: number | null, unit?: string): ReportTable {
  const total = columns.map((c, i) =>
    (c.kind === 'text' ? (i === 1 ? 'TỔNG CỘNG' : '') : rows.reduce((s, r) => s + num(r[i]), 0)))
  return { khoi, unit, columns, rows, total, amount: amountCol == null ? null : num(total[amountCol]) }
}

// Nhãn chỉ tiêu công theo khối chấm công (khớp fieldsFor)
const CONG_LABEL: Record<string, string> = {
  cong_tg: 'Công thời gian', cong_t7cn: 'Công T7, CN', ngoai_gio: 'Ngoài giờ (giờ)', cong_vd: 'Công VD',
  le_tet_hoc_phep: 'Lễ, học, phép', le_tet_di_lam: 'Lễ, Tết đi làm', cong_ngay: 'Công ngày', cong_dem: 'Công đêm',
  s600: 'S600', xe_4_7: 'Xe 4–7 chỗ', xe_16_29: 'Xe 16–29 chỗ', cong_mia: 'Công MIA', nhan_cong: 'Nhân công',
  cong_cho: 'Công chờ', so_km: 'Số km',
  cong_bv: 'Công bảo vệ', phep: 'Trong đó phép', om: 'Ốm', k47_vuot: 'Công K 4–7 được thưởng', k1629_vuot: 'Công K 16–29 được thưởng',
  ho_tro: 'Hỗ trợ, trực KT',
}

type Att = Record<string, unknown> & { khoi?: Khoi }
const attOf = (r: SalaryRecord): Att => ((r.raw_data as { attendance?: Att } | null)?.attendance ?? {})

/** Công lấy từ bản đã dùng để tính lương ⇒ luôn khớp bảng lương in kèm. */
function congTable(khoi: KhoiNhanSu, unit: string, att: Khoi, recs: SalaryRecord[]): ReportTable {
  const fields = [...fieldsFor(att, recs[0].month_year)]
  if (recs.some(r => num(attOf(r).ho_tro))) fields.push('ho_tro')
  const w = Math.floor(72 / fields.length)
  const rows = recs.map((r, i) => [i + 1, r.ho_ten, ...fields.map(f => num(attOf(r)[f]))])
  return withTotal(khoi, [T('TT', 4), T('Họ và tên', 96 - w * fields.length), ...fields.map(f => C(CONG_LABEL[f] ?? f, w))], rows, null, unit)
}

function luongTable(khoi: KhoiNhanSu, unit: string, recs: SalaryRecord[]): ReportTable {
  const rows = recs.map((r, i) => [
    i + 1, r.ho_ten, num(r.he_so_bac).toLocaleString('vi-VN'), num(r.tien_pccv_pctn), num(r.tien_luong_ct), num(r.thuong),
    num(r.tong_chiu_thue), num(r.tien_luong_kct), num(r.an_trua), num(r.dien_thoai) + num(r.cong_tac_phi) + num(r.xang_xe),
    num(r.trich_nld), num(r.cdp), num(r.thue_tncn), num(r.truy_linh) - num(r.truy_thu), num(r.thuc_linh), ''])
  return withTotal(khoi, [T('TT', 3), T('Họ và tên', 12), T('Hệ số', 4), M('Phụ cấp CV, TN', 7), M('Lương theo công', 8),
    M('Thưởng đã chi', 6), M('Cộng chịu thuế', 8), M('Làm thêm không chịu thuế', 7), M('Ăn trưa', 6), M('ĐT, CTP, xăng xe', 6),
    M('NLĐ nộp BH', 6), M('Đoàn phí', 5), M('Thuế TNCN', 6), M('Truy lĩnh trừ truy thu', 6), M('Thực lĩnh', 7), T('Ký nhận', 3)], rows, 14, unit)
}

/** Dựng các bảng của một báo cáo; khối không có ai thì bỏ, không trộn hai khối. */
export function buildReport(kind: ReportKind, records: SalaryRecord[], deptName: (id: string) => string): ReportTable[] {
  const valid = records.filter(r => r.status !== 'cancelled')
  const out: ReportTable[] = []
  for (const khoi of KHOI_ORDER) {
    const recs = valid.filter(r => khoiNhanSu(r.ngach_code) === khoi)
    if (!recs.length) continue
    if (isUnitReport(kind)) {
      const groups = new Map<string, SalaryRecord[]>()
      for (const r of [...recs].sort(byName)) {
        const k = `${r.department_id}|${kind === 'cong' ? attOf(r).khoi ?? 'office' : ''}`
        groups.set(k, [...(groups.get(k) ?? []), r])
      }
      for (const [k, g] of groups) {
        const [id, att] = k.split('|')
        out.push(kind === 'cong' ? congTable(khoi, deptName(id), att as Khoi, g) : luongTable(khoi, deptName(id), g))
      }
    } else if (kind === 'ngan_hang') {
      const rows = [...recs].sort(byName).map((r, i) => [
        i + 1, r.ho_ten, r.so_tai_khoan ?? '', r.ten_ngan_hang ?? '', num(r.thuc_linh), deptName(r.department_id)])
      out.push(withTotal(khoi, [T('TT', 5), T('Họ và tên', 26), T('Số tài khoản', 18), T('Ngân hàng', 18), M('Số tiền', 14), T('Đơn vị', 19)], rows, 4))
    } else if (kind === 'thue') {
      const rows = [...recs].sort(byName).map((r, i) => [
        i + 1, r.ho_ten, r.cccd, deptName(r.department_id), num(r.tong_chiu_thue), num(r.trich_nld),
        raw(r, 'giam_tru_tong'), raw(r, 'thu_nhap_tinh_thue'), num(r.thue_tncn)])
      out.push(withTotal(khoi, [T('TT', 4), T('Họ và tên', 18), T('Số CCCD', 11), T('Đơn vị', 16), M('Thu nhập chịu thuế', 11),
        M('BHXH, BHYT, BHTN'), M('Giảm trừ gia cảnh'), M('Thu nhập tính thuế'), M('Thuế TNCN')], rows, 8))
    } else {
      const groups = new Map<string, SalaryRecord[]>()
      for (const r of recs) groups.set(r.department_id, [...(groups.get(r.department_id) ?? []), r])
      const sum = (g: SalaryRecord[], f: (r: SalaryRecord) => unknown) => g.reduce((s, r) => s + num(f(r)), 0)
      const rows = [...groups].map(([id, g]) => ({ name: deptName(id), g }))
        .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
        .map(({ name, g }, i) => [
          i + 1, name, g.length, sum(g, r => r.tong_chiu_thue), sum(g, r => r.tong_khong_ct), sum(g, r => r.trich_nld),
          sum(g, r => r.don_vi_dong), sum(g, r => r.cdp), sum(g, r => r.truy_linh), sum(g, r => r.truy_thu),
          sum(g, r => r.thue_tncn), sum(g, r => r.thuc_linh)])
      out.push(withTotal(khoi, [T('TT', 4), T('Đơn vị', 16), C('Số người'), M('Thu nhập chịu thuế'), M('Thu nhập không chịu thuế'),
        M('NLĐ nộp BH', 8), M('Đơn vị nộp BH', 8), M('Đoàn phí CĐ', 7), M('Truy lĩnh', 7), M('Truy thu', 7), M('Thuế TNCN', 7),
        M('Thực lĩnh', 11)], rows, 11))
    }
  }
  return out
}

/** Việc phải xử lý trước khi in chính thức. */
export function reportWarnings(kind: ReportKind, records: SalaryRecord[]): string[] {
  const valid = records.filter(r => r.status !== 'cancelled')
  const w: string[] = []
  const draft = valid.filter(r => r.status !== 'approved').length
  if (draft) w.push(`${draft} bảng lương chưa duyệt — bản in sẽ ghi "BẢN NHÁP".`)
  if (kind === 'ngan_hang') {
    const no = valid.filter(r => num(r.thuc_linh) > 0 && !(r.so_tai_khoan ?? '').trim()).map(r => r.ho_ten)
    if (no.length) w.push(`Chưa có số tài khoản: ${no.join(', ')}.`)
    const neg = valid.filter(r => num(r.thuc_linh) <= 0).map(r => r.ho_ten)
    if (neg.length) w.push(`Thực lĩnh bằng 0 hoặc âm: ${neg.join(', ')}.`)
    const owners = new Map<string, string[]>()
    for (const r of valid) {
      const k = (r.so_tai_khoan ?? '').replace(/\s/g, '')
      if (k) owners.set(k, [...(owners.get(k) ?? []), r.ho_ten])
    }
    for (const names of owners.values()) if (names.length > 1) w.push(`Trùng số tài khoản: ${names.join(', ')}.`)
  }
  return w
}

// ─── Bản in ──────────────────────────────────────────────────────────────────

const CSS = `
  .rp { font-size: 10pt; }
  .rp + .rp { break-before: page; }
  .rp.dense { font-size: 8pt; } .rp.dense table.g th, .rp.dense table.g td { padding: 4px 2px; }
  .head { display: grid; grid-template-columns: 2fr 3fr; text-align: center; }
  .up { text-transform: uppercase; } .b { font-weight: bold; } .i { font-style: italic; }
  h1 { font-size: 14pt; text-align: center; text-transform: uppercase; margin: 14px 0 2px; }
  .sub { text-align: center; margin-bottom: 8px; }
  table.g { width: 100%; table-layout: fixed; }
  table.g th, table.g td { border: 1px solid #000; padding: 3px 4px; vertical-align: middle; overflow-wrap: anywhere; }
  table.g td.n { text-align: right; white-space: nowrap; } table.g td.c { text-align: center; }
  table.g tr.tot td { font-weight: bold; }
  .words { margin-top: 6px; }
  .sign { display: grid; grid-template-columns: 1fr 1fr 1fr; text-align: center; margin-top: 12px; break-inside: avoid; }
  .sign .space { height: 64px; }
  @media print { tr { page-break-inside: avoid; } thead { display: table-header-group; } }
`
const vnd = (n: number) => Math.round(n).toLocaleString('vi-VN')
const cnt = (n: number) => (n ? n.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) : '')

export function buildReportHtml(kind: ReportKind, tables: ReportTable[], monthYear: string, draft: boolean): string {
  const [y, m] = monthYear.split('-')
  return tables.map(t => {
    const cell = (v: string | number, i: number) => {
      const k = t.columns[i].kind
      if (k === 'text') return `<td class="${i === 0 ? 'c' : ''}">${escapeHtml(v)}</td>`
      return `<td class="${k === 'money' ? 'n' : 'c'}">${k === 'money' ? vnd(num(v)) : cnt(num(v))}</td>`
    }
    return `<section class="rp${t.columns.length > 12 ? ' dense' : ''}">
  <div class="head">
    <div><div class="up">${escapeHtml(PRINT_HEADER.parentName)}</div><div class="b up">${escapeHtml(ORG.name)}</div></div>
    <div class="i">${escapeHtml(PRINT_HEADER.place)}, ngày …… tháng …… năm ……</div>
  </div>
  <h1>${escapeHtml(REPORT_TITLE[kind])}</h1>
  <div class="sub"><b class="up">${escapeHtml(KHOI_NHAN_SU_LABEL[t.khoi])}</b> – Tháng ${Number(m)}/${y}${draft ? ' – <b>BẢN NHÁP</b>' : ''}</div>
  ${t.unit ? `<div>Đơn vị: <b>${escapeHtml(t.unit)}</b></div>` : ''}
  <table class="g">
    <colgroup>${t.columns.map(c => `<col style="width:${c.width}%">`).join('')}</colgroup>
    <thead><tr>${t.columns.map(c => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${t.rows.map(r => `<tr>${r.map(cell).join('')}</tr>`).join('')}
      <tr class="tot">${t.total.map(cell).join('')}</tr></tbody>
  </table>
  ${t.amount == null ? '' : `<div class="words">Số tiền bằng chữ: <i>${escapeHtml(soTienBangChu(t.amount))}</i></div>`}
  <div class="sign">
    ${(t.amount == null ? ['NGƯỜI LẬP BIỂU', 'TRƯỞNG ĐƠN VỊ', 'PHÒNG TCHC'] : ['NGƯỜI LẬP BIỂU', 'KẾ TOÁN TRƯỞNG', 'THỦ TRƯỞNG ĐƠN VỊ']).map((s, i) =>
    `<div><b>${s}</b><div class="i">(Ký, họ tên)</div><div class="space"></div>${i === 2 && t.amount != null ? `<b class="up">${escapeHtml(PRINT_HEADER.directorName)}</b>` : ''}</div>`).join('')}
  </div>
</section>`
  }).join('')
}

export function printReport(kind: ReportKind, records: SalaryRecord[], deptName: (id: string) => string, monthYear: string, khoi: KhoiNhanSu): void {
  const tables = buildReport(kind, records, deptName).filter(t => t.khoi === khoi)
  if (!tables.length) throw new Error(`${KHOI_NHAN_SU_LABEL[khoi]} chưa có bảng lương tháng này.`)
  const draft = records.some(r => r.status !== 'cancelled' && r.status !== 'approved' && khoiNhanSu(r.ngach_code) === khoi)
  printHtml({
    title: `${REPORT_TITLE[kind]} - ${KHOI_NHAN_SU_LABEL[khoi]} T${monthYear.slice(5)}-${monthYear.slice(0, 4)}`,
    body: buildReportHtml(kind, tables, monthYear, draft), css: CSS, landscape: kind !== 'ngan_hang', margin: '10mm',
  })
}

/** Excel cùng số liệu bản in — số tài khoản / CCCD giữ dạng chữ để không mất số 0 đầu. */
export async function exportReport(kind: ReportKind, records: SalaryRecord[], deptName: (id: string) => string, monthYear: string, khoi: KhoiNhanSu): Promise<void> {
  const tables = buildReport(kind, records, deptName).filter(t => t.khoi === khoi)
  if (!tables.length) throw new Error(`${KHOI_NHAN_SU_LABEL[khoi]} chưa có bảng lương tháng này.`)
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  tables.forEach((t, i) => {
    const ws = wb.addWorksheet(t.unit ? `${i + 1}. ${t.unit}`.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) : KHOI_NHAN_SU_LABEL[khoi], {
      pageSetup: { paperSize: 9, orientation: kind === 'ngan_hang' ? 'portrait' : 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })
    ws.columns = t.columns.map(c => ({ width: Math.max(6, c.width * 1.3) }))
    ws.addRow([REPORT_TITLE[kind].toUpperCase()]).font = { name: 'Times New Roman', size: 14, bold: true }
    ws.addRow([`${KHOI_NHAN_SU_LABEL[khoi]} – Tháng ${Number(monthYear.slice(5))}/${monthYear.slice(0, 4)}${t.unit ? ` – ${t.unit}` : ''}`])
    ws.addRow([])
    const all = [t.columns.map(c => c.label), ...t.rows, t.total]
    all.forEach((vals, ri) => {
      const row = ws.addRow(vals)
      row.eachCell({ includeEmpty: true }, (cell, ci) => {
        cell.font = { name: 'Times New Roman', size: 11, bold: ri === 0 || ri === all.length - 1 }
        cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } }
        cell.alignment = { vertical: 'middle', wrapText: true, horizontal: ri === 0 ? 'center' : undefined }
        const k = t.columns[ci - 1].kind
        if (ri > 0) cell.numFmt = k === 'money' ? '#,##0' : k === 'text' ? '@' : '#,##0.##'
      })
    })
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = `${{ cong: 'TongHopCong', luong: 'BangLuong', ngan_hang: 'NganHang', thue: 'ThueTNCN', tong_hop: 'TongHopLuong' }[kind]}_${khoi === 'vien_chuc' ? 'VienChuc' : 'LaoDong'}_${monthYear}.xlsx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
