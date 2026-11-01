import { describe, expect, it } from 'vitest'
import { addYears, currentEntry, gradeSince, nextPromotion, previousEntry } from './salaryHistory'
import type { EmployeeSalaryHistory, SalaryGrade } from './types'

const row = (id: string, ngay: string | null, bac: number, extra: Partial<EmployeeSalaryHistory> = {}): EmployeeSalaryHistory => ({
  id, employee_id: 'e', ngay_huong: ngay, loai: 'nang_bac', ngach_code: '01.003', bac, he_so: null,
  tnvk_percent: 0, he_so_pccv: 0, so_qd: null, ngay_qd: null, ghi_chu: null, created_at: `2026-01-01T00:00:0${id}Z`, ...extra,
})
const grade = (bac: number, cuoi = false): SalaryGrade => ({
  id: String(bac), ngach_code: '01.003', ngach_name: 'Chuyên viên', bac, he_so: 2.34 + 0.33 * (bac - 1),
  is_bac_cuoi: cuoi, thoi_gian_cho_thang: 36, chu_ky_nang_bac_nam: 3,
})

describe('salaryHistory', () => {
  const rows = [row('1', null, 1, { loai: 'khoi_tao' }), row('2', '2023-05-01', 2), row('3', '2025-01-01', 2, { loai: 'dieu_chinh', he_so_pccv: 0.2 }), row('4', '2027-05-01', 3)]

  it('mốc hiện hành bỏ qua mốc tương lai', () => {
    expect(currentEntry(rows, '2026-11-01')?.id).toBe('3')
    expect(currentEntry(rows, '2027-05-01')?.id).toBe('4')
  })

  it('ngày hưởng bậc = đầu chuỗi cùng bậc (mốc chỉ đổi phụ cấp không làm lùi)', () => {
    expect(gradeSince(rows, '2026-11-01')).toBe('2023-05-01')
    expect(gradeSince([row('1', null, 1)], '2026-11-01')).toBeNull()
  })

  it('hạn nâng bậc kế tiếp theo chu kỳ ngạch', () => {
    const n = nextPromotion('2023-05-01', '01.003', 2, [grade(2), grade(3)], '2026-04-01')
    expect(n).toMatchObject({ kind: 'bac', date: '2026-05-01', daysLeft: 30, nextBac: 3 })
    expect(nextPromotion('2023-05-01', '01.003', 9, [grade(9, true)], '2026-04-01')).toMatchObject({ kind: 'tnvk', date: '2026-05-01' })
    expect(nextPromotion(null, '01.003', 2, [grade(2)], '2026-04-01').kind).toBe('unknown')
  })

  it('29/02 + năm không nhuận → 28/02', () => {
    expect(addYears('2024-02-29', 3)).toBe('2027-02-28')
  })

  it('mốc liền trước', () => {
    expect(previousEntry(rows, rows[1])?.id).toBe('1')
    expect(previousEntry(rows, rows[0])).toBeNull()
  })
})
