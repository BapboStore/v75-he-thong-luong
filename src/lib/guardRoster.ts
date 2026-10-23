/**
 * Lịch trực bảo vệ hằng tháng (v0.41, migration 040) — hàm thuần cho trang
 * /guard-roster: ký hiệu ca, xếp xoay ca tự động, đếm quân số theo ngày/người.
 * cells = { employee_id: { "01": "1", "02": "N", … } } (khoá = ngày 2 chữ số).
 */

export type RosterCode = '1' | '2' | '3' | 'HC' | 'N' | 'P'
export type RosterCells = Record<string, Record<string, RosterCode>>

export const ROSTER_CODES: { code: RosterCode; label: string; time?: string; tone: string }[] = [
  { code: '1',  label: 'Ca 1', time: '06–14', tone: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' },
  { code: '2',  label: 'Ca 2', time: '14–22', tone: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200' },
  { code: '3',  label: 'Ca 3', time: '22–06', tone: 'bg-slate-700 text-white dark:bg-slate-600' },
  { code: 'HC', label: 'Hành chính', time: '08–17', tone: 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200' },
  { code: 'N',  label: 'Nghỉ', tone: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400' },
  { code: 'P',  label: 'Phép', tone: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
]

export const rosterCode = (c: string | undefined) => ROSTER_CODES.find(x => x.code === c)

/** Chu kỳ xoay ca mặc định: Ca 1 → Ca 2 → Ca 3 (đêm) → Nghỉ. */
export const DEFAULT_PATTERN: RosterCode[] = ['1', '2', '3', 'N']

export const dd = (day: number) => String(day).padStart(2, '0')

/**
 * Xếp xoay ca: người thứ i, ngày d nhận pattern[(d - 1 + offset_i) % n].
 * offset mặc định = i (lệch nhau 1 ngày ⇒ mỗi ngày đủ các ca khi số người ≥ độ dài chu kỳ).
 * `offsets` cho phép nối tiếp tháng trước (xem continueOffsets).
 */
export function autoRotate(
  memberIds: string[], daysInMonth: number, pattern: RosterCode[] = DEFAULT_PATTERN,
  offsets?: Record<string, number>,
): RosterCells {
  const out: RosterCells = {}
  if (!pattern.length) return out
  memberIds.forEach((id, i) => {
    const off = offsets?.[id] ?? i
    const row: Record<string, RosterCode> = {}
    for (let d = 1; d <= daysInMonth; d++) row[dd(d)] = pattern[(d - 1 + off) % pattern.length]
    out[id] = row
  })
  return out
}

/**
 * Offset để tháng này nối tiếp chu kỳ tháng trước: ngày cuối tháng trước người đó
 * ở vị trí k của chu kỳ ⇒ ngày 01 tháng này là vị trí k + 1. Người không có dữ liệu
 * (hoặc ký hiệu ngoài chu kỳ) → không có trong kết quả (autoRotate dùng offset mặc định).
 */
export function continueOffsets(
  prev: RosterCells, prevDaysInMonth: number, pattern: RosterCode[] = DEFAULT_PATTERN,
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, row] of Object.entries(prev)) {
    const k = pattern.indexOf(row[dd(prevDaysInMonth)])
    if (k >= 0) out[id] = (k + 1) % pattern.length
  }
  return out
}

/** Số người trực từng ca trong 1 ngày. */
export function dayCoverage(cells: RosterCells, memberIds: string[], day: number): Record<'1' | '2' | '3' | 'HC', number> {
  const c = { '1': 0, '2': 0, '3': 0, HC: 0 }
  for (const id of memberIds) {
    const v = cells[id]?.[dd(day)]
    if (v === '1' || v === '2' || v === '3' || v === 'HC') c[v]++
  }
  return c
}

/** Tổng hợp 1 người trong tháng: số ca theo ký hiệu + tổng ca trực + ca đêm. */
export function memberTotals(row: Record<string, RosterCode> | undefined) {
  const t: Record<RosterCode, number> = { '1': 0, '2': 0, '3': 0, HC: 0, N: 0, P: 0 }
  for (const v of Object.values(row ?? {})) if (v in t) t[v]++
  return { ...t, truc: t['1'] + t['2'] + t['3'] + t.HC, dem: t['3'] }
}

/** Ngày nào thiếu người ở ca 1/2/3 (0 người) — để cảnh báo trước khi công bố. */
export function uncoveredDays(cells: RosterCells, memberIds: string[], daysInMonth: number): number[] {
  const out: number[] = []
  for (let d = 1; d <= daysInMonth; d++) {
    const c = dayCoverage(cells, memberIds, d)
    if (!c['1'] || !c['2'] || !c['3']) out.push(d)
  }
  return out
}

// ─── Nghỉ phép đã duyệt → P (v0.42) ──────────────────────────────────────────

export interface GuardLeave { employee_id: string; from_date: string; to_date: string; type: string }

export const LEAVE_TYPE_LABEL: Record<string, string> = {
  phep_nam: 'Nghỉ phép năm', om: 'Nghỉ ốm', viec_rieng: 'Việc riêng', khac: 'Nghỉ khác',
}

/** { employee_id: { "03": "om", … } } — các ngày trong tháng có đơn nghỉ đã duyệt (giá trị = loại đơn). */
export function leaveDays(leaves: GuardLeave[], monthYear: string, daysInMonth: number): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {}
  for (const l of leaves) {
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${monthYear}-${dd(d)}`
      if (iso >= l.from_date && iso <= l.to_date) (out[l.employee_id] ??= {})[dd(d)] = l.type
    }
  }
  return out
}

/** Đặt P vào mọi ngày có đơn nghỉ đã duyệt (ghi đè ca đã xếp). Trả về số ô đã đổi. */
export function applyLeaves(cells: RosterCells, leave: Record<string, Record<string, string>>): { cells: RosterCells; changed: number } {
  let changed = 0
  const out: RosterCells = { ...cells }
  for (const [id, days] of Object.entries(leave)) {
    const row = { ...(out[id] ?? {}) }
    for (const day of Object.keys(days)) {
      if (row[day] !== 'P') { row[day] = 'P'; changed++ }
    }
    out[id] = row
  }
  return { cells: out, changed }
}
