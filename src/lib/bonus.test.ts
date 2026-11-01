import { describe, expect, it } from 'vitest'
import { buildBonusHtml, groupByDept } from './bonus'

const l = (hoTen: string, deptName: string, mucChi: number) => ({ hoTen, deptName, chucVu: '', mucChi, ghiChu: '' })

describe('bonus', () => {
  it('gom theo phòng, giữ thứ tự, cộng đúng', () => {
    const r = groupByDept([l('A', 'TCHC', 500000), l('B', 'KTTC', 300000), l('C', 'TCHC', 200000)])
    expect(r.groups.map(g => [g.deptName, g.total])).toEqual([['TCHC', 700000], ['KTTC', 300000]])
    expect(r).toMatchObject({ total: 1000000, count: 3 })
  })

  it('bản in có tổng cộng + số tiền bằng chữ', () => {
    const html = buildBonusHtml({ ten_dot: 'Thưởng Tết', dip: 'tet_nguyen_dan', ngay_chi: '2027-02-01' }, [l('A', 'TCHC', 1000000)])
    expect(html).toContain('TỔNG CỘNG (1 người)')
    expect(html).toContain('ngày 01 tháng 02 năm 2027')
    expect(html).toMatch(/Một triệu đồng/i)
  })
})
