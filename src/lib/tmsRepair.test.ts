import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import {
  approvalLevel, compareQuotes, daysInShop, hasEnoughQuotes, itemsNeedingJustification, type ApprovalLevel,
} from './tmsRepair'

const LEVELS: ApprovalLevel[] = [{ max: 5_000_000, approver: 'bdsc_head' }, { max: null, approver: 'bgd' }]

describe('approvalLevel', () => {
  it('≤ ngưỡng 1 ⇒ Trưởng trạm, kể cả đúng bằng ngưỡng', () => {
    expect(approvalLevel(LEVELS, 0, 1_000_000)).toBe('bdsc_head')
    expect(approvalLevel(LEVELS, 0, 5_000_000)).toBe('bdsc_head')
  })
  it('tính theo tổng cộng dồn (đã duyệt + báo giá này)', () => {
    expect(approvalLevel(LEVELS, 4_500_000, 600_000)).toBe('bgd')
    expect(approvalLevel(LEVELS, 11_200_000, 650_000)).toBe('bgd')
  })
  it('chỉ định nhà cung cấp ⇒ luôn BGĐ', () => {
    expect(approvalLevel(LEVELS, 0, 100_000, true)).toBe('bgd')
  })
  it('thiếu cấu hình ⇒ BGĐ', () => {
    expect(approvalLevel([], 0, 1)).toBe('bgd')
  })
})

describe('itemsNeedingJustification', () => {
  it('cờ thay sớm / còn bảo hành / lặp lại phải giải trình ≥ 10 ký tự; cờ giá cao thì không', () => {
    expect(itemsNeedingJustification([
      { description: 'Má phanh', flags: ['thay_som'], justification: 'ngắn' },
      { description: 'Lốp', flags: ['lap_lai'], justification: 'Thủng do đinh, không vá được' },
      { description: 'Ắc quy', flags: ['gia_cao'], justification: null },
      { description: 'Curoa', flags: ['con_bao_hanh'], justification: null },
    ])).toEqual(['Má phanh', 'Curoa'])
  })
})

describe('hasEnoughQuotes', () => {
  const rule = { amount: 10_000_000, count: 2 }
  const q = (vendor: string, total: number, status = 'nhap', round = 1) =>
    ({ place: 'gara_ngoai' as const, total_amount: total, round, status: status as 'nhap', vendor_id: vendor })
  it('Trạm tự làm hoặc dưới ngưỡng: không cần so sánh', () => {
    expect(hasEnoughQuotes({ place: 'tram', total_amount: 50_000_000, round: 1 }, [], rule)).toBe(true)
    expect(hasEnoughQuotes(q('a', 9_000_000), [q('a', 9_000_000)], rule)).toBe(true)
  })
  it('gara ≥ ngưỡng cần 2 gara khác nhau trong cùng lượt', () => {
    expect(hasEnoughQuotes(q('a', 11_000_000), [q('a', 11_000_000)], rule)).toBe(false)
    expect(hasEnoughQuotes(q('a', 11_000_000), [q('a', 11_000_000), q('a', 12_000_000)], rule)).toBe(false)
    expect(hasEnoughQuotes(q('a', 11_000_000), [q('a', 11_000_000), q('b', 12_000_000)], rule)).toBe(true)
  })
  it('báo giá bị từ chối, lượt khác hoặc tổng 0 không được tính', () => {
    expect(hasEnoughQuotes(q('a', 11_000_000), [q('a', 11_000_000), q('b', 12_000_000, 'tu_choi')], rule)).toBe(false)
    expect(hasEnoughQuotes(q('a', 11_000_000), [q('a', 11_000_000), q('b', 12_000_000, 'nhap', 2)], rule)).toBe(false)
    expect(hasEnoughQuotes(q('a', 11_000_000), [q('a', 11_000_000), q('b', 0)], rule)).toBe(false)
  })
})

describe('daysInShop', () => {
  const now = new Date('2026-11-10T10:00:00Z')
  it('chưa vào xưởng ⇒ null', () => expect(daysInShop(null, null, now)).toBeNull())
  it('đang nằm xưởng tính tới hiện tại; đã ra tính tới lúc ra', () => {
    expect(daysInShop('2026-11-02T09:00:00Z', null, now)).toBe(8)
    expect(daysInShop('2026-11-02T09:00:00Z', '2026-11-04T08:00:00Z', now)).toBe(1)
  })
})

describe('compareQuotes', () => {
  it('gộp hạng mục theo phụ tùng + vị trí, mỗi báo giá một cột', () => {
    const item = (part: string | null, desc: string, pos: string | null, amount: number, flags: string[] = []) =>
      ({ part_id: part, description: desc, position: pos, amount, flags } as never)
    const rows = compareQuotes([
      { id: 'q1', repair_quote_items: [item('p1', 'Má phanh', 'truoc_trai', 850_000, ['thay_som']), item(null, 'Nhân công', null, 300_000)] },
      { id: 'q2', repair_quote_items: [item('p1', 'Má phanh trước', 'truoc_trai', 1_100_000), item(null, 'nhân công', null, 500_000), item(null, 'Láng đĩa', null, 350_000)] },
    ])
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({ label: 'Má phanh (Trước trái)', flagged: true, cells: [850_000, 1_100_000] })
    expect(rows[1].cells).toEqual([300_000, 500_000])
    expect(rows[2].cells).toEqual([null, 350_000])
  })
})
