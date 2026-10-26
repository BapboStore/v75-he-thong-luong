import { describe, expect, it } from 'vitest'
import { nextStep, nextStop, resolvePhotoRefs, type DriverOrder, type QueuedPhoto } from './tmsDriver'

const order = (over: Partial<DriverOrder> = {}): DriverOrder => ({
  id: 'o1', code: 'LDX-2026-00001', status: 'da_gan', planned_start: '2026-10-26T01:00:00Z', planned_end: '2026-10-26T10:00:00Z',
  actual_start_at: null, actual_end_at: null, pax_count: 10, my_role: 'lai_chinh', crew_status: 'active', vehicle_id: 'v1',
  plate_number: '29A-123.45', vehicle_type: 'Xe 29 chỗ', note: null, confirmation_status: 'chua_co', confirmation_due_at: null,
  title: null, head: null, co_driver: null, checklist_done: false, km_start: null, km_end: null, expense_total: 0,
  stops: [
    { id: 's1', seq: 1, type: 'don', name: 'Nội Bài', address: null, lat: null, lng: null, planned_at: null, checked_in: false },
    { id: 's2', seq: 2, type: 'tra', name: 'Bộ NG', address: null, lat: null, lng: null, planned_at: null, checked_in: false },
  ],
  ...over,
})

describe('nextStep — nút lớn của app lái xe', () => {
  it('lái chính đi đủ các bước', () => {
    expect(nextStep(order())).toBe('respond')
    expect(nextStep(order({ status: 'da_nhan' }))).toBe('checklist')
    expect(nextStep(order({ status: 'da_nhan', checklist_done: true }))).toBe('start')
    expect(nextStep(order({ status: 'dang_chay', checklist_done: true }))).toBe('checkin')
    const allIn = order({ status: 'dang_chay' }).stops.map(s => ({ ...s, checked_in: true }))
    expect(nextStep(order({ status: 'dang_chay', stops: allIn }))).toBe('end')
    expect(nextStep(order({ status: 'hoan_thanh' }))).toBe('confirm')
    expect(nextStep(order({ status: 'hoan_thanh', confirmation_status: 'cho_kiem_tra' }))).toBe('done')
  })
  it('thao tác đang chờ gửi được tính như đã làm (mất mạng vẫn đi tiếp)', () => {
    expect(nextStep(order(), ['respond'])).toBe('checklist')
    expect(nextStep(order({ status: 'da_nhan' }), ['checklist'])).toBe('start')
    expect(nextStep(order({ status: 'da_nhan', checklist_done: true }), ['start'])).toBe('checkin')
    expect(nextStep(order({ status: 'dang_chay' }), ['end'])).toBe('confirm')
    expect(nextStep(order({ status: 'dang_chay' }), ['end', 'confirm'])).toBe('done')
  })
  it('lái phụ chờ; bị thay / lệnh huỷ thì xong', () => {
    expect(nextStep(order({ my_role: 'lai_phu' }))).toBe('wait')
    expect(nextStep(order({ crew_status: 'replaced', status: 'dang_chay' }))).toBe('done')
    expect(nextStep(order({ status: 'huy' }))).toBe('done')
    expect(nextStep(order({ status: 'cho_gan' }))).toBe('wait')
  })
})

describe('nextStop', () => {
  it('bỏ qua điểm đã / đang chờ gửi check-in', () => {
    expect(nextStop(order())?.id).toBe('s1')
    expect(nextStop(order(), ['s1'])?.id).toBe('s2')
    expect(nextStop(order(), ['s1', 's2'])).toBeNull()
  })
})

describe('resolvePhotoRefs', () => {
  const p = (key: string, server_id?: string): QueuedPhoto => ({
    key, kind: 'chung_tu', blob: new Blob(), sha256: '0'.repeat(64), taken_at: '', lat: null, lng: null, client_uuid: key, server_id,
  })
  it('thay "@photo:key" (cả trong mảng) bằng id máy chủ', () => {
    expect(resolvePhotoRefs({ p_photo: '@photo:a', p_photo_ids: ['@photo:a', '@photo:b'], p_km: 5 }, [p('a', 'ID-A'), p('b', 'ID-B')]))
      .toEqual({ p_photo: 'ID-A', p_photo_ids: ['ID-A', 'ID-B'], p_km: 5 })
  })
  it('ảnh chưa ghi ⇒ lỗi (không gửi thao tác thiếu ảnh)', () => {
    expect(() => resolvePhotoRefs({ p_photo: '@photo:a' }, [p('a')])).toThrow()
  })
})
