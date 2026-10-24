/** Test errorText — hiện đúng lỗi Supabase thay vì câu chung chung. */
import { describe, expect, it } from 'vitest'
import { errorText } from './utils'

describe('errorText', () => {
  it('Error chuẩn → message', () => {
    expect(errorText(new Error('Mất mạng'), 'x')).toBe('Mất mạng')
  })
  it('lỗi Supabase (object có message, không phải Error) → message', () => {
    expect(errorText({ code: 'P0001', message: 'Đơn đã được xử lý (trạng thái: cancelled).' }, 'Không xử lý được đơn.'))
      .toBe('Đơn đã được xử lý (trạng thái: cancelled).')
  })
  it('không có message → câu dự phòng', () => {
    expect(errorText(null, 'Không xử lý được đơn.')).toBe('Không xử lý được đơn.')
    expect(errorText({ message: '  ' }, 'Lỗi')).toBe('Lỗi')
    expect(errorText('chuỗi', 'Lỗi')).toBe('Lỗi')
  })
})
