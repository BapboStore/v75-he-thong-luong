/** Test chấm công theo ngày (v0.35): tổng hợp lưới ngày → bảng công tháng + tự điền. */
import { describe, expect, it } from 'vitest'
import {
  autofillSuggestions, groupCheckins, monthDays, summarizeDaily, type DailyCell,
} from './dailyAttendance'

// Tháng 9/2026: 01/09 = Thứ Ba; 02/09 (Thứ Tư) = Quốc khánh; 05–06/09 = T7–CN
const HOL = new Map([['2026-09-02', 'Quốc khánh']])
const cell = (ngay: string, ky_hieu: string | null, ngoai_gio = 0, so_km = 0): DailyCell => ({ ngay, ky_hieu, ngoai_gio, so_km })

describe('monthDays', () => {
  it('đánh dấu cuối tuần + ngày lễ', () => {
    const d = monthDays('2026-09', HOL)
    expect(d).toHaveLength(30)
    expect(d[0]).toMatchObject({ iso: '2026-09-01', weekday: 2, weekend: false })
    expect(d[1].holiday).toBe('Quốc khánh')
    expect(d[4].weekend).toBe(true)
  })
})

describe('summarizeDaily', () => {
  it('hành chính: ngày thường / T7CN / lễ đi làm / phép / ốm / ngoài giờ', () => {
    const s = summarizeDaily('office', [
      cell('2026-09-01', 'X', 2),
      cell('2026-09-02', 'X'),      // lễ đi làm
      cell('2026-09-03', 'X/2', 1.5),
      cell('2026-09-04', 'P'),
      cell('2026-09-05', 'X'),      // thứ 7
      cell('2026-09-07', 'Ô'),
      cell('2026-09-08', 'VĐ'),
      cell('2026-09-09', null),
    ], HOL)
    expect(s).toEqual({ cong_tg: 1.5, cong_t7cn: 1, ngoai_gio: 3.5, cong_vd: 1, le_tet_hoc_phep: 1, le_tet_di_lam: 1 })
  })

  it('bảo vệ: ca ngày / ca đêm', () => {
    const s = summarizeDaily('security', [cell('2026-09-01', 'X'), cell('2026-09-03', 'Đ'), cell('2026-09-06', 'Đ')], HOL)
    expect(s).toMatchObject({ cong_ngay: 1, cong_dem: 1, cong_t7cn: 1 })
  })

  it('lái xe: loại xe + km; ký hiệu không thuộc khối bị bỏ qua', () => {
    const s = summarizeDaily('driver', [
      cell('2026-09-01', 'S6', 0, 120), cell('2026-09-03', '47', 0, 80), cell('2026-09-04', 'M'),
      cell('2026-09-07', 'C'), cell('2026-09-08', 'VĐ'), cell('2026-09-09', 'X'),
    ], HOL)
    expect(s).toMatchObject({ s600: 1, xe_4_7: 1, cong_mia: 1, cong_cho: 1, nhan_cong: 1, so_km: 200 })
  })
})

describe('autofillSuggestions', () => {
  const days = monthDays('2026-09', HOL).slice(0, 8) // 01→08/09
  const presence = groupCheckins([
    { employee_id: 'a', ngay: '2026-09-01', checked_at: '2026-09-01T01:00:00Z', kind: 'in', is_valid: true },
    { employee_id: 'a', ngay: '2026-09-01', checked_at: '2026-09-01T10:30:00Z', kind: 'out', is_valid: true },
    { employee_id: 'a', ngay: '2026-09-03', checked_at: '2026-09-03T01:00:00Z', kind: 'in', is_valid: false },
    { employee_id: 'a', ngay: '2026-09-05', checked_at: '2026-09-05T01:00:00Z', kind: 'form', is_valid: true },
  ])
  it('điểm danh hợp lệ → X, lễ → L, phép đã duyệt → P, không ghi đè ô đã nhập, không điền tương lai', () => {
    const s = autofillSuggestions({
      employeeIds: ['a'], days, presence,
      existing: new Map([['a|2026-09-04', 'CT']]),
      leaves: [{ employee_id: 'a', type: 'phep_nam', from_date: '2026-09-07', to_date: '2026-09-08', status: 'approved' }],
      today: '2026-09-07',
    })
    expect(Object.fromEntries(s)).toEqual({
      'a|2026-09-01': 'X',
      'a|2026-09-02': 'L',
      'a|2026-09-05': 'X',
      'a|2026-09-07': 'P',
    })
    expect(presence.get('a|2026-09-01')).toMatchObject({ first: '2026-09-01T01:00:00Z', last: '2026-09-01T10:30:00Z', count: 2 })
  })
})

describe('groupCheckins — cờ thiết bị + điểm danh ngoài (v0.37–0.38)', () => {
  it('gom tên NV dùng chung máy, thiết bị mới và lý do điểm danh ngoài chờ duyệt', () => {
    const p = groupCheckins([
      { employee_id: 'a', ngay: '2026-10-22', checked_at: '2026-10-22T01:00:00Z', kind: 'in', is_valid: true,
        flags: ['shared_device'], shared_with: ['Nguyễn B'] },
      { employee_id: 'a', ngay: '2026-10-22', checked_at: '2026-10-22T10:00:00Z', kind: 'out', is_valid: false,
        flags: ['new_device', 'shared_device'], shared_with: ['Nguyễn B', 'Trần C'],
        remote: true, remote_reason: 'di_hop', review_status: 'pending' },
      { employee_id: 'a', ngay: '2026-10-22', checked_at: '2026-10-22T11:00:00Z', kind: 'out', is_valid: true,
        remote: true, remote_reason: 'cong_tac', review_status: 'approved' },
    ]).get('a|2026-10-22')!
    expect(p.sharedWith).toEqual(['Nguyễn B', 'Trần C'])
    expect(p.newDevice).toBe(true)
    expect(p.remotePending).toEqual(['Đi họp'])
    expect(p.valid).toBe(true)
  })
})
