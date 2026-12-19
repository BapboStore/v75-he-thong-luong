import { describe, expect, it } from 'vitest'
import { summarizeMonth } from './attendanceRules'
import type { DailyCell } from './dailyAttendance'
import { computePayroll, type Khoi } from './payroll'
import { computePayrollForMonth, thueTNCN5Bac, tyLeThuongK } from './payroll202611'
import { quyRaCong } from './attendancePrint'

const config = {
  luong_co_so: 2_530_000, muc_luong_hd235: 5_500_000, tien_an_trua_max: 770_000, don_gia_an_trua_ngay: 35_000,
  don_gia_km_lai_xe: 1_500, giam_tru_ban_than: 15_500_000, giam_tru_phu_thuoc: 6_200_000,
  ty_le_bh_nld: 10.5, ty_le_bh_dv: 21.5, ty_le_cong_doan_phi: 0.5, so_ngay_cong_chuan: 22, he_so_lam_dem: 1.3,
} as never
const emp = (ngach_code: string, extra = {}) => ({ id: 'e', ho_ten: 'NV mẫu', ngach_code, ...extra }) as never
const pay = (khoi: Khoi, ngach: string, he_so_bac: number, attendance: object) =>
  computePayrollForMonth({ employee: emp(ngach), department: null, config, khoi, monthYear: '2026-11', he_so_bac, attendance, adj: {} })

describe('công thức lương từ 11/2026', () => {
  it('văn phòng: phép hưởng lương nhưng không tính ăn trưa', () => {
    const r = pay('office', '01.003', 4, { cong_tg: 21, le_tet_hoc_phep: 1, phep: 1 })
    expect([r.tong_chiu_thue, r.an_trua, r.trich_nld, r.cdp, r.thuc_linh]).toEqual([10_120_000, 735_000, 1_062_600, 50_600, 9_741_800])
  })
  it('lái xe: thưởng công K từ công thứ 13 (PA 03)', () => {
    const r = pay('driver', '235', 1, { xe_4_7: 22, k47_vuot: 10 })
    expect([r.tong_chiu_thue, r.an_trua, r.trich_nld, r.thuc_linh]).toEqual([8_800_000, 770_000, 577_500, 8_965_000])
  })
  it('lái xe nghỉ cả tháng: không trích BH, đoàn phí, thực lĩnh không âm', () => {
    expect(pay('driver', '235', 1, {}).thuc_linh).toBe(0)
  })
  it('bảo vệ: ca đêm thêm 30%; dưới 14 công không đóng BH', () => {
    expect(pay('security', '235', 1, { cong_ngay: 10, cong_dem: 5 }).thuc_linh).toBe(4_045_000)
    const r = pay('security', '235', 1, { cong_ngay: 13 })
    expect([r.trich_nld, r.cdp, r.thuc_linh]).toEqual([0, 27_500, 3_677_500])
  })
  it('lễ đi làm trả thêm 200% ở trạm, 300% ở khối khác', () => {
    expect(pay('technician', '235', 1, { le_tet_di_lam: 1 }).tien_luong_kct).toBe(500_000)
    expect(pay('security', '235', 1, { le_tet_di_lam: 1 }).tien_luong_kct).toBe(750_000)
  })
  it('mốc thưởng và biểu thuế', () => {
    expect([12, 13, 16, 21].map(tyLeThuongK)).toEqual([0, 0.5, 0.8, 1])
    expect([0, 10e6, 30e6, 60e6, 100e6, 110e6].map(thueTNCN5Bac)).toEqual([0, 0.5e6, 2.5e6, 8.5e6, 20.5e6, 24e6])
  })
  it('tháng trước 11/2026 giữ nguyên công thức cũ', () => {
    const input = { employee: emp('01.003'), department: null, config, khoi: 'office' as const, monthYear: '2026-10', he_so_bac: 4, attendance: { cong_tg: 22 } as never, adj: {} }
    expect(computePayrollForMonth(input)).toEqual(computePayroll(input))
  })
})

describe('tổng hợp công từ 11/2026', () => {
  const c = (d: number, ky_hieu: string): DailyCell => ({ ngay: `2026-11-${String(d).padStart(2, '0')}`, ky_hieu, ngoai_gio: 0, so_km: 0 }) as DailyCell
  const hol = new Map([['2026-11-24', 'Lễ']])
  it('lễ đi làm: văn phòng vẫn hưởng 100% ngày lễ; T7/CN tách riêng', () => {
    expect(summarizeMonth('office', '2026-11', [c(1, 'X'), c(2, 'X'), c(3, 'P'), c(24, 'X')], hol))
      .toMatchObject({ cong_tg: 1, cong_t7cn: 1, le_tet_hoc_phep: 2, phep: 1, le_tet_di_lam: 1 })
  })
  it('bảo vệ đi ca không tách T7/CN; không đi ca thì tách', () => {
    expect(summarizeMonth('security', '2026-11', [c(1, 'X'), c(2, 'xĐ')], hol)).toMatchObject({ cong_ngay: 2, cong_dem: 1, cong_t7cn: 0 })
    expect(summarizeMonth('security', '2026-11', [c(1, 'X'), c(2, 'X')], hol)).toMatchObject({ cong_ngay: 1, cong_t7cn: 1 })
  })
  it('lái xe: chỉ công K từ thứ 13 vào cột thưởng', () => {
    const cells = Array.from({ length: 15 }, (_, i) => c(i + 1, i === 14 ? '16' : '47'))
    expect(summarizeMonth('driver', '2026-11', cells, hol)).toMatchObject({ xe_4_7: 14, xe_16_29: 1, k47_vuot: 2, k1629_vuot: 1 })
  })
  it('bản in: xĐ tính cả công ngày và ca đêm', () => {
    expect(quyRaCong(['xĐ', 'Đ', 'X', 'NB'])).toEqual({ tg: 2, dem: 2, bhxh: 0 })
  })
})
