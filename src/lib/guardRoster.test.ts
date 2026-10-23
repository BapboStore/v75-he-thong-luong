/** Test lịch trực bảo vệ (v0.41). */
import { describe, expect, it } from 'vitest'
import {
  applyLeaves, autoRotate, continueOffsets, dayCoverage, dd, leaveDays, memberTotals, uncoveredDays, type RosterCells,
} from './guardRoster'

// Khoá '10'…'31' giống số nên Object.values không giữ thứ tự ngày — đọc theo ngày
const seq = (c: RosterCells, id: string, n: number) => Array.from({ length: n }, (_, i) => c[id][dd(i + 1)])

const five = ['a', 'b', 'c', 'd', 'e']

describe('autoRotate', () => {
  it('xoay 1 → 2 → 3 → N, mỗi người lệch 1 ngày', () => {
    const c = autoRotate(five, 31)
    expect(seq(c, 'a', 5)).toEqual(['1', '2', '3', 'N', '1'])
    expect(seq(c, 'b', 4)).toEqual(['2', '3', 'N', '1'])
    expect(Object.keys(c.a)).toHaveLength(31)
  })
  it('5 người, chu kỳ 4: ngày nào cũng đủ ca 1, 2, 3', () => {
    expect(uncoveredDays(autoRotate(five, 31), five, 31)).toEqual([])
  })
  it('3 người, chu kỳ 4: có ngày thiếu ca', () => {
    expect(uncoveredDays(autoRotate(['a', 'b', 'c'], 30), ['a', 'b', 'c'], 30).length).toBeGreaterThan(0)
  })
})

describe('continueOffsets', () => {
  it('nối tiếp chu kỳ từ ngày cuối tháng trước', () => {
    const prev = autoRotate(['a'], 31) // ngày 31: (31-1)%4 = 2 → '3'
    expect(prev.a['31']).toBe('3')
    const next = autoRotate(['a'], 30, undefined, continueOffsets(prev, 31))
    expect(next.a['01']).toBe('N')
    expect(next.a['02']).toBe('1')
  })
})

describe('đếm', () => {
  const c = autoRotate(five, 30)
  it('quân số từng ca trong ngày', () => {
    expect(dayCoverage(c, five, 1)).toEqual({ '1': 2, '2': 1, '3': 1, HC: 0 })
  })
  it('tổng theo người: ca trực, ca đêm, nghỉ', () => {
    const t = memberTotals(c.a)
    expect(t.truc + t.N).toBe(30)
    expect(t.dem).toBe(t['3'])
  })
})

describe('nghỉ phép đã duyệt → P', () => {
  const leaves = [{ employee_id: 'a', from_date: '2026-11-29', to_date: '2026-12-02', type: 'phep_nam' }]
  it('chỉ lấy các ngày nằm trong tháng', () => {
    expect(leaveDays(leaves, '2026-12', 31)).toEqual({ a: { '01': 'phep_nam', '02': 'phep_nam' } })
  })
  it('ghi đè ca đã xếp, không đếm ô đã là P', () => {
    const r = applyLeaves({ a: { '01': '1', '02': 'P' } }, leaveDays(leaves, '2026-12', 31))
    expect(r.cells.a).toEqual({ '01': 'P', '02': 'P' })
    expect(r.changed).toBe(1)
  })
})
