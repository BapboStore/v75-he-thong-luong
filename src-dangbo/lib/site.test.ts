import { describe, expect, it } from 'vitest'
import { PUBLIC_CATEGORIES, categoryBySlug, safeRedirect } from './site'

describe('safeRedirect', () => {
  it('giữ đường dẫn nội bộ', () => {
    expect(safeRedirect('/noi-bo')).toBe('/noi-bo')
    expect(safeRedirect('/noi-bo/chi-bo?tab=2')).toBe('/noi-bo/chi-bo?tab=2')
  })
  it('chặn chuyển hướng ra ngoài', () => {
    expect(safeRedirect('https://evil.example')).toBe('/noi-bo')
    expect(safeRedirect('//evil.example')).toBe('/noi-bo')
    expect(safeRedirect('/\\evil.example')).toBe('/noi-bo')
    expect(safeRedirect('javascript:alert(1)')).toBe('/noi-bo')
  })
  it('không quay lại chính trang đăng nhập, xử lý giá trị rỗng', () => {
    expect(safeRedirect('/dang-nhap')).toBe('/noi-bo')
    expect(safeRedirect(undefined)).toBe('/noi-bo')
    expect(safeRedirect(42, '/')).toBe('/')
  })
})

describe('chuyên mục công khai', () => {
  it('slug không trùng và tìm được', () => {
    const slugs = PUBLIC_CATEGORIES.map((c) => c.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(categoryBySlug('guong-dien-hinh')?.title).toBe('Gương điển hình tiên tiến')
    expect(categoryBySlug('khong-co')).toBeUndefined()
    expect(categoryBySlug(undefined)).toBeUndefined()
  })
})
