/**
 * E2 (v0.19) — Test tự động cho lõi tính lương payroll.ts.
 * Chạy: npm run test
 *
 * Trọng tâm: biểu thuế TNCN lũy tiến (TT 111/2013) + computePayroll các
 * kịch bản chính (hành chính, lái xe, trần ăn trưa, giảm trừ phụ thuộc,
 * override khoán điện thoại).
 */
import { describe, expect, it } from 'vitest'
import { computePayroll, thueTNCN, type ComputePayrollInput } from './payroll'
import type { AttendanceOffice, EmployeeFull, SalaryConfig } from './types'

// ─── Fixtures ────────────────────────────────────────────────────────────────

const CONFIG: SalaryConfig = {
  id: 'cfg-1',
  effective_date: '2026-01-01',
  luong_co_so: 2_340_000,
  tien_an_trua_max: 730_000,
  giam_tru_ban_than: 11_000_000,
  giam_tru_phu_thuoc: 4_400_000,
  ty_le_bh_nld: 10.5,
  ty_le_bh_dv: 21.5,
  ty_le_cong_doan_phi: 1,
  so_ngay_cong_chuan: 22,
  he_so_lam_dem: 1.3,
  don_gia_km_lai_xe: 1_000,
  don_gia_an_trua_ngay: 30_000,
  note: null,
  created_by: null,
  created_at: '2026-01-01T00:00:00Z',
}

function makeEmployee(over: Partial<EmployeeFull> = {}): EmployeeFull {
  return {
    id: 'emp-1',
    cccd: '001199000001',
    ho_ten: 'Nguyễn Văn Test',
    department_id: 'dept-1',
    chuc_vu: 'Nhân viên',
    ngach_code: 'CV',
    bac: 3,
    status: 'dang_lam_viec',
    ngay_sinh: null,
    gioi_tinh: null,
    dia_chi: null,
    so_dien_thoai: null,
    email: null,
    ngay_huong_bac: null,
    tnvk_percent: 0,
    he_so_pccv: 0.2,
    he_so_pctn: 0,
    so_nguoi_phu_thuoc: 0,
    khoan_dien_thoai: 200_000,
    khoan_cong_tac_phi: 0,
    phep_nam_dinh_muc: 12,
    so_tai_khoan: null,
    ten_ngan_hang: null,
    ngay_vao_lam: null,
    ngay_thay_doi_status: null,
    ghi_chu: null,
    ...over,
  }
}

function makeOfficeAttendance(over: Partial<AttendanceOffice> = {}): AttendanceOffice {
  return {
    id: 'att-1',
    employee_id: 'emp-1',
    department_id: 'dept-1',
    month_year: '2026-06',
    cong_tg: 22,
    cong_t7cn: 0,
    ngoai_gio: 0,
    cong_vd: 0,
    le_tet_hoc_phep: 0,
    le_tet_di_lam: 0,
    status: 'locked',
    ghi_chu: null,
    ...over,
  }
}

function baseInput(over: Partial<ComputePayrollInput> = {}): ComputePayrollInput {
  return {
    employee: makeEmployee(),
    department: null,
    config: CONFIG,
    attendance: makeOfficeAttendance(),
    khoi: 'office',
    monthYear: '2026-06',
    he_so_bac: 2.34,
    ...over,
  }
}

// ─── Thuế TNCN lũy tiến (TT 111/2013) ───────────────────────────────────────

describe('thueTNCN — biểu lũy tiến từng phần', () => {
  it('thu nhập ≤ 0 → thuế 0', () => {
    expect(thueTNCN(0)).toBe(0)
    expect(thueTNCN(-1_000_000)).toBe(0)
  })

  it('các mốc trên biểu thuế', () => {
    expect(thueTNCN(5_000_000)).toBe(250_000)          // 5%
    expect(thueTNCN(10_000_000)).toBe(750_000)         // 10% − 250k
    expect(thueTNCN(18_000_000)).toBe(1_950_000)       // 15% − 750k
    expect(thueTNCN(32_000_000)).toBe(4_750_000)       // 20% − 1,65tr
    expect(thueTNCN(52_000_000)).toBe(9_750_000)       // 25% − 3,25tr
    expect(thueTNCN(80_000_000)).toBe(18_150_000)      // 30% − 5,85tr
    expect(thueTNCN(100_000_000)).toBe(25_150_000)     // 35% − 9,85tr
  })

  it('biểu thuế liên tục tại mọi điểm gãy (không nhảy bậc)', () => {
    for (const edge of [5, 10, 18, 32, 52, 80].map(x => x * 1_000_000)) {
      const below = thueTNCN(edge)
      const above = thueTNCN(edge + 1)
      // chênh lệch tại điểm gãy chỉ do 1 đồng thu nhập tăng thêm (< 0.35đ + sai số)
      expect(Math.abs(above - below)).toBeLessThan(1)
    }
  })
})

// ─── computePayroll — khối hành chính ───────────────────────────────────────

describe('computePayroll — hành chính, đủ công chuẩn', () => {
  const rec = computePayroll(baseInput())

  it('lương cơ bản và phụ cấp', () => {
    // LCB tháng = 2.34tr × 2.34 = 5.475.600; LCB ngày = /22
    expect(rec.lcb_ngay).toBe(Math.round(5_475_600 / 22))
    // PCCV = 2.34tr × 0.2 = 468.000
    expect(rec.tien_pccv_pctn).toBe(468_000)
    // 22 công thường → tiền công = LCB tháng
    expect(rec.tien_luong_ct).toBe(5_475_600)
    expect(rec.tong_chiu_thue).toBe(5_943_600)
  })

  it('khoản không chịu thuế: ăn trưa + khoán điện thoại từ hồ sơ', () => {
    expect(rec.an_trua).toBe(660_000)     // 22 ngày × 30k, dưới trần 730k
    expect(rec.dien_thoai).toBe(200_000)  // lấy theo khoán trong hồ sơ NV
    expect(rec.cong_tac_phi).toBe(0)
    expect(rec.tong_khong_ct).toBe(860_000)
  })

  it('bảo hiểm + công đoàn trích trên (LCB + PCCV + PCTN)', () => {
    expect(rec.co_so_trich).toBe(5_943_600)
    expect(rec.trich_nld).toBe(Math.round(5_943_600 * 0.105))
    expect(rec.cdp).toBe(Math.round(5_943_600 * 0.01))
  })

  it('thu nhập dưới giảm trừ bản thân → thuế 0, thực lĩnh đúng công thức', () => {
    expect(rec.thue_tncn).toBe(0)
    const expected = rec.tong_chiu_thue + rec.tong_khong_ct - rec.trich_nld - rec.cdp
    expect(rec.thuc_linh).toBe(expected)
  })
})

describe('computePayroll — các kịch bản biên', () => {
  it('thưởng lớn → phát sinh thuế TNCN đúng bậc', () => {
    const rec = computePayroll(baseInput({ adj: { thuong: 20_000_000 } }))
    expect(rec.tong_chiu_thue).toBe(25_943_600)
    const tinhThue = 25_943_600 - rec.trich_nld - rec.cdp - 11_000_000
    expect(rec.thue_tncn).toBe(Math.round(thueTNCN(tinhThue)))
    expect(rec.thue_tncn).toBeGreaterThan(0)
  })

  it('ăn trưa chạm trần tien_an_trua_max', () => {
    const rec = computePayroll(baseInput({
      attendance: makeOfficeAttendance({ cong_tg: 30 }), // 30×30k = 900k > trần 730k
    }))
    expect(rec.an_trua).toBe(730_000)
  })

  it('giảm trừ phụ thuộc: 2 người → thu nhập tính thuế giảm đúng 8,8tr', () => {
    const adj = { thuong: 20_000_000 }
    const noDep = computePayroll(baseInput({ adj }))
    const twoDep = computePayroll(baseInput({ adj, employee: makeEmployee({ so_nguoi_phu_thuoc: 2 }) }))
    expect(twoDep.thue_tncn).toBeLessThan(noDep.thue_tncn)
    // Thu nhập tính thuế của cả 2 chỉ khác nhau 8,8tr (2 × 4,4tr) —
    // thuế chênh lệch phải khớp biểu lũy tiến (có thể vắt qua 2 bậc thuế).
    const tinhThue = noDep.tong_chiu_thue - noDep.trich_nld - noDep.cdp - 11_000_000
    expect(noDep.thue_tncn - twoDep.thue_tncn)
      .toBe(Math.round(thueTNCN(tinhThue)) - Math.round(thueTNCN(tinhThue - 8_800_000)))
  })

  it('điều chỉnh dien_thoai = 0 sẽ ĐÈ mức khoán trong hồ sơ', () => {
    const rec = computePayroll(baseInput({ adj: { dien_thoai: 0 } }))
    expect(rec.dien_thoai).toBe(0)
  })

  it('lái xe: tiền KM = so_km × đơn giá, tính vào chịu thuế', () => {
    const base = computePayroll(baseInput({
      khoi: 'driver',
      attendance: null,
      adj: {},
    }))
    // Không chấm công → chỉ có PCCV; giờ thêm 100 km
    const withKm = computePayroll(baseInput({
      khoi: 'driver',
      attendance: {
        id: 'att-d', employee_id: 'emp-1', department_id: 'dept-1', month_year: '2026-06',
        source: 'admin_luong', s600: 0, xe_4_7: 0, xe_16_29: 0, cong_mia: 0, nhan_cong: 0,
        cong_cho: 0, so_km: 100, cong_t7cn: 0, ngoai_gio: 0, le_tet_di_lam: 0,
        le_tet_hoc_phep: 0, status: 'locked', is_matched: true, ghi_chu: null,
      },
    }))
    expect(withKm.tien_luong_ct - base.tien_luong_ct).toBe(100 * 1_000)
  })

  it('T7/CN hệ số 200%', () => {
    const base = computePayroll(baseInput({ attendance: makeOfficeAttendance({ cong_tg: 0 }) }))
    const rec = computePayroll(baseInput({
      attendance: makeOfficeAttendance({ cong_tg: 0, cong_t7cn: 2 }),
    }))
    const lcbNgay = 5_475_600 / 22
    expect(rec.tien_luong_ct - base.tien_luong_ct).toBe(Math.round(lcbNgay * 2 * 2.0))
  })
})
