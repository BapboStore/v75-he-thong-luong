import { describe, expect, it } from 'vitest'
import { canSeePage, type PageAccessRow } from './navigation'
import type { UserRole } from './types'

const page = { to: '/leave', roles: ['user', 'truong_phong', 'admin_luong', 'admin_he_thong'] as const }
const p = { ...page, roles: [...page.roles] }
const map = (r: Partial<PageAccessRow>) => new Map([['/leave', { path: '/leave', roles: null, allow_users: [], deny_users: [], ...r }]])

describe('canSeePage', () => {
  it('không có cấu hình → theo vai trò gốc', () => {
    expect(canSeePage(p, 'user', 'u1', new Map())).toBe(true)
    expect(canSeePage({ to: '/salary', roles: ['admin_luong'] }, 'user', 'u1', new Map())).toBe(false)
  })
  it('tắt vai trò → ẩn, trừ tài khoản được mở riêng', () => {
    const m = map({ roles: ['truong_phong'] })
    expect(canSeePage(p, 'user', 'u1', m)).toBe(false)
    expect(canSeePage(p, 'truong_phong', 'u2', m)).toBe(true)
    expect(canSeePage(p, 'user', 'u1', map({ roles: [], allow_users: ['u1'] }))).toBe(true)
  })
  it('chặn riêng thắng vai trò; admin hệ thống luôn thấy', () => {
    const m = map({ deny_users: ['u1', 'a1'] })
    expect(canSeePage(p, 'user', 'u1', m)).toBe(false)
    expect(canSeePage(p, 'admin_he_thong', 'a1', m)).toBe(true)
  })
  it('mở riêng không vượt vai trò gốc; trang khoá cứng luôn hiện', () => {
    expect(canSeePage({ to: '/salary', roles: ['admin_luong'] }, 'user', 'u1',
      new Map([['/salary', { path: '/salary', roles: [], allow_users: ['u1'], deny_users: [] }]]))).toBe(false)
    expect(canSeePage({ to: '/', roles: ['user'] }, 'user', 'u1',
      new Map([['/', { path: '/', roles: [], allow_users: [], deny_users: ['u1'] }]]))).toBe(true)
  })
})

describe('canSeePage — giới hạn theo phòng (Sổ giao ca, v0.40)', () => {
  const guard = { to: '/guard-shift', roles: ['user', 'truong_phong', 'admin_luong', 'admin_he_thong'] as UserRole[],
    deptCodes: ['TCHC_BV', 'truong_phong@TCHC_VP'] }
  it('tổ bảo vệ thấy, phòng khác không thấy', () => {
    expect(canSeePage(guard, 'user', 'u1', new Map(), 'TCHC_BV')).toBe(true)
    expect(canSeePage(guard, 'user', 'u1', new Map(), 'KTTC')).toBe(false)
    expect(canSeePage(guard, 'user', 'u1', new Map(), null)).toBe(false)
  })
  it('TCHC Văn phòng: chỉ trưởng phòng thấy', () => {
    expect(canSeePage(guard, 'truong_phong', 'u2', new Map(), 'TCHC_VP')).toBe(true)
    expect(canSeePage(guard, 'user', 'u3', new Map(), 'TCHC_VP')).toBe(false)
  })
  it('admin luôn thấy; mở riêng vượt giới hạn phòng; không truyền phòng thì bỏ qua', () => {
    expect(canSeePage(guard, 'admin_luong', 'a', new Map(), 'KTTC')).toBe(true)
    const m = new Map([['/guard-shift', { path: '/guard-shift', roles: null, allow_users: ['u9'], deny_users: [] }]])
    expect(canSeePage(guard, 'user', 'u9', m, 'KTTC')).toBe(true)
    expect(canSeePage(guard, 'user', 'u1', new Map())).toBe(true)
  })
})
