/** Test sổ giao ca bảo vệ (v0.40). */
import { describe, expect, it } from 'vitest'
import { DEFAULT_EQUIPMENT, currentShift, guardShiftToText, guardStage } from './guardShift'

// Giờ VN = UTC+7
const at = (vnIso: string) => new Date(`${vnIso}+07:00`)

describe('currentShift', () => {
  it('chia 3 ca theo giờ VN', () => {
    expect(currentShift(at('2026-10-23T06:00:00'))).toEqual({ ngay: '2026-10-23', ca: 1 })
    expect(currentShift(at('2026-10-23T13:59:00'))).toEqual({ ngay: '2026-10-23', ca: 1 })
    expect(currentShift(at('2026-10-23T14:00:00'))).toEqual({ ngay: '2026-10-23', ca: 2 })
    expect(currentShift(at('2026-10-23T22:30:00'))).toEqual({ ngay: '2026-10-23', ca: 3 })
  })
  it('ca 3 qua nửa đêm tính theo ngày bắt đầu ca', () => {
    expect(currentShift(at('2026-10-24T02:00:00'))).toEqual({ ngay: '2026-10-23', ca: 3 })
  })
})

describe('guardStage', () => {
  it('nháp → đã giao nhận → đã duyệt', () => {
    expect(guardStage({ sign_giao_at: 'x', sign_nhan_at: null, sign_duyet_at: null })).toBe('draft')
    expect(guardStage({ sign_giao_at: 'x', sign_nhan_at: 'y', sign_duyet_at: null })).toBe('handed')
    expect(guardStage({ sign_giao_at: 'x', sign_nhan_at: 'y', sign_duyet_at: 'z' })).toBe('approved')
  })
})

describe('guardShiftToText', () => {
  it('đủ 4 phần, thiết bị đánh số, ô trống ghi (không)', () => {
    const txt = guardShiftToText({
      ngay: '2026-10-23', ca: 2, muc_tieu: 'Trụ sở 1', giao_ten: 'Nguyễn A', nhan_ten: 'Trần B',
      equipment: [DEFAULT_EQUIPMENT[0], { item: 'Đèn pin', qty: 1, status: 'hong', note: 'hết pin' }],
      an_ninh: 'Bình thường', khach_ra_vao: null, vat_tu: '', ton_dong: 'Sửa khoá cổng phụ', chi_dao: null,
      sign_giao_ten: 'Nguyễn A', sign_giao_at: '2026-10-23T14:55:00Z', sign_nhan_ten: null, sign_nhan_at: null,
      sign_duyet_ten: null, sign_duyet_at: null,
    })
    expect(txt).toContain('Ngày 23/10/2026 — Ca 2 (14:00 – 22:00) — Mục tiêu: Trụ sở 1')
    expect(txt).toContain(' 2. Đèn pin — SL 1 — Hỏng — hết pin')
    expect(txt).toContain('Khách, phương tiện ra vào:\n  (không)')
    expect(txt).toContain('Người nhận      : (chưa ký)')
    expect(txt).toMatch(/PHẦN I\.[\s\S]*PHẦN II\.[\s\S]*PHẦN III\.[\s\S]*PHẦN IV\./)
  })
})
