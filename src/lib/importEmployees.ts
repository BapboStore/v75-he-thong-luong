/**
 * V75 — Import nhân viên hàng loạt từ file Excel (v0.16.0).
 *
 * Module này được EmployeesPage tải ĐỘNG (dynamic import) khi người dùng mở
 * dialog import — để thư viện xlsx không nằm trong bundle khởi động.
 *
 * Quy tắc validate (khớp form thêm lẻ + constraint DB):
 * - CCCD là khoá định danh: 9–12 chữ số, không trùng trong file.
 * - Ngạch–bậc phải tồn tại trong salary_grades (RULE-02) — DB còn FK chặn tầng cuối.
 * - Phòng ban nhập bằng MÃ phòng (cột `code` của departments).
 * - Ngày chấp nhận: dd/mm/yyyy, yyyy-mm-dd, hoặc ô kiểu Date của Excel.
 */
import * as XLSX from 'xlsx'
import type { Department, EmployeeFull, EmployeeStatus, SalaryGrade } from '@/lib/types'
import { STATUS_LABEL } from '@/lib/types'

// =============================================================
// Cột file mẫu — thứ tự cố định, header dòng 1
// =============================================================

export const IMPORT_HEADERS = [
  'CCCD (*)',
  'Họ tên (*)',
  'Ngày sinh',
  'Giới tính',
  'Số điện thoại',
  'Email',
  'Địa chỉ',
  'Mã phòng ban',
  'Chức vụ',
  'Ngạch',
  'Bậc',
  'Ngày hưởng bậc',
  'TNVK %',
  'Hệ số PCCV',
  'Hệ số PCTN',
  'Số người phụ thuộc',
  'Khoán điện thoại',
  'Khoán công tác phí',
  'Số tài khoản',
  'Ngân hàng',
  'Ngày vào làm',
  'Trạng thái',
  'Ghi chú',
] as const

export interface ImportRowResult {
  /** Số dòng trong file Excel (dòng 2 = bản ghi đầu tiên). */
  rowNumber: number
  cccd: string
  ho_ten: string
  /** null nếu dòng lỗi. */
  payload: Partial<EmployeeFull> | null
  errors: string[]
  /** CCCD đã tồn tại trong hệ thống (quyết định bỏ qua / cập nhật theo mode). */
  existed: boolean
}

export interface ParseImportFileResult {
  rows: ImportRowResult[]
  validNew: number
  validExisting: number
  invalid: number
}

// =============================================================
// Helpers
// =============================================================

/** Excel serial date (hệ 1900) → 'yyyy-mm-dd'. */
function excelSerialToIso(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000) // 25569 = 1970-01-01
  const d = new Date(ms)
  return d.toISOString().slice(0, 10)
}

/** Chuỗi/ô Excel → 'yyyy-mm-dd' | null (rỗng) | 'invalid'. */
export function parseDateCell(v: unknown): string | null | 'invalid' {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') {
    if (v < 1 || v > 80000) return 'invalid' // ngoài khoảng năm 1900–2119
    return excelSerialToIso(v)
  }
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'invalid' : v.toISOString().slice(0, 10)
  const s = String(v).trim()
  if (!s) return null
  // yyyy-mm-dd
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  if (m) {
    const [, y, mo, d] = m
    return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  // dd/mm/yyyy hoặc dd-mm-yyyy
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s)
  if (m) {
    const [, d, mo, y] = m
    const dd = Number(d), mm = Number(mo)
    if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return 'invalid'
    return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  return 'invalid'
}

function str(v: unknown): string {
  if (v === null || v === undefined) return ''
  return String(v).trim()
}

/** Ô số: '' → null, số hợp lệ → number, còn lại → 'invalid'. */
function parseNumCell(v: unknown): number | null | 'invalid' {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).trim().replace(',', '.'))
  return Number.isFinite(n) ? n : 'invalid'
}

/** Trạng thái: nhận cả mã (dang_lam_viec) lẫn nhãn tiếng Việt; rỗng → đang làm việc. */
function parseStatusCell(v: unknown): EmployeeStatus | 'invalid' {
  const s = str(v)
  if (!s) return 'dang_lam_viec'
  const byCode = (Object.keys(STATUS_LABEL) as EmployeeStatus[]).find(k => k === s)
  if (byCode) return byCode
  const lower = s.toLowerCase()
  const byLabel = (Object.entries(STATUS_LABEL) as [EmployeeStatus, string][])
    .find(([, label]) => label.toLowerCase() === lower)
  return byLabel ? byLabel[0] : 'invalid'
}

// =============================================================
// 1. FILE MẪU
// =============================================================

export function downloadEmployeeImportTemplate(grades: SalaryGrade[], departments: Department[]): void {
  const wb = XLSX.utils.book_new()

  // Sheet 1: NhanVien — header + 1 dòng ví dụ
  const example = [
    '012345678901', 'Nguyễn Văn A', '15/03/1990', 'Nam', '0912345678',
    'vana@example.com', 'Hà Nội', departments[0]?.code ?? 'VP', 'Nhân viên',
    grades[0]?.ngach_code ?? '', grades[0]?.bac ?? 1, '01/01/2024',
    0, 0, 0, 0, 200000, 500000, '0011002233445', 'Vietcombank', '01/06/2020',
    'Đang làm việc', '',
  ]
  const ws = XLSX.utils.aoa_to_sheet([[...IMPORT_HEADERS], example])
  // CCCD + Số TK để định dạng Text tránh Excel cắt số 0 đầu
  for (const addr of ['A2', 'S2']) {
    const cell = ws[addr]
    if (cell) { cell.t = 's'; cell.v = String(cell.v) }
  }
  ws['!cols'] = IMPORT_HEADERS.map(h => ({ wch: Math.max(12, h.length + 2) }))
  XLSX.utils.book_append_sheet(wb, ws, 'NhanVien')

  // Sheet 2: DanhMuc — mã hợp lệ để tra cứu
  const dmAoA: (string | number)[][] = [
    ['MÃ PHÒNG BAN HỢP LỆ'],
    ['Mã', 'Tên phòng ban'],
    ...departments.map(d => [d.code, d.name]),
    [],
    ['NGẠCH – BẬC HỢP LỆ (RULE-02)'],
    ['Ngạch', 'Tên ngạch', 'Bậc', 'Hệ số'],
    ...[...grades]
      .sort((a, b) => a.ngach_code.localeCompare(b.ngach_code) || a.bac - b.bac)
      .map(g => [g.ngach_code, g.ngach_name, g.bac, g.he_so]),
    [],
    ['TRẠNG THÁI HỢP LỆ'],
    ...Object.values(STATUS_LABEL).map(label => [label]),
    [],
    ['LƯU Ý: Cột CCCD nhập dạng Text (thêm dấu \' phía trước nếu bị mất số 0 đầu).'],
    ['Ngày tháng nhập dd/mm/yyyy. Các cột (*) là bắt buộc.'],
  ]
  const ws2 = XLSX.utils.aoa_to_sheet(dmAoA)
  ws2['!cols'] = [{ wch: 14 }, { wch: 32 }, { wch: 8 }, { wch: 8 }]
  XLSX.utils.book_append_sheet(wb, ws2, 'DanhMuc')

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'Mau_Import_NhanVien.xlsx'
  document.body.appendChild(a)
  a.click()
  setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url) }, 1000)
}

// =============================================================
// 2. PARSE + VALIDATE
// =============================================================

export function parseEmployeeImportFile(
  buffer: ArrayBuffer,
  grades: SalaryGrade[],
  departments: Department[],
  /** Map CCCD → employee id của NV đã có trong hệ thống. */
  existingByCccd: Map<string, string>,
): ParseImportFileResult {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false })
  const sheetName = wb.SheetNames.includes('NhanVien') ? 'NhanVien' : wb.SheetNames[0]
  const ws = wb.Sheets[sheetName]
  if (!ws) throw new Error('File không có sheet dữ liệu.')

  // header:1 → mảng theo thứ tự cột, không phụ thuộc header gõ đúng từng ký tự
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: '' })
  if (aoa.length < 2) throw new Error('File không có dòng dữ liệu nào (dưới dòng tiêu đề).')

  const deptByCode = new Map(departments.map(d => [d.code.toUpperCase(), d]))
  const gradeSet = new Set(grades.map(g => `${g.ngach_code}|${g.bac}`))
  const ngachSet = new Set(grades.map(g => g.ngach_code))
  const seenCccd = new Map<string, number>() // cccd → rowNumber đầu tiên

  const rows: ImportRowResult[] = []

  for (let i = 1; i < aoa.length; i++) {
    const raw = aoa[i]
    const rowNumber = i + 1
    // Bỏ qua dòng trống hoàn toàn
    if (!raw || raw.every(c => str(c) === '')) continue

    const errors: string[] = []
    const [
      cCccd, cHoTen, cNgaySinh, cGioiTinh, cSdt, cEmail, cDiaChi, cDeptCode,
      cChucVu, cNgach, cBac, cNgayHuongBac, cTnvk, cPccv, cPctn, cPhuThuoc,
      cKhoanDt, cKhoanCtp,
      cSoTk, cNganHang, cNgayVaoLam, cStatus, cGhiChu,
    ] = [...raw, ...Array(IMPORT_HEADERS.length).fill('')].slice(0, IMPORT_HEADERS.length)

    // --- CCCD (khoá định danh) ---
    const cccd = str(cCccd)
    if (!/^[0-9]{9,12}$/.test(cccd)) {
      errors.push('CCCD phải là 9–12 chữ số (kiểm tra ô có bị Excel đổi định dạng số không).')
    } else if (seenCccd.has(cccd)) {
      errors.push(`CCCD trùng với dòng ${seenCccd.get(cccd)} trong file.`)
    } else {
      seenCccd.set(cccd, rowNumber)
    }

    // --- Họ tên ---
    const ho_ten = str(cHoTen)
    if (!ho_ten) errors.push('Họ tên là bắt buộc.')

    // --- Phòng ban theo mã ---
    const deptCode = str(cDeptCode).toUpperCase()
    let department_id: string | null = null
    if (deptCode) {
      const dept = deptByCode.get(deptCode)
      if (!dept) errors.push(`Mã phòng ban "${deptCode}" không tồn tại (xem sheet DanhMuc).`)
      else department_id = dept.id
    }

    // --- Ngạch – bậc (RULE-02) ---
    const ngach_code = str(cNgach)
    const bacParsed = parseNumCell(cBac)
    let bac: number | null = null
    if (ngach_code && !ngachSet.has(ngach_code)) {
      errors.push(`Ngạch "${ngach_code}" không tồn tại trong danh mục salary_grades.`)
    }
    if (bacParsed === 'invalid') {
      errors.push('Bậc phải là số.')
    } else if (ngach_code) {
      if (bacParsed === null) {
        errors.push('Đã nhập ngạch thì phải nhập bậc.')
      } else if (ngachSet.has(ngach_code) && !gradeSet.has(`${ngach_code}|${bacParsed}`)) {
        errors.push(`Ngạch "${ngach_code}" không có bậc ${bacParsed} (RULE-02, xem sheet DanhMuc).`)
      } else {
        bac = bacParsed
      }
    } else if (bacParsed !== null) {
      errors.push('Đã nhập bậc thì phải nhập ngạch.')
    }

    // --- Ngày tháng ---
    const dates: Record<string, string | null> = {}
    for (const [label, cell, key] of [
      ['Ngày sinh', cNgaySinh, 'ngay_sinh'],
      ['Ngày hưởng bậc', cNgayHuongBac, 'ngay_huong_bac'],
      ['Ngày vào làm', cNgayVaoLam, 'ngay_vao_lam'],
    ] as const) {
      const parsed = parseDateCell(cell)
      if (parsed === 'invalid') errors.push(`${label} không đúng định dạng (dd/mm/yyyy).`)
      else dates[key] = parsed
    }

    // --- Số ---
    const nums: Record<string, number> = {}
    for (const [label, cell, key] of [
      ['TNVK %', cTnvk, 'tnvk_percent'],
      ['Hệ số PCCV', cPccv, 'he_so_pccv'],
      ['Hệ số PCTN', cPctn, 'he_so_pctn'],
      ['Số người phụ thuộc', cPhuThuoc, 'so_nguoi_phu_thuoc'],
      ['Khoán điện thoại', cKhoanDt, 'khoan_dien_thoai'],
      ['Khoán công tác phí', cKhoanCtp, 'khoan_cong_tac_phi'],
    ] as const) {
      const parsed = parseNumCell(cell)
      if (parsed === 'invalid') errors.push(`${label} phải là số.`)
      else nums[key] = parsed ?? 0
    }

    // --- Trạng thái ---
    const status = parseStatusCell(cStatus)
    if (status === 'invalid') {
      errors.push(`Trạng thái "${str(cStatus)}" không hợp lệ (xem sheet DanhMuc).`)
    }

    const existed = existingByCccd.has(cccd)

    const payload: Partial<EmployeeFull> | null = errors.length > 0 ? null : {
      cccd,
      ho_ten,
      ngay_sinh: dates.ngay_sinh ?? null,
      gioi_tinh: str(cGioiTinh) || null,
      so_dien_thoai: str(cSdt) || null,
      email: str(cEmail) || null,
      dia_chi: str(cDiaChi) || null,
      department_id,
      chuc_vu: str(cChucVu) || null,
      ngach_code: ngach_code || null,
      bac,
      ngay_huong_bac: dates.ngay_huong_bac ?? null,
      tnvk_percent: nums.tnvk_percent ?? 0,
      he_so_pccv: nums.he_so_pccv ?? 0,
      he_so_pctn: nums.he_so_pctn ?? 0,
      so_nguoi_phu_thuoc: nums.so_nguoi_phu_thuoc ?? 0,
      khoan_dien_thoai: nums.khoan_dien_thoai ?? 0,
      khoan_cong_tac_phi: nums.khoan_cong_tac_phi ?? 0,
      so_tai_khoan: str(cSoTk) || null,
      ten_ngan_hang: str(cNganHang) || null,
      ngay_vao_lam: dates.ngay_vao_lam ?? null,
      status: status === 'invalid' ? 'dang_lam_viec' : status,
      ghi_chu: str(cGhiChu) || null,
    }

    rows.push({ rowNumber, cccd, ho_ten, payload, errors, existed })
  }

  if (rows.length === 0) throw new Error('File không có dòng dữ liệu nào.')

  return {
    rows,
    validNew: rows.filter(r => r.payload && !r.existed).length,
    validExisting: rows.filter(r => r.payload && r.existed).length,
    invalid: rows.filter(r => !r.payload).length,
  }
}
