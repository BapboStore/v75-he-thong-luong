import { describe, expect, it } from 'vitest'
import { DOC_NO_EXPIRY, DOC_TYPE_LABEL, normDeviation, planRemaining, vehicleFilePath } from './tmsFleet'
import { parseVehicleDocRow, type DocImportLookups } from './tmsImport'

describe('planRemaining', () => {
  const today = new Date(2026, 9, 24)
  it('còn km / ngày; âm = quá hạn', () => {
    expect(planRemaining({ next_due_date: '2027-01-24', next_due_km: 55000 }, 52340, today)).toEqual({ days: 92, km: 2660 })
    expect(planRemaining({ next_due_date: '2026-10-16', next_due_km: 45000 }, 50000, today)).toEqual({ days: -8, km: -5000 })
    expect(planRemaining({ next_due_date: null, next_due_km: 55000 }, null, today)).toEqual({ days: null, km: null })
  })
})

describe('normDeviation', () => {
  it('% lệch so với trung bình cùng loại', () => {
    expect(normDeviation(16.8, [14.5, 14.5])).toBe(16)
    expect(normDeviation(14, [])).toBeNull()
  })
})

describe('vehicleFilePath', () => {
  it('thư mục đầu là id xe (policy Storage kiểm), giữ đuôi file', () => {
    const p = vehicleFilePath('abc', 'dang_kiem', 'Anh Dang Kiem.JPG')
    expect(p).toMatch(/^abc\/dang_kiem\/[0-9a-f-]{36}\.jpg$/)
    expect(vehicleFilePath('abc', 'x', 'khongduoi')).toMatch(/\.bin$/)
  })
})

describe('nhập Excel giấy tờ xe', () => {
  const lk: DocImportLookups = {
    vehicles: [{ id: 'v1', code: 'XE-001', plate_number: '29A-123.45' }],
    docTypes: DOC_TYPE_LABEL as Record<string, string>,
    noExpiry: DOC_NO_EXPIRY as string[],
  }
  it('nhận biển số viết khác và tên loại giấy tờ có dấu', () => {
    const p = parseVehicleDocRow(['29a 12345', 'Đăng kiểm', 'KĐ-1', 'TT 29-10V', '10/05/2026', '09/11/2026', '340000', ''], 2, lk)
    expect(p.errors).toEqual([])
    expect(p.payload).toMatchObject({ vehicle_id: 'v1', doc_type: 'dang_kiem', expiry_date: '2026-11-09', amount: 340000 })
  })
  it('đăng ký xe không cần hạn; giấy khác thiếu hạn báo lỗi', () => {
    expect(parseVehicleDocRow(['XE-001', 'dang_ky', '029123', '', '', '', '', ''], 3, lk).errors).toEqual([])
    expect(parseVehicleDocRow(['XE-001', 'Bảo hiểm TNDS', '', '', '', '', '', ''], 4, lk).errors).toContain('Thiếu hạn')
  })
  it('xe / loại không có', () => {
    const e = parseVehicleDocRow(['30Z-999.99', 'Giấy phép bay', '', '', '', '01/01/2027', '', ''], 5, lk).errors.join('|')
    expect(e).toMatch(/Không có xe.*Loại giấy tờ/)
  })
})
