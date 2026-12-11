import { describe, expect, it } from 'vitest'
import { excerpt, fmtDateVN, validateCover, validatePublicPost } from './publicPosts'

describe('tin công khai', () => {
  const ok = { category: 'tin-hoat-dong' as const, title: 'Tiêu đề', summary: '', content: 'Nội dung' }
  it('bắt buộc xác nhận BMNN, tiêu đề, nội dung', () => {
    expect(validatePublicPost(ok, false)).toMatch(/Bí mật Nhà nước/)
    expect(validatePublicPost(ok, true)).toBeNull()
    expect(validatePublicPost({ ...ok, title: ' ' }, true)).toMatch(/tiêu đề/)
    expect(validatePublicPost({ ...ok, content: '\n' }, true)).toMatch(/nội dung/)
    expect(validatePublicPost({ ...ok, summary: 'x'.repeat(1001) }, true)).toMatch(/Tóm tắt/)
  })
  it('ảnh bìa chỉ JPG/PNG/WEBP ≤ 5MB', () => {
    expect(validateCover({ name: 'a.webp', size: 10 })).toBeNull()
    expect(validateCover({ name: 'a.gif', size: 10 })).toMatch(/JPG/)
    expect(validateCover({ name: 'a.png', size: 6 * 1024 * 1024 })).toMatch(/5 MB/)
  })
  it('trích đoạn cắt theo từ', () => {
    expect(excerpt('Một  hai\nba', 50)).toBe('Một hai ba')
    expect(excerpt('Đảng bộ Trung tâm Vận tải đối ngoại V75 tổ chức hội nghị', 20)).toBe('Đảng bộ Trung tâm…')
    expect(excerpt(null)).toBe('')
  })
  it('ngày Việt Nam', () => {
    expect(fmtDateVN('2026-11-23T03:00:00Z')).toMatch(/23\/11\/2026/)
    expect(fmtDateVN('rác')).toBe('')
  })
})
