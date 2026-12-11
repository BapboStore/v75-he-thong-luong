/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { errorText } from '@/lib/utils'
import { fetchPartyContext, listBranches, type PartyBranch, type PartyContextData } from './party'

/**
 * Quyền Đảng của người đang đăng nhập (đọc từ RPC party_my_context) +
 * danh sách chi bộ người đó được thấy. Chỉ dùng để HIỂN THỊ — quyền thật
 * do RLS phía máy chủ quyết định.
 */
interface PartyState {
  loading: boolean
  error: string | null
  ctx: PartyContextData | null
  branches: PartyBranch[]
  isAdmin: boolean
  isDangUy: boolean
  isMember: boolean
  /** Chi bộ mà người này quản lý nội dung (Chi ủy / Đảng ủy) */
  managedBranchIds: string[]
  canManage: (branchId: string) => boolean
  /** Có xem nội dung chi bộ (quản lý hoặc admin) */
  canView: (branchId: string) => boolean
  /** Có liên quan tới Cổng Đảng bộ (đảng viên / có vai trò / admin) */
  hasAccess: boolean
  reload: () => Promise<void>
}

const Ctx = createContext<PartyState | undefined>(undefined)

export function PartyProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const uid = session?.user.id ?? null
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ctx, setCtx] = useState<PartyContextData | null>(null)
  const [branches, setBranches] = useState<PartyBranch[]>([])

  const reload = useCallback(async () => {
    if (!uid) { setCtx(null); setBranches([]); setLoading(false); return }
    setLoading(true); setError(null)
    try {
      const [c, b] = await Promise.all([fetchPartyContext(), listBranches()])
      setCtx(c); setBranches(b)
    } catch (e) {
      setError(errorText(e, 'Không tải được quyền Đảng bộ.'))
    } finally {
      setLoading(false)
    }
  }, [uid])

  useEffect(() => { void reload() }, [reload])

  const value = useMemo<PartyState>(() => {
    const roles = ctx?.roles ?? []
    const isAdmin = Boolean(ctx?.is_admin)
    const isDangUy = roles.some((r) => r.role === 'dang_uy_v75')
    const managed = isDangUy
      ? branches.map((b) => b.id)
      : roles.filter((r) => r.role === 'chi_uy' && r.branch_id).map((r) => r.branch_id as string)
    const canManage = (id: string) => managed.includes(id)
    return {
      loading, error, ctx, branches, isAdmin, isDangUy,
      isMember: Boolean(ctx?.member),
      managedBranchIds: managed,
      canManage,
      canView: (id: string) => isAdmin || canManage(id),
      hasAccess: isAdmin || roles.some((r) => r.role !== 'cap_bo') || Boolean(ctx?.member),
      reload,
    }
  }, [loading, error, ctx, branches, reload])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useParty(): PartyState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useParty phải dùng trong <PartyProvider>')
  return v
}
