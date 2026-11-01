/**
 * Diễn biến lương (v0.47, migration 049) — hàm thuần, test bằng vitest.
 *
 * Mỗi mốc = trạng thái lương từ ngày hưởng. Lương hiện tại = mốc mới nhất có
 * ngày hưởng ≤ hôm nay (DB tự áp vào employees). Hạn nâng bậc kế tiếp = ngày
 * bắt đầu hưởng bậc hiện tại + chu kỳ nâng bậc của ngạch (bậc cuối ⇒ TNVK).
 */
import type { EmployeeSalaryHistory, SalaryGrade, SalaryHistoryLoai } from '@/lib/types'

export const LOAI_LABEL: Record<SalaryHistoryLoai, string> = {
  khoi_tao: 'Khởi tạo',
  nang_bac: 'Nâng bậc thường xuyên',
  nang_truoc_han: 'Nâng bậc trước hạn',
  chuyen_ngach: 'Chuyển ngạch',
  tnvk: 'Phụ cấp TNVK',
  dieu_chinh: 'Điều chỉnh',
  cap_nhat: 'Cập nhật trên hồ sơ',
}

/** Các loại có quyết định nâng lương để in. */
export const PRINTABLE_LOAI: SalaryHistoryLoai[] = ['nang_bac', 'nang_truoc_han', 'chuyen_ngach', 'tnvk']

const MIN = '1900-01-01'
const key = (r: EmployeeSalaryHistory) => r.ngay_huong ?? MIN

/** Sắp xếp theo ngày hưởng (chưa rõ ngày lên đầu), cùng ngày theo giờ tạo. */
export function sortHistory(rows: EmployeeSalaryHistory[]): EmployeeSalaryHistory[] {
  return [...rows].sort((a, b) => key(a).localeCompare(key(b)) || a.created_at.localeCompare(b.created_at))
}

/** Mốc đang hiệu lực tại ngày `today` (YYYY-MM-DD). */
export function currentEntry(rows: EmployeeSalaryHistory[], today: string): EmployeeSalaryHistory | null {
  const past = sortHistory(rows).filter(r => key(r) <= today)
  return past.length ? past[past.length - 1] : null
}

/** Mốc ngay trước `row` (để in "từ bậc … lên bậc …"). */
export function previousEntry(rows: EmployeeSalaryHistory[], row: EmployeeSalaryHistory): EmployeeSalaryHistory | null {
  const s = sortHistory(rows)
  const i = s.findIndex(r => r.id === row.id)
  return i > 0 ? s[i - 1] : null
}

/** Ngày bắt đầu hưởng bậc hiện tại — giống employees.ngay_huong_bac do DB tính. */
export function gradeSince(rows: EmployeeSalaryHistory[], today: string): string | null {
  const s = sortHistory(rows).filter(r => key(r) <= today)
  const cur = s[s.length - 1]
  if (!cur) return null
  let i = s.length - 1
  while (i > 0 && s[i - 1].ngach_code === cur.ngach_code && s[i - 1].bac === cur.bac) i--
  return s[i].ngay_huong
}

export function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y + years, m - 1, d))
  // 29/02 + n năm không nhuận → 28/02 (không tràn sang 01/03)
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0)
  return dt.toISOString().slice(0, 10)
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000)
}

export interface NextPromotion {
  /** 'bac' = nâng bậc kế tiếp; 'tnvk' = đã bậc cuối, xét TNVK; 'unknown' = thiếu ngày/ngạch */
  kind: 'bac' | 'tnvk' | 'unknown'
  date: string | null
  daysLeft: number | null
  nextBac: number | null
}

export function nextPromotion(
  since: string | null, ngach: string | null, bac: number | null, grades: SalaryGrade[], today: string,
): NextPromotion {
  const g = grades.find(x => x.ngach_code === ngach && x.bac === bac)
  if (!since || !g) return { kind: 'unknown', date: null, daysLeft: null, nextBac: null }
  if (g.is_bac_cuoi) {
    const months = g.thoi_gian_cho_thang || 0
    const [y, m, d] = since.split('-').map(Number)
    const dt = new Date(Date.UTC(y, m - 1 + months, d)).toISOString().slice(0, 10)
    return { kind: 'tnvk', date: dt, daysLeft: daysBetween(today, dt), nextBac: null }
  }
  const date = addYears(since, g.chu_ky_nang_bac_nam || 0)
  return { kind: 'bac', date, daysLeft: daysBetween(today, date), nextBac: (bac ?? 0) + 1 }
}

export const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}
