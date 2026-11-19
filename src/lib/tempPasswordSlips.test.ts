import { describe, expect, it } from 'vitest'
import { buildPasswordSlipsHtml, passwordsAsText } from './tempPasswordSlips'

const rows = [
  { user_id: '1', cccd: '001199000002', ho_ten: 'Trần B', department: 'KTTC', password: 'ABCD-2345' },
  { user_id: '2', cccd: '001199000001', ho_ten: 'Nguyễn <A>', department: 'KHKD', password: 'WXYZ-6789' },
]

describe('tempPasswordSlips', () => {
  it('mỗi người một phiếu, sắp theo phòng rồi tên, có mật khẩu và CCCD', () => {
    const html = buildPasswordSlipsHtml(rows, new Date('2026-11-19T00:00:00'))
    expect(html.match(/class="slip"/g)).toHaveLength(2)
    expect(html.indexOf('WXYZ-6789')).toBeLessThan(html.indexOf('ABCD-2345')) // KHKD trước KTTC
    expect(html).toContain('001199000002')
    expect(html).toContain('19/11/2026')
  })

  it('escape HTML tên nhân viên', () => {
    const html = buildPasswordSlipsHtml(rows)
    expect(html).toContain('Nguyễn &lt;A&gt;')
    expect(html).not.toContain('<A>')
  })

  it('xuất văn bản để sao chép', () => {
    expect(passwordsAsText(rows).split('\n')).toHaveLength(2)
    expect(passwordsAsText(rows)).toContain('Mật khẩu tạm: ABCD-2345')
  })
})
