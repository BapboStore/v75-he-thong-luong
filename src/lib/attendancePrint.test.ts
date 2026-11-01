import { describe, expect, it } from 'vitest'
import { buildTimesheetHtml, quyRaCong } from './attendancePrint'
import { monthDays } from './dailyAttendance'

describe('attendancePrint', () => {
  it('quy ra công: đi làm + nghỉ hưởng lương / ca đêm / BHXH', () => {
    expect(quyRaCong(['X', 'X/2', 'CT', 'P', 'L', 'Đ', 'Đ', 'Ô', 'TS', 'KL', 'V', null])).toEqual({ tg: 4.5, dem: 2, bhxh: 2 })
  })

  it('bảng in đủ 31 cột ngày, ô ngoài tháng tô xám, có dòng Cộng', () => {
    const days = monthDays('2026-02', new Map())
    const html = buildTimesheetHtml({
      deptName: 'Phòng <TCHC>', monthYear: '2026-02', days,
      rows: [{ hoTen: 'Nguyễn Văn A', ngachBac: '01.003 - B2', codes: days.map(() => 'X') }],
    })
    expect(html).toContain('Tháng 2 năm 2026')
    expect(html).toContain('Phòng &lt;TCHC&gt;')
    expect((html.match(/class="na"/g) ?? []).length).toBe(3 * 3) // 29–31: tiêu đề + dòng NV + dòng Cộng
    expect(html).toContain('CỘNG:')
    expect(html).toContain('>28<')
  })
})
