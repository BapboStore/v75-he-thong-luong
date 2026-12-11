import { describe, expect, it } from 'vitest'
import {
  daysToDeadline, folderDirName, folderPath, isDeadlineNear, matchesQuery, nextDraftNo, renumberSteps,
  sortVersions, stepFileName, unaccent, type RegFolder, type RegVersion,
} from './regulations'

const base: RegFolder = {
  id: 'a', parent_id: null, code: '3575', short_name: 'Quy định chức năng nhiệm vụ', sort_order: 0,
  so_hieu: '3575/QĐ-V75', ten_van_ban: 'Quy định chức năng, nhiệm vụ', ngay_ban_hanh: '2021-05-04',
  ngay_hieu_luc: null, nguoi_ky: null, nguoi_phu_trach: 'Nguyễn Văn Đức', can_cu: null,
  vb_bi_thay_the: null, ghi_chu: null, trang_thai: 'hien_hanh', han_ban_hanh: null,
  created_at: '', updated_at: '',
}

describe('regulations', () => {
  it('đặt tên thư mục số hiệu_tên không dấu', () => {
    expect(unaccent('Đề án vị trí')).toBe('De an vi tri')
    expect(folderDirName(base)).toBe('3575_Quy dinh chuc nang nhiem vu')
    expect(folderDirName({ code: '', short_name: 'Nội quy lao động' })).toBe('Noi quy lao dong')
  })

  it('tên file ngăn 03 và đánh số lại', () => {
    expect(stepFileName(3, 'Du thao lan {n}', 1, '', 'ban nhap.DOCX')).toBe('03_Du thao lan 1.docx')
    expect(stepFileName(1, 'Can cu phap ly', 1, 'Bộ luật Lao động', 'x.pdf')).toBe('01_Can cu phap ly_Bo luat Lao dong.pdf')
    const r = renumberSteps([
      { id: '1', file_name: '02_To trinh.pdf', sort_order: 2 },
      { id: '2', file_name: '01_Can cu.pdf', sort_order: 1 },
      { id: '3', file_name: 'Khong so.pdf', sort_order: 3 },
    ])
    expect(r).toEqual([
      { id: '1', file_name: '01_To trinh.pdf', sort_order: 1 },
      { id: '2', file_name: '02_Can cu.pdf', sort_order: 2 },
      { id: '3', file_name: '03_Khong so.pdf', sort_order: 3 },
    ])
    expect(nextDraftNo([{ file_name: '03_Du thao lan 1.docx' }, { file_name: '04_Du thao lan 2.pdf' }])).toBe(3)
  })

  it('hạn ban hành gần → đỏ', () => {
    const kpi = { trang_thai: 'du_thao' as const, han_ban_hanh: '2026-11-30' }
    expect(daysToDeadline(kpi, '2026-11-28')).toBe(2)
    expect(isDeadlineNear(kpi, '2026-11-28')).toBe(true)
    expect(isDeadlineNear(kpi, '2026-09-01')).toBe(false)
    expect(isDeadlineNear(kpi, '2026-12-05')).toBe(true) // quá hạn vẫn đỏ
    expect(isDeadlineNear({ ...kpi, trang_thai: 'hien_hanh' }, '2026-11-28')).toBe(false)
  })

  it('tìm theo số hiệu, tên, người phụ trách, năm', () => {
    const v: RegVersion = { id: 'v', folder_id: 'a', name: '2019_QĐ 32-QĐ-V75', info: {}, created_at: '' }
    expect(matchesQuery(base, [], '3575')).toBe(true)
    expect(matchesQuery(base, [], 'chuc nang')).toBe(true)
    expect(matchesQuery(base, [], 'đức')).toBe(true)
    expect(matchesQuery(base, [], '2021')).toBe(true)
    expect(matchesQuery(base, [v], '2019')).toBe(true)
    expect(matchesQuery(base, [], '2019')).toBe(false)
  })

  it('xếp thời kỳ mới nhất trước, breadcrumb', () => {
    const vs = ['2015_A', '2021_B', '2019_C'].map(name => ({ id: name, folder_id: 'a', name, info: {}, created_at: '' }))
    expect(sortVersions(vs).map(v => v.name)).toEqual(['2021_B', '2019_C', '2015_A'])
    const child = { ...base, id: 'b', parent_id: 'a' }
    const m = new Map([['a', base], ['b', child]])
    expect(folderPath('b', m).map(f => f.id)).toEqual(['a', 'b'])
  })
})
