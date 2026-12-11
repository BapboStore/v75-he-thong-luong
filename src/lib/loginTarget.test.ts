import { describe, expect, it } from 'vitest'
import { APP_LINKS, loginTargetFromSearch } from './loginTarget'

describe('loginTargetFromSearch', () => {
  it('chỉ ?den=dangbo mới vào Đảng bộ', () => {
    expect(loginTargetFromSearch('?den=dangbo')).toBe('dangbo')
    expect(loginTargetFromSearch('?x=1&den=dangbo')).toBe('dangbo')
  })
  it('mọi giá trị khác về Hệ thống lương', () => {
    expect(loginTargetFromSearch('')).toBe('luong')
    expect(loginTargetFromSearch('?den=luong')).toBe('luong')
    expect(loginTargetFromSearch('?den=https://evil.example')).toBe('luong')
  })
  it('liên kết chuyển đổi là đường dẫn nội bộ cùng tên miền', () => {
    for (const href of Object.values(APP_LINKS)) {
      expect(href.startsWith('/')).toBe(true)
      expect(href.startsWith('//')).toBe(false)
    }
  })
})
