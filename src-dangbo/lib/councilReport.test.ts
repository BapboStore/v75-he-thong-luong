import { describe, expect, it } from 'vitest'
import { buildReportModel, reportFileBase, reportHtml } from './councilReport'
import type { OverviewBranch } from './partyReview'

const branch = (id: string, name: string, members: number, t: Partial<OverviewBranch['stats']['totals']>, anns: OverviewBranch['stats']['announcements'] = []): OverviewBranch => ({
  branch_id: id, code: id, name, last_report: null,
  stats: {
    from: '2026-11-01', to: '2026-11-30', members, announcements: anns,
    totals: { announcements: anns.length, required: 0, approved: 0, pending: 0, revision_needed: 0, not_submitted: 0, completion_rate: null, ...t },
  },
})

describe('báo cáo định kỳ', () => {
  const data = [
    branch('a', 'Chi bộ A <b>', 3, { required: 6, approved: 3, pending: 1, revision_needed: 1, not_submitted: 1 }, [
      { id: 'x', title: 'Học NQ <script>', kind: 'nghi_quyet', deadline: null, published_at: null, required: 6, approved: 3, pending: 1, revision_needed: 1, not_submitted: 1, avg_score_pct: 80 },
    ]),
    branch('b', 'Chi bộ B', 0, {}),
  ]

  it('cộng dồn toàn Đảng bộ + tỷ lệ', () => {
    const m = buildReportModel('Tháng 11/2026', '2026-11-01', '2026-11-30', data, [
      { branch_id: 'a', period_label: 'Tháng 11/2026', status: 'received', submitted_at: '2026-11-30T00:00:00Z', note: null },
    ], 'Nhận xét')
    expect(m.totals).toMatchObject({ branches: 2, members: 3, announcements: 1, required: 6, approved: 3, rate: 50 })
    expect(m.byBranch[0].reported).toMatch(/đã nhận/)
    expect(m.byBranch[1].reported).toBe('Chưa gửi')
    expect(m.byBranch[1].rate).toBeNull()
    expect(m.byTask).toHaveLength(1)
    expect(m.byTask[0].kind).toBe('Học tập Nghị quyết')
  })

  it('bản in thoát ký tự HTML, có thể thức văn bản Đảng', () => {
    const m = buildReportModel('Quý IV/2026', '2026-10-01', '2026-12-31', data, [], 'a < b')
    const html = reportHtml(m, new Date(2026, 11, 31))
    expect(html).not.toContain('<script>')
    expect(html).toContain('Học NQ &lt;script&gt;')
    expect(html).toContain('Chi bộ A &lt;b&gt;')
    expect(html).toContain('ĐẢNG CỘNG SẢN VIỆT NAM')
    expect(html).toContain('ngày 31 tháng 12 năm 2026')
    expect(html).toContain('a &lt; b')
  })

  it('tên file không dấu', () => {
    const m = buildReportModel('Quý IV/2026', '2026-10-01', '2026-12-31', [], [], '')
    expect(reportFileBase(m)).toBe('Bao_cao_Dang_bo_V75_Quy_IV_2026')
  })
})
