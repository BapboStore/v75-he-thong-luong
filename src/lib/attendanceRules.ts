/**
 * Ký hiệu công + quy tắc tổng hợp áp dụng từ 11/2026 (theo BCC trong Luong2026).
 * Tháng cũ hơn giữ nguyên quy tắc ở dailyAttendance.ts.
 *
 *  - Ngày lễ đi làm: ngày đó vẫn hưởng 100% (văn phòng, trạm: cột Lễ/học/phép;
 *    bảo vệ, lái xe: giữ nguyên cột công) VÀ thêm 1 công "Lễ, Tết đi làm".
 *  - T7/CN: văn phòng, trạm → Công T7, CN. Lái xe không tách. Bảo vệ đi ca
 *    (có ca đêm trong tháng) không tách; không có ca đêm thì tách như văn phòng.
 */
import {
  DAY_CODES, MONTHLY_FIELDS, summarizeDaily, type DailyCell, type DayCode, type MonthlySummary,
} from '@/lib/dailyAttendance'
import type { Khoi } from '@/lib/payroll'

export const RULES_2026_11_FROM = '2026-11'
export const isRules202611 = (monthYear: string) => monthYear >= RULES_2026_11_FROM

/** Cột mới so với dailyAttendance.DailyField (migration 066). */
type Field = 'cong_tg' | 'cong_bv'
type Code = Omit<DayCode, 'field'> & { field: Partial<Record<Khoi, string>> }

const tone = (c: string) => DAY_CODES.find(d => d.code === c)!.tone
const NEW_CODES: Code[] = [
  { code: 'xĐ', label: 'Ca ngày + ca đêm', value: 1, work: true, field: { security: 'cong_ngay' }, tone: tone('Đ') },
  { code: 'NC', label: 'Nhân công', value: 1, work: true, field: { driver: 'nhan_cong' }, tone: tone('CT') },
  { code: 'BV', label: 'Công bảo vệ', value: 1, work: true, field: { driver: 'cong_bv' satisfies Field }, tone: tone('Đ') },
  { code: 'CK', label: 'Công khác', value: 1, work: true, field: { driver: 'cong_tg' satisfies Field }, tone: tone('CT') },
  { code: 'NB', label: 'Nghỉ bù', value: 1, work: false, field: { office: 'none', technician: 'none', security: 'none', driver: 'none' }, tone: tone('KL') },
]
/** Bộ ký hiệu từ 11/2026: X của lái xe là công thời gian; trạm có công VĐ. */
export const DAY_CODES_202611: Code[] = [
  ...DAY_CODES.map((c): Code => {
    if (['X', 'X/2', 'CT'].includes(c.code)) return { ...c, field: { ...c.field, driver: 'cong_tg' } }
    if (c.code === 'VĐ') return { ...c, field: { ...c.field, technician: 'cong_vd' } }
    if (c.code === 'C') return { ...c, label: 'S600 chờ' }
    return c
  }),
  ...NEW_CODES,
]
const MAP = new Map(DAY_CODES_202611.map(c => [c.code, c]))
export const codeDef = (code: string | null | undefined) => (code ? MAP.get(code) : undefined)
/** Toàn bộ ký hiệu của tháng (để in chú giải). */
export const legendFor = (monthYear: string): Code[] => (isRules202611(monthYear) ? DAY_CODES_202611 : DAY_CODES as Code[])
export const codesFor = (khoi: Khoi, monthYear: string): Code[] => legendFor(monthYear).filter(c => c.field[khoi])

const FIELDS_202611: Record<Khoi, string[]> = {
  office: ['cong_tg', 'cong_t7cn', 'ngoai_gio', 'cong_vd', 'le_tet_di_lam', 'le_tet_hoc_phep', 'phep', 'om'],
  technician: ['cong_tg', 'cong_t7cn', 'ngoai_gio', 'cong_vd', 'le_tet_di_lam', 'le_tet_hoc_phep', 'phep', 'om'],
  security: ['cong_ngay', 'cong_dem', 'cong_t7cn', 'ngoai_gio', 'le_tet_di_lam', 'le_tet_hoc_phep', 'phep', 'om'],
  driver: ['s600', 'cong_cho', 'xe_4_7', 'xe_16_29', 'nhan_cong', 'cong_mia', 'cong_bv', 'cong_tg', 'so_km', 'ngoai_gio',
    'le_tet_di_lam', 'le_tet_hoc_phep', 'phep', 'om', 'k47_vuot', 'k1629_vuot'],
}
export const fieldsFor = (khoi: Khoi, monthYear: string): string[] =>
  (isRules202611(monthYear) ? FIELDS_202611 : MONTHLY_FIELDS)[khoi]

/** Công K (xe 4–7, xe 16–29) từ công thứ 13 trong tháng mới được thưởng. */
const K_FREE = 12

export function summarizeMonth(khoi: Khoi, monthYear: string, cells: DailyCell[], holidays: Map<string, string>): MonthlySummary {
  if (!isRules202611(monthYear)) return summarizeDaily(khoi, cells, holidays)
  const out: MonthlySummary = Object.fromEntries(FIELDS_202611[khoi].map(f => [f, 0]))
  const shift = khoi === 'security' && cells.some(c => c.ky_hieu === 'Đ' || c.ky_hieu === 'xĐ')
  let k = 0
  for (const c of [...cells].sort((a, b) => a.ngay.localeCompare(b.ngay))) {
    out.ngoai_gio += Number(c.ngoai_gio) || 0
    if (khoi === 'driver') out.so_km += Number(c.so_km) || 0
    const def = codeDef(c.ky_hieu)
    const field = def?.field[khoi]
    if (!def || !field) continue
    if (def.code === 'Ô') out.om += def.value
    if (field === 'none') continue
    if (!def.work) {
      out[field] += def.value
      if (def.code === 'P') out.phep += def.value
      continue
    }
    const holiday = holidays.has(c.ngay)
    if (holiday) out.le_tet_di_lam += def.value
    if (khoi === 'office' || khoi === 'technician') {
      if (holiday) { out.le_tet_hoc_phep += def.value; continue }
      // Công VĐ giữ nguyên cột dù rơi vào T7/CN
      out[field !== 'cong_vd' && isWeekend(c.ngay) ? 'cong_t7cn' : field] += def.value
    } else if (khoi === 'security') {
      out[!shift && isWeekend(c.ngay) ? 'cong_t7cn' : field] += def.value
      if (def.code === 'xĐ') out.cong_dem += def.value
    } else {
      out[field] += def.value
      if (field === 'xe_4_7' || field === 'xe_16_29') {
        k += 1
        if (k > K_FREE) out[field === 'xe_4_7' ? 'k47_vuot' : 'k1629_vuot'] += def.value
      }
    }
  }
  for (const f of Object.keys(out)) out[f] = Math.round(out[f] * 100) / 100
  return out
}

function isWeekend(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return wd === 0 || wd === 6
}
