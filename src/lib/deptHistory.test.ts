/** Test lịch sử công tác theo tháng (v0.39). */
import { describe, expect, it } from 'vitest'
import { buildDeptIndex, deptOfMonth, employeesOfDeptInMonth, isActiveInMonth } from './deptHistory'
import type { EmployeeDeptHistory } from './types'

const h = (employee_id: string, department_id: string, from_month: string): EmployeeDeptHistory => ({
  id: `${employee_id}-${from_month}`, employee_id, department_id, from_month, note: null, created_at: '',
})

// Nguyễn Việt Cường: TCHC đến hết T5/2026, Trạm KT-SC từ T6/2026
const index = buildDeptIndex([h('cuong', 'tram', '2026-06-01'), h('cuong', 'tchc', '2000-01-01')])
const cuong = { id: 'cuong', department_id: 'tram', status: 'dang_lam_viec', ngay_thay_doi_status: null }

describe('deptOfMonth', () => {
  it('lấy phòng theo mốc gần nhất ≤ tháng', () => {
    expect(deptOfMonth(index, cuong, '2026-01')).toBe('tchc')
    expect(deptOfMonth(index, cuong, '2026-05')).toBe('tchc')
    expect(deptOfMonth(index, cuong, '2026-06')).toBe('tram')
    expect(deptOfMonth(index, cuong, '2026-12')).toBe('tram')
  })
  it('NV chưa có lịch sử → phòng hiện tại', () => {
    expect(deptOfMonth(index, { id: 'x', department_id: 'kt' }, '2026-01')).toBe('kt')
  })
  it('tháng trước mốc đầu tiên → phòng của mốc đầu', () => {
    const idx = buildDeptIndex([h('a', 'p1', '2025-03-01'), h('a', 'p2', '2026-01-01')])
    expect(deptOfMonth(idx, { id: 'a', department_id: 'p2' }, '2024-12')).toBe('p1')
  })
})

describe('employeesOfDeptInMonth', () => {
  const daNghi = { id: 'n', department_id: 'tchc', status: 'nghi_viec', ngay_thay_doi_status: '2026-04-15' }
  const emps = [cuong, daNghi, { id: 'k', department_id: 'tchc', status: 'nghi_viec', ngay_thay_doi_status: null }]
  it('T1 phòng TCHC có ông Cường và NV nghỉ từ T4', () => {
    expect(employeesOfDeptInMonth(emps, index, 'tchc', '2026-01').map(e => e.id)).toEqual(['cuong', 'n'])
  })
  it('T6 phòng TCHC không còn ông Cường; NV nghỉ từ T4 không hiện', () => {
    expect(employeesOfDeptInMonth(emps, index, 'tchc', '2026-06').map(e => e.id)).toEqual([])
    expect(employeesOfDeptInMonth(emps, index, 'tram', '2026-06').map(e => e.id)).toEqual(['cuong'])
  })
  it('isActiveInMonth: nghỉ giữa tháng vẫn tính tháng đó', () => {
    expect(isActiveInMonth(daNghi, '2026-04')).toBe(true)
    expect(isActiveInMonth(daNghi, '2026-05')).toBe(false)
  })
})
