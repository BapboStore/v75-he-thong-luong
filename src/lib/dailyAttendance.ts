/**
 * Chấm công theo ngày (v0.35, migration 030) — hàm thuần, test bằng vitest.
 *
 * Lưới công ngày (attendance_daily: 1 ký hiệu/ngày + giờ ngoài giờ + km) được
 * TỔNG HỢP thành đúng các chỉ tiêu của bảng công tháng hiện có
 * (attendance_office/security/technician/driver) ⇒ lõi tính lương giữ nguyên.
 *
 * Quy tắc phân loại ngày cho ký hiệu ĐI LÀM:
 *   - ngày lễ Tết (attendance_holidays) → le_tet_di_lam
 *   - Thứ 7 / Chủ nhật                  → cong_t7cn
 *   - ngày thường                        → chỉ tiêu riêng của ký hiệu
 * Ký hiệu NGHỈ CÓ LƯƠNG (P/L/H/R) → le_tet_hoc_phep ; nghỉ không lương → 0.
 */
import type { Khoi } from '@/lib/payroll'

export type DailyField =
  | 'cong_tg' | 'cong_vd' | 'cong_ngay' | 'cong_dem'
  | 's600' | 'xe_4_7' | 'xe_16_29' | 'cong_mia' | 'nhan_cong' | 'cong_cho'
  | 'le_tet_hoc_phep' | 'none'

export interface DayCode {
  code: string
  label: string
  /** Số công của 1 ô (nửa ngày = 0.5). */
  value: number
  /** true = ngày đi làm (cuối tuần/lễ chuyển sang T7CN/lễ Tết đi làm). */
  work: boolean
  /** Chỉ tiêu ngày thường theo khối; khối không có trong map = không dùng được. */
  field: Partial<Record<Khoi, DailyField>>
  /** Màu ô (class Tailwind tĩnh). */
  tone: string
}

const ALL = (f: DailyField): Partial<Record<Khoi, DailyField>> => ({ office: f, technician: f, security: f, driver: f })

export const DAY_CODES: DayCode[] = [
  { code: 'X',   label: 'Đi làm (cả ngày)', value: 1,   work: true, field: { office: 'cong_tg', technician: 'cong_tg', security: 'cong_ngay', driver: 'nhan_cong' }, tone: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200' },
  { code: 'X/2', label: 'Đi làm nửa ngày',  value: 0.5, work: true, field: { office: 'cong_tg', technician: 'cong_tg', security: 'cong_ngay', driver: 'nhan_cong' }, tone: 'bg-green-50 text-green-700 dark:bg-green-950/60 dark:text-green-300' },
  { code: 'CT',  label: 'Đi công tác',      value: 1,   work: true, field: { office: 'cong_tg', technician: 'cong_tg', security: 'cong_ngay', driver: 'nhan_cong' }, tone: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200' },
  { code: 'VĐ',  label: 'Công VĐ',          value: 1,   work: true, field: { office: 'cong_vd' }, tone: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200' },
  { code: 'Đ',   label: 'Ca đêm',           value: 1,   work: true, field: { security: 'cong_dem' }, tone: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200' },
  { code: 'S6',  label: 'Xe S600',          value: 1,   work: true, field: { driver: 's600' }, tone: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200' },
  { code: '47',  label: 'Xe 4–7 chỗ',       value: 1,   work: true, field: { driver: 'xe_4_7' }, tone: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200' },
  { code: '16',  label: 'Xe 16–29 chỗ',     value: 1,   work: true, field: { driver: 'xe_16_29' }, tone: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200' },
  { code: 'M',   label: 'Công Mia',         value: 1,   work: true, field: { driver: 'cong_mia' }, tone: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200' },
  { code: 'C',   label: 'Công chờ',         value: 1,   work: true, field: { driver: 'cong_cho' }, tone: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-100' },
  { code: 'P',   label: 'Nghỉ phép năm',    value: 1,   work: false, field: ALL('le_tet_hoc_phep'), tone: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200' },
  { code: 'L',   label: 'Nghỉ lễ Tết',      value: 1,   work: false, field: ALL('le_tet_hoc_phep'), tone: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200' },
  { code: 'H',   label: 'Đi học',           value: 1,   work: false, field: ALL('le_tet_hoc_phep'), tone: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200' },
  { code: 'R',   label: 'Việc riêng có lương', value: 1, work: false, field: ALL('le_tet_hoc_phep'), tone: 'bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200' },
  { code: 'Ô',   label: 'Nghỉ ốm (BHXH)',   value: 1,   work: false, field: ALL('none'), tone: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200' },
  { code: 'TS',  label: 'Thai sản (BHXH)',  value: 1,   work: false, field: ALL('none'), tone: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200' },
  { code: 'KL',  label: 'Nghỉ không lương', value: 1,   work: false, field: ALL('none'), tone: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  { code: 'V',   label: 'Vắng không phép',  value: 1,   work: false, field: ALL('none'), tone: 'bg-zinc-300 text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100' },
]

const CODE_MAP = new Map(DAY_CODES.map(c => [c.code, c]))
export const dayCode = (code: string | null | undefined) => (code ? CODE_MAP.get(code) : undefined)
export const codesForKhoi = (k: Khoi) => DAY_CODES.filter(c => c.field[k])

// ─── Ngày trong tháng ────────────────────────────────────────────────────────

export interface MonthDay {
  iso: string
  day: number
  /** 0 = CN … 6 = T7 */
  weekday: number
  weekend: boolean
  holiday: string | null
}

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
export const weekdayLabel = (wd: number) => WD[wd]

export function monthDays(monthYear: string, holidays: Map<string, string>): MonthDay[] {
  const [y, m] = monthYear.split('-').map(Number)
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return Array.from({ length: n }, (_, i) => {
    const d = i + 1
    const iso = `${monthYear}-${String(d).padStart(2, '0')}`
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
    return { iso, day: d, weekday, weekend: weekday === 0 || weekday === 6, holiday: holidays.get(iso) ?? null }
  })
}

// ─── Tổng hợp lưới ngày → bảng công tháng ────────────────────────────────────

export interface DailyCell { ngay: string; ky_hieu: string | null; ngoai_gio: number; so_km: number }

export type MonthlySummary = Record<string, number>

/** Chỉ tiêu bảng công tháng của từng khối (khớp cột DB). */
export const MONTHLY_FIELDS: Record<Khoi, string[]> = {
  office: ['cong_tg', 'cong_t7cn', 'ngoai_gio', 'cong_vd', 'le_tet_hoc_phep', 'le_tet_di_lam'],
  technician: ['cong_tg', 'cong_t7cn', 'ngoai_gio', 'le_tet_hoc_phep', 'le_tet_di_lam'],
  security: ['cong_ngay', 'cong_dem', 'cong_t7cn', 'ngoai_gio', 'le_tet_hoc_phep', 'le_tet_di_lam'],
  driver: ['s600', 'xe_4_7', 'xe_16_29', 'cong_mia', 'nhan_cong', 'cong_cho', 'so_km', 'cong_t7cn', 'ngoai_gio', 'le_tet_hoc_phep', 'le_tet_di_lam'],
}

export function summarizeDaily(khoi: Khoi, cells: DailyCell[], holidays: Map<string, string>): MonthlySummary {
  const out: MonthlySummary = Object.fromEntries(MONTHLY_FIELDS[khoi].map(f => [f, 0]))
  for (const c of cells) {
    out.ngoai_gio += Number(c.ngoai_gio) || 0
    if (khoi === 'driver') out.so_km += Number(c.so_km) || 0
    const def = dayCode(c.ky_hieu)
    const field = def?.field[khoi]
    if (!def || !field || field === 'none') continue
    if (def.work) {
      const [y, m, d] = c.ngay.split('-').map(Number)
      const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
      if (holidays.has(c.ngay)) out.le_tet_di_lam += def.value
      else if (wd === 0 || wd === 6) out.cong_t7cn += def.value
      else out[field] += def.value
    } else {
      out[field] += def.value
    }
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] * 100) / 100
  return out
}

// ─── Tự điền từ điểm danh + nghỉ phép + lịch lễ ──────────────────────────────

export interface CheckinLite {
  employee_id: string | null; ngay: string; checked_at: string; kind: string; is_valid: boolean
  /** v0.37 — cờ chống điểm danh hộ + NV dùng chung thiết bị */
  flags?: string[]; shared_with?: string[]
  /** v0.38 — điểm danh ngoài */
  remote?: boolean; remote_reason?: string | null; review_status?: string | null
}

export const REMOTE_REASON_LABEL: Record<string, string> = {
  cong_tac: 'Đi công tác',
  di_doan: 'Đi đoàn',
  di_hop: 'Đi họp',
  cho_thue: 'Lao động cho thuê',
  khac: 'Khác',
}
export interface LeaveLite { employee_id: string; type: string; from_date: string; to_date: string; status: string }

export interface DayPresence {
  first: string | null; last: string | null; valid: boolean; count: number
  /** Cùng thiết bị điểm danh cho NV khác trong ngày → tên các NV đó */
  sharedWith: string[]
  /** Điểm danh từ thiết bị chưa từng dùng */
  newDevice: boolean
  /** Lý do các lượt điểm danh ngoài đang CHỜ DUYỆT */
  remotePending: string[]
}

/** Gom điểm danh theo NV + ngày: giờ đến sớm nhất, giờ về muộn nhất, có lượt hợp lệ không. */
export function groupCheckins(checkins: CheckinLite[]): Map<string, DayPresence> {
  const m = new Map<string, DayPresence>()
  for (const c of checkins) {
    if (!c.employee_id) continue
    const k = `${c.employee_id}|${c.ngay}`
    const p = m.get(k) ?? { first: null, last: null, valid: false, count: 0, sharedWith: [], newDevice: false, remotePending: [] }
    p.count++
    if (c.remote && c.review_status === 'pending') p.remotePending.push(REMOTE_REASON_LABEL[c.remote_reason ?? ''] ?? 'Điểm danh ngoài')
    if (c.flags?.includes('new_device')) p.newDevice = true
    for (const n of c.shared_with ?? []) if (!p.sharedWith.includes(n)) p.sharedWith.push(n)
    p.valid = p.valid || c.is_valid
    if (!p.first || c.checked_at < p.first) p.first = c.checked_at
    if (!p.last || c.checked_at > p.last) p.last = c.checked_at
    m.set(k, p)
  }
  return m
}

const LEAVE_CODE: Record<string, string> = { phep_nam: 'P', om: 'Ô', viec_rieng: 'R' }

/**
 * Gợi ý ký hiệu cho các ô CÒN TRỐNG (không ghi đè ô đã nhập tay):
 *   đơn nghỉ đã duyệt → P/Ô/R ; điểm danh hợp lệ → X ; ngày lễ không điểm danh → L.
 * Không điền ngày tương lai, không điền T7/CN khi không có điểm danh.
 */
export function autofillSuggestions(args: {
  employeeIds: string[]
  days: MonthDay[]
  existing: Map<string, string | null>
  presence: Map<string, DayPresence>
  leaves: LeaveLite[]
  today: string
}): Map<string, string> {
  const { employeeIds, days, existing, presence, leaves, today } = args
  const out = new Map<string, string>()
  for (const emp of employeeIds) {
    const myLeaves = leaves.filter(l => l.employee_id === emp && l.status === 'approved')
    for (const d of days) {
      if (d.iso > today) continue
      const k = `${emp}|${d.iso}`
      if (existing.get(k)) continue
      const lv = myLeaves.find(l => l.from_date <= d.iso && d.iso <= l.to_date)
      if (lv && LEAVE_CODE[lv.type] && !d.weekend && !d.holiday) { out.set(k, LEAVE_CODE[lv.type]); continue }
      if (presence.get(k)?.valid) { out.set(k, 'X'); continue }
      if (d.holiday) out.set(k, 'L')
    }
  }
  return out
}
