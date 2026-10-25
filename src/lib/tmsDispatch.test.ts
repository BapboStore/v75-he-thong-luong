import { describe, expect, it } from 'vitest'
import { addDays, barPosition, parseRange, splitPax, vnDate, weekStart } from './tmsDispatch'

describe('parseRange', () => {
  it('đọc tstzrange PostgREST trả về', () => {
    const [s, e] = parseRange('["2026-10-26 01:00:00+00","2026-10-26 10:00:00+00")')
    expect(s.toISOString()).toBe('2026-10-26T01:00:00.000Z')
    expect(e.toISOString()).toBe('2026-10-26T10:00:00.000Z')
    expect(parseRange('[2026-10-26 08:00:00+07,2026-10-26 17:30:00+07)')[1].toISOString()).toBe('2026-10-26T10:30:00.000Z')
  })
})

describe('ngày theo giờ VN', () => {
  it('23:30 UTC là ngày hôm sau ở VN', () => {
    expect(vnDate('2026-10-25T23:30:00Z')).toBe('2026-10-26')
    expect(vnDate('2026-10-25T16:59:00Z')).toBe('2026-10-25')
  })
  it('thứ Hai đầu tuần, cộng ngày', () => {
    expect(weekStart('2026-10-25')).toBe('2026-10-19') // CN → thứ Hai trước
    expect(weekStart('2026-10-26')).toBe('2026-10-26')
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01')
  })
})

describe('barPosition — thanh trên lưới 7 ngày', () => {
  it('08:00–17:00 ngày đầu', () => {
    const p = barPosition('2026-10-26T01:00:00Z', '2026-10-26T10:00:00Z', '2026-10-26', 7)!
    expect(p.left).toBeCloseTo((8 / 168) * 100, 5)
    expect(p.width).toBeCloseTo((9 / 168) * 100, 5)
  })
  it('cắt phần ngoài cửa sổ; ngoài hẳn thì null', () => {
    const p = barPosition('2026-10-25T15:00:00Z', '2026-10-26T03:00:00Z', '2026-10-26', 7)!
    expect(p.left).toBe(0)
    expect(barPosition('2026-11-03T01:00:00Z', '2026-11-03T05:00:00Z', '2026-10-26', 7)).toBeNull()
  })
})

describe('splitPax', () => {
  it('chia khách cho n xe', () => {
    expect(splitPax(20, 3)).toEqual([7, 7, 6])
    expect(splitPax(4, 1)).toEqual([4])
    expect(splitPax(5, 0)).toEqual([])
  })
})
