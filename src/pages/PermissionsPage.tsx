/**
 * /permissions — Phân quyền trang (v0.36, migration 032). Chỉ admin_he_thong.
 *
 * Bật/tắt từng trang (menu + mở thẳng URL) bằng checkbox:
 *  - Theo vai trò: mỗi trang × Nhân viên / Trưởng phòng / Quản trị lương.
 *  - Theo tài khoản: chọn 1 tài khoản → tick trang được dùng; khác với vai trò
 *    thì lưu thành ngoại lệ riêng (allow_users / deny_users).
 * Ô "—" = vai trò gốc không có trang đó (không mở thêm quyền dữ liệu được).
 * Quản trị hệ thống luôn thấy mọi trang để không tự khoá.
 */
import { useEffect, useMemo, useState } from 'react'
import { ListChecks, Loader2, RotateCw, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent } from '@/components/ui/card'
import { listDepartments, listEmployees, listPageAccess, listUsers, savePageAccess } from '@/lib/api'
import { ALL_PAGES, LOCKED_PATHS, canSeePage, matchesDept, type PageAccessRow } from '@/lib/navigation'
import { usePageAccess } from '@/contexts/PageAccessContext'
import { ROLE_LABEL, type AppUser, type UserRole } from '@/lib/types'
import { cn } from '@/lib/utils'

const EDIT_ROLES: UserRole[] = ['user', 'truong_phong', 'admin_luong']
const errMsg = (e: unknown, f: string) => (e instanceof Error ? e.message : (e as { message?: string })?.message ?? f)

const emptyRow = (path: string): PageAccessRow => ({ path, roles: null, allow_users: [], deny_users: [] })
const without = (arr: string[], v: string) => arr.filter(x => x !== v)

export default function PermissionsPage() {
  const { reload: reloadGlobal } = usePageAccess()
  const [rows, setRows] = useState<Map<string, PageAccessRow>>(new Map())
  const [dirty, setDirty] = useState<Set<string>>(new Set())
  const [users, setUsers] = useState<AppUser[]>([])
  const [names, setNames] = useState<Map<string, string>>(new Map())
  // id phòng → mã phòng (trang giới hạn theo phòng, VD Sổ giao ca)
  const [deptCodes, setDeptCodes] = useState<Map<string, string>>(new Map())
  const [tab, setTab] = useState<'role' | 'user'>('role')
  const [userId, setUserId] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  const load = async () => {
    setLoading(true); setError(null)
    try {
      const [pa, u, e, d] = await Promise.all([listPageAccess(), listUsers(), listEmployees({}), listDepartments()])
      setDeptCodes(new Map(d.map(x => [x.id, x.code])))
      setRows(new Map(pa.map(r => [r.path, r])))
      setDirty(new Set())
      setUsers(u)
      setNames(new Map(e.map(x => [x.id, x.ho_ten])))
    } catch (err) {
      setError(errMsg(err, 'Không tải được phân quyền trang (đã áp migration 032 chưa?).'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const update = (path: string, fn: (r: PageAccessRow) => PageAccessRow) => {
    setRows(prev => new Map(prev).set(path, fn(prev.get(path) ?? emptyRow(path))))
    setDirty(prev => new Set(prev).add(path))
    setInfo(null)
  }

  const roleOn = (page: typeof ALL_PAGES[number], role: UserRole) => {
    const r = rows.get(page.to)
    return !r || r.roles === null || r.roles.includes(role)
  }

  const toggleRole = (page: typeof ALL_PAGES[number], role: UserRole) => update(page.to, r => {
    const cur = r.roles ?? page.roles.filter(x => x !== 'admin_he_thong')
    return { ...r, roles: cur.includes(role) ? without(cur, role) : [...cur, role] }
  })

  const setAllRoles = (page: typeof ALL_PAGES[number], on: boolean) => update(page.to, r => ({ ...r, roles: on ? null : [] }))

  const userLabel = (u: AppUser) => `${(u.employee_id && names.get(u.employee_id)) || '(chưa gắn NV)'} · ${u.cccd}`
  const selUser = users.find(u => u.id === userId) ?? null
  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase()
    return users
      .filter(u => u.role !== 'admin_he_thong')
      .filter(u => !q || userLabel(u).toLowerCase().includes(q))
      .sort((a, b) => userLabel(a).localeCompare(userLabel(b), 'vi'))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, names, search])

  const deptCodeOf = (u: AppUser) => (u.department_id ? deptCodes.get(u.department_id) ?? null : null)

  /** Tick theo tài khoản: chỉ ghi ngoại lệ khi khác với mặc định (vai trò + phòng). */
  const toggleUser = (page: typeof ALL_PAGES[number], u: AppUser) => update(page.to, r => {
    const dc = deptCodeOf(u)
    const byDept = !page.deptCodes || u.role === 'admin_luong' || matchesDept(page.deptCodes, u.role, dc)
    const byRole = (r.roles === null || r.roles.includes(u.role)) && byDept
    const nowOn = canSeePage(page, u.role, u.id, rows, dc)
    const allow = without(r.allow_users, u.id)
    const deny = without(r.deny_users, u.id)
    const wantOn = !nowOn
    if (wantOn !== byRole) (wantOn ? allow : deny).push(u.id)
    return { ...r, allow_users: allow, deny_users: deny }
  })

  const save = async () => {
    setSaving(true); setError(null)
    try {
      await savePageAccess([...dirty].map(p => rows.get(p)!))
      setDirty(new Set())
      await reloadGlobal()
      setInfo('Đã lưu phân quyền trang. Người dùng thấy thay đổi khi tải lại trang.')
    } catch (err) {
      setError(errMsg(err, 'Lưu thất bại.'))
    } finally {
      setSaving(false)
    }
  }

  const groups = useMemo(() => {
    const m = new Map<string, typeof ALL_PAGES>()
    for (const p of ALL_PAGES) m.set(p.group, [...(m.get(p.group) ?? []), p])
    return [...m.entries()]
  }, [])

  const exceptionCount = (path: string) => {
    const r = rows.get(path)
    return r ? r.allow_users.length + r.deny_users.length : 0
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><ListChecks className="h-6 w-6 text-primary" /> Phân quyền trang</h1>
          <p className="text-sm text-muted-foreground">
            Bỏ tick để ẩn trang khỏi menu và chặn mở thẳng đường dẫn — dùng để khoá các trang đang hoàn thiện.
            Quản trị hệ thống luôn thấy mọi trang.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading || saving}>
            <RotateCw className={cn('mr-1.5 h-4 w-4', loading && 'animate-spin')} /> Tải lại
          </Button>
          <Button size="sm" onClick={save} disabled={saving || dirty.size === 0}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            Lưu{dirty.size ? ` (${dirty.size} trang)` : ''}
          </Button>
        </div>
      </div>

      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {info && <Alert variant="success"><AlertDescription>{info}</AlertDescription></Alert>}

      <div className="inline-flex rounded-md border p-0.5">
        {(['role', 'user'] as const).map(t => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={cn('rounded px-3 py-1.5 text-sm font-medium', tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}>
            {t === 'role' ? 'Theo vai trò' : 'Theo tài khoản'}
          </button>
        ))}
      </div>

      {tab === 'user' && (
        <div className="flex flex-wrap items-center gap-2">
          <Input placeholder="Tìm tên / CCCD…" value={search} onChange={e => setSearch(e.target.value)} className="w-56" />
          <Select value={userId} onChange={e => setUserId(e.target.value)} className="w-80">
            <option value="">— Chọn tài khoản ({filteredUsers.length}) —</option>
            {filteredUsers.map(u => <option key={u.id} value={u.id}>{userLabel(u)} · {ROLE_LABEL[u.role]}</option>)}
          </Select>
        </div>
      )}

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/60 text-left">
                <th className="px-3 py-2 font-semibold">Trang</th>
                {tab === 'role' ? (
                  <>
                    {EDIT_ROLES.map(r => <th key={r} className="w-32 px-2 py-2 text-center font-semibold">{ROLE_LABEL[r]}</th>)}
                    <th className="w-32 px-2 py-2 text-center font-semibold">Ngoại lệ riêng</th>
                  </>
                ) : (
                  <th className="w-40 px-2 py-2 text-center font-semibold">{selUser ? 'Được dùng' : ''}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {groups.map(([group, pages]) => (
                <GroupRows key={group} group={group} colSpan={tab === 'role' ? EDIT_ROLES.length + 2 : 2}>
                  {pages.map(p => {
                    const locked = LOCKED_PATHS.has(p.to)
                    return (
                      <tr key={p.to} className={cn('border-b hover:bg-accent/30', dirty.has(p.to) && 'bg-primary/5')}>
                        <td className="px-3 py-1.5">
                          <div className="flex items-center gap-2">
                            <p.icon className="h-4 w-4 text-muted-foreground" />
                            <span className="font-medium">{p.label}</span>
                            <code className="text-[11px] text-muted-foreground">{p.to}</code>
                            {locked && <Badge variant="outline" className="text-[10px]">luôn hiện</Badge>}
                            {tab === 'role' && !locked && (
                              <span className="ml-auto flex gap-1 text-[11px]">
                                <button type="button" className="text-primary hover:underline" onClick={() => setAllRoles(p, true)}>mở hết</button>
                                <span className="text-muted-foreground">·</span>
                                <button type="button" className="text-destructive hover:underline" onClick={() => setAllRoles(p, false)}>khoá hết</button>
                              </span>
                            )}
                          </div>
                        </td>
                        {tab === 'role' ? (
                          <>
                            {EDIT_ROLES.map(role => (
                              <td key={role} className="px-2 py-1.5 text-center">
                                {p.roles.includes(role) ? (
                                  <input type="checkbox" className="h-4 w-4 accent-primary" disabled={locked || loading}
                                    checked={locked || roleOn(p, role)} onChange={() => toggleRole(p, role)} />
                                ) : <span className="text-muted-foreground">—</span>}
                              </td>
                            ))}
                            <td className="px-2 py-1.5 text-center text-xs text-muted-foreground">
                              {exceptionCount(p.to) ? `${exceptionCount(p.to)} tài khoản` : ''}
                            </td>
                          </>
                        ) : (
                          <td className="px-2 py-1.5 text-center">
                            {!selUser ? null : !p.roles.includes(selUser.role) ? <span className="text-muted-foreground">—</span> : (() => {
                              const on = canSeePage(p, selUser.role, selUser.id, rows, deptCodeOf(selUser))
                              const r = rows.get(p.to)
                              const custom = !!r && (r.allow_users.includes(selUser.id) || r.deny_users.includes(selUser.id))
                              return (
                                <label className="inline-flex items-center gap-1.5">
                                  <input type="checkbox" className="h-4 w-4 accent-primary" disabled={locked || loading}
                                    checked={on} onChange={() => toggleUser(p, selUser)} />
                                  {custom && <Badge variant="warning" className="text-[10px]">riêng</Badge>}
                                </label>
                              )
                            })()}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </GroupRows>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        "—" = vai trò đó vốn không có trang này. "riêng" = tài khoản được đặt khác với vai trò của mình.
        Phân quyền trang chỉ ẩn/hiện chức năng, không mở rộng quyền dữ liệu.
      </p>
    </div>
  )
}

function GroupRows({ group, colSpan, children }: { group: string; colSpan: number; children: React.ReactNode }) {
  return (
    <>
      <tr className="bg-muted/30">
        <td colSpan={colSpan} className="px-3 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</td>
      </tr>
      {children}
    </>
  )
}
