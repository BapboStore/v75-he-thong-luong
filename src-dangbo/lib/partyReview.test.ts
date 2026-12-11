import { describe, expect, it } from 'vitest'
import {
  TRACK_COLOR, TRACK_ORDER, completionRate, kpiFromTracking, periodRange, validateDocument,
  validateDocumentFile, watermarkText, type DocumentInput,
} from './partyReview'

describe('KPI', () => {
  it('đếm theo trạng thái', () => {
    const k = kpiFromTracking([{ status: 'approved' }, { status: 'pending' }, { status: 'not_submitted' }, { status: 'not_submitted' }], 5)
    expect(k).toEqual({ members: 5, required: 4, approved: 1, pending: 1, revision_needed: 0, not_submitted: 2 })
  })
  it('tỷ lệ hoàn thành', () => {
    expect(completionRate(1, 3)).toBe(33.3)
    expect(completionRate(0, 0)).toBeNull()
    expect(completionRate(3, 3)).toBe(100)
  })
  it('màu trạng thái đủ và cố định thứ tự', () => {
    expect(TRACK_ORDER).toEqual(['approved', 'pending', 'revision_needed', 'not_submitted'])
    for (const s of TRACK_ORDER) expect(TRACK_COLOR[s]).toMatch(/^#[0-9a-f]{6}$/)
  })
})

describe('kỳ báo cáo', () => {
  const d = new Date(2026, 10, 23) // 23/11/2026
  it('tháng/quý/năm', () => {
    expect(periodRange('month', d)).toEqual({ from: '2026-11-01', to: '2026-11-30', label: 'Tháng 11/2026' })
    expect(periodRange('quarter', d)).toEqual({ from: '2026-10-01', to: '2026-12-31', label: 'Quý IV/2026' })
    expect(periodRange('year', d)).toEqual({ from: '2026-01-01', to: '2026-12-31', label: 'Năm 2026' })
    expect(periodRange('month', new Date(2028, 1, 10)).to).toBe('2028-02-29')
  })
})

describe('watermark', () => {
  it('ghi người xem + mã ĐV', () => {
    const at = new Date(2026, 10, 23, 9, 5)
    expect(watermarkText('Nguyễn Văn A', 'TEST-01', at)).toMatch(/^Nguyễn Văn A · Mã ĐV TEST-01 · /)
    expect(watermarkText('  ', null, at)).toMatch(/^Người xem · Không có mã ĐV/)
  })
})

describe('văn bản', () => {
  const base: DocumentInput = {
    doc_type: 'nghi_quyet', doc_number: '01-NQ/ĐU', title: 'Nghị quyết', summary: '', issued_date: null,
    signer: '', target_all: true, target_branch_ids: [], status: 'published',
  }
  it('file chỉ PDF/DOCX ≤ 20MB', () => {
    expect(validateDocumentFile({ name: 'nq.pdf', size: 100 })).toBeNull()
    expect(validateDocumentFile({ name: 'nq.png', size: 100 })).toMatch(/PDF hoặc DOCX/)
    expect(validateDocumentFile({ name: 'nq.docx', size: 21 * 1024 * 1024 })).toMatch(/20 MB/)
  })
  it('kiểm tra khi ban hành', () => {
    expect(validateDocument(base, true, false)).toMatch(/Bí mật Nhà nước/)
    expect(validateDocument(base, false, true)).toMatch(/đính kèm/)
    expect(validateDocument({ ...base, status: 'draft' }, false, true)).toBeNull()
    expect(validateDocument({ ...base, target_all: false }, true, true)).toMatch(/chi bộ nhận/)
    expect(validateDocument(base, true, true)).toBeNull()
  })
})
