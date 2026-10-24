import { describe, expect, it } from 'vitest'
import {
  drivableVehicleTypes, expiryLevel, hasTmsRole, isValidPlate, nextCode, normalizePlate, tmsErrorText,
  type LicenseClass, type TmsAccess, type VehicleType,
} from './tms'
import { findLicenseClass, parseDriverLicenseRow, parseVehicleRow, type ImportLookups } from './tmsImport'

describe('biển số', () => {
  it('chuẩn hoá giống cột plate_normalized', () => {
    expect(normalizePlate('29A-123.45')).toBe('29A12345')
    expect(normalizePlate('29a 123 45')).toBe('29A12345')
  })
  it('nhận biển dân sự, từ chối sai mẫu', () => {
    expect(isValidPlate('29A-123.45')).toBe(true)
    expect(isValidPlate('30LD-123.45')).toBe(true)
    expect(isValidPlate('29A1-123.45')).toBe(true)
    expect(isValidPlate('ABC-123')).toBe(false)
    expect(isValidPlate('29-12345')).toBe(false)
  })
})

describe('expiryLevel — cảnh báo 30/15/7 ngày', () => {
  const today = new Date(2026, 9, 24) // 24/10/2026
  it('các mốc', () => {
    expect(expiryLevel(null, today)).toBe('missing')
    expect(expiryLevel('2026-10-23', today)).toBe('expired')
    expect(expiryLevel('2026-10-24', today)).toBe('urgent')
    expect(expiryLevel('2026-10-31', today)).toBe('urgent')
    expect(expiryLevel('2026-11-08', today)).toBe('soon')
    expect(expiryLevel('2026-11-23', today)).toBe('warn')
    expect(expiryLevel('2026-11-24', today)).toBe('ok')
  })
  it('theo tham số tuỳ chỉnh', () => {
    expect(expiryLevel('2026-12-10', today, [60, 30, 10])).toBe('warn')
  })
})

describe('nextCode', () => {
  it('lấy số lớn nhất + 1, giữ độ rộng', () => {
    expect(nextCode(['LX-001', 'LX-012', 'LXN-099', 'X'], 'LX-')).toBe('LX-013')
    expect(nextCode([], 'KH-', 4)).toBe('KH-0001')
    expect(nextCode(['NV-2026-007'], 'NV-2026-')).toBe('NV-2026-008')
  })
})

const cls = (id: string, code: string, regime: LicenseClass['regime'] = 'luat_2024'): LicenseClass =>
  ({ id, code, name: code, regime, max_passengers: null, description: null, sort_order: 0 })
const classes = [cls('b', 'B'), cls('d1', 'D1'), cls('d2', 'D2'), cls('d', 'D'), cls('c', 'C'),
  cls('b2c', 'B2_CU', 'truoc_2025'), cls('dc', 'D_CU', 'truoc_2025'), cls('cc', 'C_CU', 'truoc_2025')]
const vt = (id: string, seats: number, req: string): VehicleType =>
  ({ id, code: id, name: `${seats} chỗ`, seat_count: seats, required_license_class_id: req, toll_class: 1, sort_order: 0, note: null })
const types = [vt('v7', 7, 'b'), vt('v16', 16, 'd1'), vt('v29', 29, 'd2'), vt('v45', 45, 'd')]
const coverage = [
  ...['b', 'd1', 'd2'].map(c => ({ holder_class_id: 'dc', covered_class_id: c })),
  { holder_class_id: 'b2c', covered_class_id: 'b' },
]

describe('hạng bằng', () => {
  it('bằng D cũ lái tới 29 chỗ, không lái 45 chỗ', () => {
    expect(drivableVehicleTypes('dc', coverage, types).map(t => t.seat_count)).toEqual([7, 16, 29])
    expect(drivableVehicleTypes('b2c', coverage, types).map(t => t.seat_count)).toEqual([7])
    expect(drivableVehicleTypes(null, coverage, types)).toEqual([])
  })
  it('đọc hạng từ chữ trong Excel', () => {
    expect(findLicenseClass('D1', classes)?.id).toBe('d1')
    expect(findLicenseClass('D cũ', classes)?.id).toBe('dc')
    expect(findLicenseClass('d_cu', classes)?.id).toBe('dc')
    expect(findLicenseClass('B2', classes)?.id).toBe('b2c') // không có B2 mới → hiểu là bằng cũ
    expect(findLicenseClass('C', classes)?.id).toBe('c')    // C mới, không lẫn C cũ
    expect(findLicenseClass('E', classes)).toBeUndefined()
  })
})

describe('quyền TMS', () => {
  const a: TmsAccess = { isAdmin: false, isDriver: false, roles: [{ role: 'doi_xe', department_id: 'nd' }, { role: 'khkd', department_id: null }] }
  it('đội xe giới hạn theo đội; vai trò toàn TT áp mọi nơi; admin có hết', () => {
    expect(hasTmsRole(a, 'doi_xe', 'nd')).toBe(true)
    expect(hasTmsRole(a, 'doi_xe', 'nq')).toBe(false)
    expect(hasTmsRole(a, 'khkd', 'nq')).toBe(true)
    expect(hasTmsRole(a, 'bgd')).toBe(false)
    expect(hasTmsRole({ isAdmin: true, isDriver: false, roles: [] }, 'bgd')).toBe(true)
    expect(hasTmsRole(null, 'khkd')).toBe(false)
  })
})

describe('tmsErrorText', () => {
  it('đổi lỗi DB thành câu dễ hiểu', () => {
    expect(tmsErrorText({ code: '23505', message: 'duplicate key value violates unique constraint "uq_vehicles_plate"' }, 'x'))
      .toBe('Biển số này đã có trong danh mục.')
    expect(tmsErrorText({ code: '23514', message: 'violates check constraint "ck_vehicles_capacity"' }, 'x'))
      .toContain('dung tích bình')
    expect(tmsErrorText({ code: 'P0001', message: 'Chỉ Ban Giám đốc được kích hoạt bảng giá' }, 'x'))
      .toBe('Chỉ Ban Giám đốc được kích hoạt bảng giá')
  })
})

const lk: ImportLookups = {
  vehicleTypes: types.map(t => ({ ...t, code: `XE_${t.seat_count}C` })),
  teams: [{ id: 'nd', code: 'DX_NGHIADO' }],
  vendors: [{ id: 'nx1', code: 'NX-001' }],
  licenseClasses: classes,
}

describe('nhập Excel xe', () => {
  const row = (over: Record<number, unknown> = {}) => {
    const r: unknown[] = ['xe-001', '29A-123.45', 'XE_29C', 'V75', 'DX_NGHIADO', 'Hyundai', 'County', 2021, 'Trắng',
      '', '', '', 'Dầu', 100, '', '', '', '01/06/2021', '']
    for (const [k, v] of Object.entries(over)) r[Number(k)] = v
    return r
  }
  it('dòng hợp lệ → payload đúng', () => {
    const p = parseVehicleRow(row(), 2, lk)
    expect(p.errors).toEqual([])
    expect(p.payload).toMatchObject({ code: 'XE-001', vehicle_type_id: 'v29', ownership: 'v75', team_department_id: 'nd',
      vendor_id: null, fuel_type: 'dau', tank_capacity_l: 100, in_service_date: '2021-06-01' })
  })
  it('xe thuê ngoài theo mã nhà xe, không cần dung tích', () => {
    const p = parseVehicleRow(row({ 3: 'Thuê ngoài', 4: 'NX-001', 13: '' }), 3, lk)
    expect(p.errors).toEqual([])
    expect(p.payload).toMatchObject({ ownership: 'thue_ngoai', vendor_id: 'nx1', team_department_id: null })
  })
  it('báo đủ lỗi', () => {
    const p = parseVehicleRow(row({ 1: 'ABC', 2: 'XE_99C', 4: 'KHKD', 13: '' }), 4, lk)
    expect(p.payload).toBeNull()
    expect(p.errors.join('|')).toMatch(/Biển số.*Mã loại xe.*Mã đội.*dung tích bình/)
  })
})

describe('nhập Excel bằng lái', () => {
  it('chỉ cập nhật cột có giá trị', () => {
    const p = parseDriverLicenseRow(['lx-001', 'Nguyễn Văn A', 'Nghĩa Đô', '0101', 'D cũ', '01/01/2015', '01/01/2030', '', '', ''], 2, lk)
    expect(p.payload).toEqual({ code: 'LX-001', license_no: '0101', license_class_id: 'dc',
      license_issued_date: '2015-01-01', license_expiry_date: '2030-01-01' })
  })
  it('dòng trống / hạn trước ngày cấp → lỗi', () => {
    expect(parseDriverLicenseRow(['LX-002', 'B', '', '', '', '', '', '', '', ''], 3, lk).errors[0]).toContain('Dòng trống')
    expect(parseDriverLicenseRow(['LX-003', '', '', '1', 'B', '01/01/2030', '01/01/2020', '', '', ''], 4, lk).errors)
      .toContain('Ngày hết hạn phải sau ngày cấp')
  })
})
