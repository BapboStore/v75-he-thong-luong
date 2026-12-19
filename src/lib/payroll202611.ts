/**
 * Công thức lương áp dụng từ 11/2026 — theo bảng lương T11-2026 trong Luong2026
 * (khối lao động và lái xe: Phương án 03/PA-TCHC). Tháng cũ hơn vẫn dùng
 * computePayroll ở payroll.ts. Làm tròn từng khoản giống Sheet.
 */
import { NGACH_HD235, computePayroll, type ComputePayrollInput, type Khoi, type PayrollAdjustments, type PayrollRecord } from '@/lib/payroll'
import { fieldsFor, isRules202611 } from '@/lib/attendanceRules'

export interface PayrollAdjustments2 extends PayrollAdjustments {
  /** Lượt hỗ trợ nhiệm vụ (bảo vệ) / trực kỹ thuật (trạm) — nhập tay hằng tháng. */
  ho_tro?: number
}

/** Tiền 1 công VĐ của viên chức. */
export const DON_GIA_CONG_VD = 270_000
/** Số công ngày + đêm tối thiểu để bảo vệ đóng BH trong tháng. */
export const CONG_TOI_THIEU_DONG_BH = 14
const HS_LAI_XE = { xe_4_7: 1.1, xe_16_29: 1.2, s600: 2, nhan_cong: 1.2, cong_cho: 1, cong_mia: 1, cong_bv: 1, cong_tg: 1 } as const

/** Mức thưởng công K vượt 12 theo tổng công K trong tháng. */
export const tyLeThuongK = (tongK: number) => (tongK >= 21 ? 1 : tongK >= 16 ? 0.8 : tongK >= 13 ? 0.5 : 0)

/** Thuế TNCN biểu 5 bậc: 10 / 30 / 60 / 100 triệu — 5, 10, 20, 30, 35%. */
export function thueTNCN5Bac(x: number): number {
  if (x <= 0) return 0
  if (x <= 10e6) return x * 0.05
  if (x <= 30e6) return 0.5e6 + (x - 10e6) * 0.1
  if (x <= 60e6) return 2.5e6 + (x - 30e6) * 0.2
  if (x <= 100e6) return 8.5e6 + (x - 60e6) * 0.3
  return 20.5e6 + (x - 100e6) * 0.35
}

const N = (v: unknown) => Number(v ?? 0) || 0
// Chống sai số nhị phân trước khi cắt/làm tròn (vd 1615152.0000000002)
const clean = (x: number) => Math.round(x * 1e4) / 1e4
const int = (x: number) => Math.floor(clean(x))
const round = (x: number) => Math.round(clean(x))

type Input = Omit<ComputePayrollInput, 'adj' | 'attendance'> & { attendance: object | null; adj?: PayrollAdjustments2 }

/** Cổng tính lương duy nhất: tự chọn công thức theo tháng. */
export function computePayrollForMonth(input: Input): PayrollRecord {
  return isRules202611(input.monthYear) ? compute202611(input) : computePayroll(input as ComputePayrollInput)
}

function compute202611({ employee: e, config, monthYear, khoi, he_so_bac, attendance, adj = {} }: Input): PayrollRecord {
  const row = (attendance ?? {}) as Record<string, unknown>
  const a: Record<string, number> = Object.fromEntries(fieldsFor(khoi, monthYear).map(f => [f, N(row[f])]))
  const g = (f: string) => a[f] ?? 0
  const lcs = N(config.luong_co_so)
  const ngayChuan = N(config.so_ngay_cong_chuan) || 22
  const laoDong = khoi === 'driver' || e.ngach_code === NGACH_HD235
  const muc = laoDong ? N(config.muc_luong_hd235) || lcs : lcs
  const tnvk = laoDong ? 0 : N(e.tnvk_percent) / 100
  const pccv = N(e.he_so_pccv), pctn = N(e.he_so_pctn)

  const lcbThang = muc * he_so_bac * (1 + tnvk)
  const D = lcbThang / ngayChuan
  const ngoaiGio = g('ngoai_gio') / 8
  const leHocPhep = g('le_tet_hoc_phep')
  const leHoc = Math.max(0, leHocPhep - g('phep'))
  const congTG = g('cong_tg') + g('cong_ngay')
  const hoTro = N(adj.ho_tro)

  let luongCt: number, kct: number, phuCap = 0, congAn: number, thuongK = 0
  if (khoi === 'driver') {
    const cong = Object.entries(HS_LAI_XE).reduce((s, [f, hs]) => s + g(f) * hs, 0)
    thuongK = D * tyLeThuongK(g('xe_4_7') + g('xe_16_29')) * (g('k47_vuot') * HS_LAI_XE.xe_4_7 + g('k1629_vuot') * HS_LAI_XE.xe_16_29)
    luongCt = D * (cong + leHocPhep + ngoaiGio) + g('so_km') * N(config.don_gia_km_lai_xe) + thuongK
    kct = D * (ngoaiGio * 0.5 + g('le_tet_di_lam') * 3)
    congAn = Object.keys(HS_LAI_XE).reduce((s, f) => s + (f === 'cong_mia' ? 0 : g(f)), 0) + leHoc
  } else {
    // Trạm trả thêm 200% ngày lễ đi làm, các khối khác 300%
    const hsLe = khoi === 'technician' ? 2 : 3
    kct = D * (g('cong_t7cn') + g('le_tet_di_lam') * hsLe + ngoaiGio * 0.5 + g('cong_dem') * (N(config.he_so_lam_dem || 1.3) - 1))
    luongCt = D * (congTG + g('cong_t7cn') + g('cong_dem') + leHocPhep + ngoaiGio)
    congAn = congTG + g('cong_t7cn') + g('cong_dem') + g('cong_vd')
    if (laoDong) {
      luongCt += D * g('cong_vd') + (hoTro * muc) / ngayChuan
      phuCap = (pccv + pctn) * lcbThang
      if (khoi !== 'technician') congAn += leHoc
    } else {
      luongCt += DON_GIA_CONG_VD * g('cong_vd')
      phuCap = (pccv + pctn) * lcs
    }
  }

  // Lao động không có công hưởng lương nào trong tháng (nghỉ cả tháng) ⇒ không trích BH, đoàn phí
  const nghiCaThang = laoDong && luongCt === 0

  const thuong = round(N(adj.thuong))
  const tienPc = round(phuCap)
  const chiuThue = (laoDong ? round : int)(luongCt + phuCap)
  const tienKct = (laoDong ? round : int)(kct + N(adj.tien_luong_kct))
  const ngayAn = adj.so_ngay_an_trua ?? congAn
  const anTrua = round(Math.min(N(config.tien_an_trua_max), ngayAn * N(config.don_gia_an_trua_ngay)))
  const xangXe = round(N(adj.xang_xe))
  const dienThoai = round(adj.dien_thoai !== undefined ? N(adj.dien_thoai) : N(e.khoan_dien_thoai))
  const congTacPhi = round(adj.cong_tac_phi !== undefined ? N(adj.cong_tac_phi) : N(e.khoan_cong_tac_phi))
  const khongCt = tienKct + anTrua + xangXe + dienThoai + congTacPhi

  // BH: viên chức gồm cả PCCV; lao động chỉ trên lương cơ bản. Bảo vệ dưới 14 công không đóng BH.
  const coSo = laoDong ? lcbThang : lcbThang + pccv * lcs
  const baoVe = laoDong && (khoi === 'security' || khoi === 'office')
  const dongBh = !nghiCaThang && !(baoVe && congTG + g('cong_dem') < CONG_TOI_THIEU_DONG_BH)
  const bhRound = laoDong ? round : int
  const bhNld = dongBh ? bhRound((coSo * N(config.ty_le_bh_nld)) / 100) : 0
  const bhDv = dongBh ? bhRound((coSo * N(config.ty_le_bh_dv)) / 100) : 0
  const cdp = nghiCaThang ? 0 : round((coSo * N(config.ty_le_cong_doan_phi)) / 100)

  const tongChiuThue = chiuThue + thuong
  const giamTru = N(config.giam_tru_ban_than) + N(config.giam_tru_phu_thuoc) * N(e.so_nguoi_phu_thuoc)
  const tinhThue = Math.max(0, tongChiuThue - bhNld - giamTru)
  const thue = int(thueTNCN5Bac(tinhThue))
  const truyThu = round(N(adj.truy_thu)), truyLinh = round(N(adj.truy_linh))

  return {
    employee_id: e.id, department_id: e.department_id ?? '', month_year: monthYear,
    cccd: e.cccd, ho_ten: e.ho_ten, chuc_vu: e.chuc_vu, ngach_code: e.ngach_code, bac: e.bac,
    he_so_bac, tnvk_percent: N(e.tnvk_percent), he_so_pccv: pccv, he_so_pctn: pctn,
    luong_co_so: muc, lcb_ngay: round(D),
    tien_pccv_pctn: tienPc, tien_luong_ct: chiuThue - tienPc, thuong, tong_chiu_thue: tongChiuThue,
    tien_luong_kct: tienKct, an_trua: anTrua, xang_xe: xangXe, dien_thoai: dienThoai, cong_tac_phi: congTacPhi, tong_khong_ct: khongCt,
    co_so_trich: round(coSo), trich_nld: bhNld, don_vi_dong: bhDv, cdp, thue_tncn: thue, truy_thu: truyThu, truy_linh: truyLinh,
    // Thưởng đã chi trước ⇒ chỉ tính thuế, không trả lại
    thuc_linh: chiuThue + khongCt - bhNld - cdp - thue + truyLinh - truyThu,
    so_tai_khoan: e.so_tai_khoan, ten_ngan_hang: e.ten_ngan_hang,
    raw_data: {
      cong_thuc: RULE_NAME, attendance: { khoi: khoi satisfies Khoi, ...a, ...(hoTro ? { ho_tro: hoTro } : {}) }, adjustments: adj,
      he_so_bac, lcb_thang: lcbThang, lcb_gio: D / 8, thuong_cong_k: round(thuongK),
      thu_nhap_chiu_thue: tongChiuThue - bhNld, thu_nhap_tinh_thue: tinhThue, giam_tru_tong: giamTru, ngay_an_trua: ngayAn,
    },
  }
}
const RULE_NAME = '2026-11'
