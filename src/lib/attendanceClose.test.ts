import { describe, expect, it } from 'vitest'
import { diffMonthly, needsClose } from './attendanceClose'
import { summarizeDaily } from './dailyAttendance'

describe('chốt BCC', () => {
  it('bắt buộc từ 11/2026', () => {
    expect([needsClose('2026-10'), needsClose('2026-11'), needsClose('2027-01')]).toEqual([false, true, true])
  })
  it('chỉ ra chỉ tiêu tháng bị sửa lệch BCC (số từ DB có thể là chuỗi)', () => {
    const c = (ngay: string) => ({ ngay, ky_hieu: 'X', ngoai_gio: 0, so_km: 0 })
    const s = summarizeDaily('office', [c('2026-09-01'), c('2026-09-05')], new Map()) // thứ Ba + thứ Bảy
    expect(diffMonthly('office', '2026-09', s, { cong_tg: '1.00', cong_t7cn: '1.00' })).toEqual([])
    expect(diffMonthly('office', '2026-09', s, { cong_tg: 1, cong_t7cn: 5 })).toEqual(['cong_t7cn'])
  })
})
