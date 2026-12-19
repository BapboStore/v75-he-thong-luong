import { describe, expect, it } from 'vitest'
import { buildReport, buildReportHtml, khoiNhanSu, reportWarnings } from './payrollReports'
import type { SalaryRecord } from './types'

const rec = (p: Partial<SalaryRecord>): SalaryRecord => ({
  employee_id: p.ho_ten, department_id: 'd1', month_year: '2026-11', cccd: '001', ngach_code: '01.003',
  so_tai_khoan: '111', ten_ngan_hang: 'VCB', status: 'approved', thuc_linh: 0, raw_data: null, ...p,
} as SalaryRecord)

const recs = [
  rec({ ho_ten: 'Bình', thuc_linh: 10_000_000, tong_chiu_thue: 12_000_000, thue_tncn: 50_000, raw_data: { giam_tru_tong: 15_500_000, thu_nhap_tinh_thue: 1_000_000 } }),
  rec({ ho_ten: 'An', thuc_linh: 5_000_000, department_id: 'd2', so_tai_khoan: '222' }),
  rec({ ho_ten: 'Cường', ngach_code: '235', thuc_linh: 7_000_000, so_tai_khoan: '333' }),
  rec({ ho_ten: 'Huỷ', thuc_linh: 99_000_000, status: 'cancelled' }),
]
const dept = (id: string) => ({ d1: 'Phòng A', d2: 'Phòng B' }[id] ?? '')

describe('payrollReports', () => {
  it('phân khối theo ngạch', () => {
    expect(khoiNhanSu('235')).toBe('lao_dong')
    expect(khoiNhanSu('01.003')).toBe('vien_chuc')
  })

  it('tách hai khối, bỏ bản huỷ, tổng khớp ở cả ba báo cáo', () => {
    for (const kind of ['ngan_hang', 'tong_hop'] as const) {
      const t = buildReport(kind, recs, dept)
      expect(t.map(x => [x.khoi, x.amount])).toEqual([['vien_chuc', 15_000_000], ['lao_dong', 7_000_000]])
    }
    expect(buildReport('thue', recs, dept)[0].amount).toBe(50_000)
  })

  it('bảng thuế lấy giảm trừ và thu nhập tính thuế đã lưu', () => {
    const binh = buildReport('thue', recs, dept)[0].rows.find(r => r[1] === 'Bình')!
    expect(binh.slice(4)).toEqual([12_000_000, 0, 15_500_000, 1_000_000, 50_000])
  })

  it('tổng hợp: mỗi đơn vị một dòng, đếm đúng số người', () => {
    const t = buildReport('tong_hop', recs, dept)[0]
    expect(t.rows.map(r => [r[1], r[2]])).toEqual([['Phòng A', 1], ['Phòng B', 1]])
    expect(t.total[2]).toBe(2)
  })

  it('mọi dòng và dòng tổng đủ số cột, độ rộng cộng 100%', () => {
    for (const kind of ['cong', 'luong', 'ngan_hang', 'thue', 'tong_hop'] as const) {
      for (const t of buildReport(kind, recs, dept)) {
        for (const r of [...t.rows, t.total]) expect(r).toHaveLength(t.columns.length)
        expect(t.columns.reduce((s, c) => s + c.width, 0)).toBe(100)
      }
    }
  })

  it('tổng hợp công và bảng lương: mỗi đơn vị một bảng, hai khối không chung bảng', () => {
    const att = (khoi: string, cong_tg: number) => ({ attendance: { khoi, cong_tg } })
    const rs = [
      rec({ ho_ten: 'A', thuc_linh: 5, raw_data: att('office', 20) }),
      rec({ ho_ten: 'B', thuc_linh: 6, raw_data: att('office', 19.5) }),
      rec({ ho_ten: 'C', thuc_linh: 7, ngach_code: '235', raw_data: att('office', 18) }),
      rec({ ho_ten: 'D', thuc_linh: 8, department_id: 'd2', raw_data: att('technician', 17) }),
    ]
    const cong = buildReport('cong', rs, dept)
    expect(cong.map(t => [t.khoi, t.unit, t.total[2]])).toEqual([['vien_chuc', 'Phòng A', 39.5], ['vien_chuc', 'Phòng B', 17], ['lao_dong', 'Phòng A', 18]])
    expect(buildReport('luong', rs, dept).map(t => t.amount)).toEqual([11, 8, 7])
    expect(buildReportHtml('cong', cong, '2026-11', false)).toContain('39,5')
  })

  it('cảnh báo thiếu / trùng tài khoản và bản chưa duyệt', () => {
    const w = reportWarnings('ngan_hang', [
      rec({ ho_ten: 'X', thuc_linh: 1, so_tai_khoan: '' }), rec({ ho_ten: 'Y', thuc_linh: 1, status: 'draft' }), rec({ ho_ten: 'Z', thuc_linh: 1, so_tai_khoan: '1 11' }),
    ]).join('\n')
    expect(w).toContain('1 bảng lương chưa duyệt')
    expect(w).toContain('Chưa có số tài khoản: X.')
    expect(w).toContain('Trùng số tài khoản: Y, Z.')
    expect(reportWarnings('thue', recs)).toEqual([])
  })

  it('bản in ghi rõ khối, trạng thái nháp và thoát ký tự HTML', () => {
    const html = buildReportHtml('ngan_hang', buildReport('ngan_hang', [rec({ ho_ten: '<b>X</b>', thuc_linh: 1 })], dept), '2026-11', true)
    expect(html).toContain('Khối viên chức')
    expect(html).toContain('BẢN NHÁP')
    expect(html).not.toContain('<b>X</b>')
  })
})
