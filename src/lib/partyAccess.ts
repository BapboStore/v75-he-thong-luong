import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

/**
 * Module 9 — người dùng có liên quan tới Cổng Đảng bộ không (để hiện nút
 * chuyển hệ thống ở web lương): đảng viên, có vai trò Đảng, hoặc admin kỹ thuật.
 * Gọi RPC party_my_context một lần, nhớ trong phiên trình duyệt (sessionStorage).
 */
const KEY = 'v75:party_access:v1'

export function hasPartyAccess(ctx: unknown): boolean {
  const c = ctx as { is_admin?: boolean; roles?: unknown[]; member?: unknown } | null
  if (!c) return false
  return Boolean(c.is_admin) || (Array.isArray(c.roles) && c.roles.length > 0) || Boolean(c.member)
}

export function usePartyAccess(userId: string | null | undefined): boolean {
  const [ok, setOk] = useState<boolean>(() => {
    try {
      const raw = sessionStorage.getItem(KEY)
      if (!raw || !userId) return false
      const v = JSON.parse(raw) as { uid: string; ok: boolean }
      return v.uid === userId && v.ok
    } catch { return false }
  })

  useEffect(() => {
    if (!userId) { setOk(false); return }
    let alive = true
    supabase.rpc('party_my_context').then(({ data, error }) => {
      if (!alive || error) return
      const v = hasPartyAccess(data)
      setOk(v)
      try { sessionStorage.setItem(KEY, JSON.stringify({ uid: userId, ok: v })) } catch { /* bỏ qua */ }
    })
    return () => { alive = false }
  }, [userId])

  return ok
}
