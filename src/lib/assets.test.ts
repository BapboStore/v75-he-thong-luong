import { describe, expect, it } from 'vitest'
import { dueItems, hasRole, num, numText, parseQr, variances, type Asset, type AssetAccess, type Category, type InvRow } from './assets'
import { ASSET_HEADERS, parseAssetRow } from './assetImport'
import { buildReportHtml, inventoryMinutes } from './assetReports'

const acc = (p: Partial<AssetAccess>): AssetAccess => ({ is_admin: false, roles: [], is_member: false, is_holder: false, ...p })
const row = (p: Partial<InvRow>) => ({ unit_code: 'KHDV', code: 'X-1', name: 'Xe', kind: 'tscd_hh', uom: 'Cái', quantity: 1, original_cost: 100, accum: 40, is_added: false, result: 'tot', counted_qty: 1, origin: 'so_cu', ...p }) as InvRow

describe('mã QR', () => {
  it('nhận URL tem và mã gõ tay, từ chối QR lạ', () => {
    expect(parseQr('https://v75.io.vn/ts/ab12cd34ef56')).toBe('ab12cd34ef56')
    expect(parseQr(' XLT-0001 ')).toBe('XLT-0001')
    expect(parseQr('https://example.com/abc')).toBeNull()
    expect(parseQr('WIFI:S:abc;;')).toBeNull()
  })
})
describe('số nhập tay', () => {
  it('phân biệt dấu nghìn và thập phân', () => {
    expect(num('1.250.000.000')).toBe(1_250_000_000)
    expect(num('6,67')).toBe(6.67)
    expect(num('6.67')).toBe(6.67)
    expect(num('')).toBeNull()
    expect(num('abc')).toBeNaN()
    for (const v of [6.667, 11.111, 1250000000, 8]) expect(num(numText(v))).toBe(v)
  })
})
describe('quyền', () => {
  it('admin là quản trị tài sản nhưng không có vai trò ký', () => {
    const a = acc({ is_admin: true })
    expect(hasRole(a, 'quan_tri')).toBe(true)
    expect(hasRole(a, 'bgd')).toBe(false)
    expect(hasRole(a, 'truong_phong', 'KHDV')).toBe(false)
    expect(hasRole(acc({ roles: [{ role: 'truong_phong', unit_code: 'KHDV' }] }), 'truong_phong', 'KTDV')).toBe(false)
  })
})
describe('cảnh báo hạn', () => {
  it('xếp mức 7/15/30 ngày, bỏ qua tài sản đã giảm', () => {
    const a = { id: '1', status: 'dang_dung', dk_expiry: '2026-12-10', tnds_expiry: '2026-12-18', vc_expiry: '2026-12-26', next_service_date: '2027-01-10' } as Asset
    expect(dueItems([a], '2026-12-11').map(d => [d.days, d.level])).toEqual([[-1, 'expired'], [7, 'urgent'], [15, 'soon'], [30, 'warn']])
    expect(dueItems([{ ...a, status: 'da_giam' }], '2026-12-11')).toEqual([])
  })
})
describe('chênh lệch kiểm kê', () => {
  it('thiếu, thừa, sai vị trí', () => {
    expect(variances(row({}))).toEqual([])
    expect(variances(row({ result: 'khong_thay', counted_qty: 0 }))).toEqual(['Thiếu'])
    expect(variances(row({ quantity: 10, counted_qty: 8 }))).toEqual(['Thiếu 2 Cái'])
    expect(variances(row({ is_added: true, origin: 'thua_kiem_ke', result: null, counted_qty: null }))).toEqual(['Thừa'])
    expect(variances(row({ result: 'sai_vi_tri' }))).toEqual(['Sai vị trí'])
  })
})
describe('nhập Excel', () => {
  const cats = new Map([['XLT', { id: 'c1', code: 'XLT', is_vehicle: true, kind: 'tscd_hh', life_years: 15 } as Category]])
  const cells = (o: Partial<Record<(typeof ASSET_HEADERS)[number], unknown>>) => ASSET_HEADERS.map(h => o[h] ?? null)
  it('dòng xe hợp lệ', () => {
    const r = parseAssetRow(cells({ 'Tên tài sản (*)': 'Xe A', 'Mã loại (*)': 'xlt', 'Phòng': 'KH-ĐV', 'Nguyên giá (*)': '1.200.000.000', 'Hao mòn luỹ kế': 80000000, 'Tính đến 31/12 năm': 2025, 'Biển số': '29A-123.45', 'Hạn đăng kiểm': '05/03/2027', 'Số năm sử dụng': 9 }), 2, cats)
    expect(r.errors).toEqual([])
    expect(r.payload).toMatchObject({ unit_code: 'KHDV', original_cost: 1_200_000_000, opening_accum: 80_000_000, dep_mode: 'hao_mon', rate_percent: 11.111, vehicle: { plate_number: '29A-123.45', dk_expiry: '2027-03-05' } })
  })
  it('báo lỗi: thiếu biển số, loại lạ, thiếu năm hao mòn, ngày sai', () => {
    expect(parseAssetRow(cells({ 'Tên tài sản (*)': 'Xe', 'Mã loại (*)': 'XLT', 'Nguyên giá (*)': 1 }), 2, cats).errors.join()).toContain('biển số')
    const e = parseAssetRow(cells({ 'Tên tài sản (*)': 'Bàn', 'Mã loại (*)': 'ZZ', 'Nguyên giá (*)': 5, 'Hao mòn luỹ kế': 9, 'Ngày mua': '31-13-2020' }), 3, cats)
    expect(e.payload).toBeNull()
    expect(e.errors).toHaveLength(4)
  })
})
describe('biên bản kiểm kê', () => {
  it('cộng đúng và thoát HTML', () => {
    const d = inventoryMinutes({ code: 'KK', name: 'Đợt', status: 'doi_soat', count_date: '2026-12-31' } as never, [row({ name: '<b>x' }), row({ unit_code: 'KTDV', original_cost: 50, accum: 0 })], [], null, null)
    expect(d.total?.slice(5, 7)).toEqual([150, 110])
    const h = buildReportHtml(d)
    expect(h).toContain('&lt;b&gt;x'); expect(h).toContain('BẢN NHÁP')
  })
})
