import { useEffect, useMemo, useState } from 'react'
import { KeyRound, Loader2, Pencil, RotateCcw, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  adminCreateUser, adminDeleteUser, adminResetPassword, listDepartments, listEmployees, listUsers, updateUserRow,
  type CreateUserPayload,
} from '@/lib/api'
import { useAuth } from '@/contexts/AuthContext'
import { TableRowSkeleton } from '@/components/ui/skeleton'
import {
  ROLE_LABEL,
  type AppUser, type Department, type EmployeeFull, type UserRole,
} from '@/lib/types'

const ROLES: UserRole[] = ['user', 'truong_phong', 'admin_luong', 'admin_he_thong']
const CCCD_REGEX = /^[0-9]{9,12}$/

interface FormState {
  id: string
  cccd: string
  role: UserRole
  department_id: string
  is_active: boolean
  must_change_password: boolean
}

interface UserEditFormProps {
  form: FormState
  setForm: (f: FormState) => void
  departments: Department[]
  onClose: () => void
  onSubmit: (e: React.FormEvent) => void
  submitting: boolean
}

// ─── Form tạo user mới ────────────────────────────────────────────────────────

interface CreateFormState {
  cccd: string
  role: UserRole
  department_id: string
  employee_id: string
}

interface CreateUserFormProps {
  form: CreateFormState
  setForm: (f: CreateFormState) => void
  departments: Department[]
  freeEmployees: EmployeeFull[]   // NV chưa liên kết tài khoản
  onClose: () => void
  onSubmit: (e: React.FormEvent) => void
  submitting: boolean
}

function CreateUserForm({ form, setForm, departments, freeEmployees, onClose, onSubmit, submitting }: CreateUserFormProps) {
  const cccdError = form.cccd && !CCCD_REGEX.test(form.cccd) ? 'CCCD phải là 9–12 chữ số' : ''

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="new-cccd">CCCD <span className="text-destructive">*</span></Label>
        <Input
          id="new-cccd"
          value={form.cccd}
          onChange={e => setForm({ ...form, cccd: e.target.value.trim() })}
          placeholder="001199000009"
          maxLength={12}
          required
        />
        {cccdError && <p className="text-xs text-destructive">{cccdError}</p>}
        <p className="text-xs text-muted-foreground">Email đăng nhập sẽ là <code>{form.cccd || 'CCCD'}@v75.local</code>. Mật khẩu mặc định: <code>8888V75</code>.</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="new-role">Role <span className="text-destructive">*</span></Label>
        <Select id="new-role" value={form.role}
          onChange={e => setForm({ ...form, role: e.target.value as UserRole })}>
          {ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="new-dept">Phòng ban</Label>
        <Select id="new-dept" value={form.department_id}
          onChange={e => setForm({ ...form, department_id: e.target.value })}>
          <option value="">— Không gán —</option>
          {departments.filter(d => d.is_active).map(d => (
            <option key={d.id} value={d.id}>{d.code} – {d.name}</option>
          ))}
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="new-emp">Liên kết nhân viên</Label>
        <Select id="new-emp" value={form.employee_id}
          onChange={e => setForm({ ...form, employee_id: e.target.value })}>
          <option value="">— Không liên kết —</option>
          {freeEmployees.map(e => (
            <option key={e.id} value={e.id}>{e.ho_ten} ({e.cccd})</option>
          ))}
        </Select>
        <p className="text-xs text-muted-foreground">Chỉ hiển thị nhân viên chưa có tài khoản.</p>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Huỷ</Button>
        <Button type="submit" disabled={submitting || !!cccdError || !form.cccd}>
          {submitting ? 'Đang tạo...' : 'Tạo tài khoản'}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ─── Form chỉnh sửa user ──────────────────────────────────────────────────────

function UserEditForm({ form, setForm, departments, onClose, onSubmit, submitting }: UserEditFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="role">Role</Label>
        <Select id="role" value={form.role}
          onChange={e => setForm({ ...form, role: e.target.value as UserRole })}>
          {ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="department_id">Phòng ban (cho truong_phong / user)</Label>
        <Select id="department_id" value={form.department_id}
          onChange={e => setForm({ ...form, department_id: e.target.value })}>
          <option value="">—</option>
          {departments.filter(d => d.is_active).map(d => (
            <option key={d.id} value={d.id}>{d.code} – {d.name}</option>
          ))}
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <input id="is_active" type="checkbox" checked={form.is_active}
          onChange={e => setForm({ ...form, is_active: e.target.checked })} />
        <Label htmlFor="is_active" className="cursor-pointer">Tài khoản hoạt động</Label>
      </div>

      <div className="flex items-center gap-2">
        <input id="must_change_password" type="checkbox" checked={form.must_change_password}
          onChange={e => setForm({ ...form, must_change_password: e.target.checked })} />
        <Label htmlFor="must_change_password" className="cursor-pointer">Bắt đổi mật khẩu lần đăng nhập kế tiếp</Label>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Huỷ</Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? 'Đang lưu...' : 'Cập nhật'}
        </Button>
      </DialogFooter>
    </form>
  )
}

export default function UsersPage() {
  const { profile } = useAuth()
  const myId = profile?.user.id ?? null
  const [users, setUsers] = useState<AppUser[]>([])
  const [employees, setEmployees] = useState<EmployeeFull[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [openForm, setOpenForm] = useState(false)
  const [form, setForm] = useState<FormState | null>(null)
  const [submitting, setSubmitting] = useState(false)
  // Reset password confirm dialog
  const [resetTarget, setResetTarget] = useState<AppUser | null>(null)
  const [resetting, setResetting] = useState(false)
  // Delete user confirm dialog
  const [deleteTarget, setDeleteTarget] = useState<AppUser | null>(null)
  const [deleting, setDeleting] = useState(false)
  // Create user dialog
  const [openCreate, setOpenCreate] = useState(false)
  const [createForm, setCreateForm] = useState<CreateFormState>({
    cccd: '', role: 'user', department_id: '', employee_id: '',
  })
  const [creating, setCreating] = useState(false)

  const reload = async () => {
    setLoading(true); setError(null)
    try {
      const [u, e, d] = await Promise.all([
        listUsers(),
        listEmployees({}),
        listDepartments(),
      ])
      setUsers(u); setEmployees(e); setDepartments(d)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách user.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const empByCccd = useMemo(() => {
    const m = new Map<string, EmployeeFull>()
    for (const e of employees) m.set(e.cccd, e)
    return m
  }, [employees])

  const deptMap = useMemo(() => new Map(departments.map(d => [d.id, d])), [departments])

  // NV chưa có tài khoản (employee_id chưa xuất hiện trong bảng users)
  const linkedEmpIds = useMemo(() => new Set(users.map(u => u.employee_id).filter(Boolean)), [users])
  const freeEmployees = useMemo(
    () => employees.filter(e => !linkedEmpIds.has(e.id)),
    [employees, linkedEmpIds],
  )

  const onEdit = (u: AppUser) => {
    setForm({
      id: u.id,
      cccd: u.cccd,
      role: u.role,
      department_id: u.department_id ?? '',
      is_active: u.is_active,
      must_change_password: u.must_change_password,
    })
    setOpenForm(true)
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    setSubmitting(true); setError(null)
    try {
      await updateUserRow(form.id, {
        role: form.role,
        department_id: form.department_id || null,
        is_active: form.is_active,
        must_change_password: form.must_change_password,
      })
      setOpenForm(false)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu user thất bại.')
    } finally {
      setSubmitting(false)
    }
  }

  const onResetLockout = async (u: AppUser) => {
    try {
      await updateUserRow(u.id, { failed_attempts: 0, locked_until: null })
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset khoá thất bại.')
    }
  }

  const onOpenCreate = () => {
    setCreateForm({ cccd: '', role: 'user', department_id: '', employee_id: '' })
    setError(null); setInfo(null)
    setOpenCreate(true)
  }

  const onCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setCreating(true); setError(null); setInfo(null)
    try {
      const payload: CreateUserPayload = { cccd: createForm.cccd, role: createForm.role }
      if (createForm.department_id) payload.department_id = createForm.department_id
      if (createForm.employee_id)   payload.employee_id   = createForm.employee_id
      const resp = await adminCreateUser(payload)
      setInfo(resp.message)
      setOpenCreate(false)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tạo tài khoản thất bại.')
    } finally {
      setCreating(false)
    }
  }

  // NV đang làm việc chưa có tài khoản (theo employee_id hoặc CCCD) — tạo hàng loạt
  const userCccds = useMemo(() => new Set(users.map(u => u.cccd)), [users])
  const bulkTargets = useMemo(
    () => employees.filter(e => e.status === 'dang_lam_viec' && !linkedEmpIds.has(e.id)
      && !userCccds.has(e.cccd) && CCCD_REGEX.test(e.cccd ?? '')),
    [employees, linkedEmpIds, userCccds],
  )
  const [bulkProgress, setBulkProgress] = useState<string | null>(null)

  const onBulkCreate = async () => {
    if (bulkTargets.length === 0) return
    if (!confirm(`Tạo ${bulkTargets.length} tài khoản cho nhân viên đang làm việc chưa có tài khoản?
` +
      'Tên đăng nhập = số CCCD, mật khẩu mặc định 8888V75, bắt buộc đổi ở lần đăng nhập đầu.')) return
    setError(null); setInfo(null)
    let ok = 0
    const fails: string[] = []
    for (const [i, e] of bulkTargets.entries()) {
      setBulkProgress(`${i + 1}/${bulkTargets.length}`)
      try {
        await adminCreateUser({ cccd: e.cccd, role: 'user', department_id: e.department_id ?? undefined, employee_id: e.id })
        ok++
      } catch (err) {
        fails.push(`${e.ho_ten} (${e.cccd}): ${err instanceof Error ? err.message : 'lỗi'}`)
      }
    }
    setBulkProgress(null)
    setInfo(`Đã tạo ${ok}/${bulkTargets.length} tài khoản nhân viên (đăng nhập bằng CCCD, mật khẩu mặc định 8888V75).`)
    if (fails.length) setError(`Không tạo được ${fails.length} tài khoản: ${fails.slice(0, 5).join('; ')}${fails.length > 5 ? '…' : ''}`)
    await reload()
  }

  const onConfirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true); setError(null); setInfo(null)
    try {
      const resp = await adminDeleteUser(deleteTarget.id)
      setInfo(resp.message)
      setDeleteTarget(null)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xóa tài khoản thất bại.')
    } finally {
      setDeleting(false)
    }
  }

  const onConfirmResetPassword = async () => {
    if (!resetTarget) return
    setResetting(true); setError(null); setInfo(null)
    try {
      const resp = await adminResetPassword(resetTarget.id)
      setInfo(
        `Đã reset mật khẩu user ${resp.cccd} về mặc định 8888V75. ` +
        'User sẽ phải đổi mật khẩu khi đăng nhập lần kế tiếp.',
      )
      setResetTarget(null)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset mật khẩu thất bại.')
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-primary" /> Tài khoản &amp; Phân quyền
          </h1>
          <p className="text-sm text-muted-foreground">
            Chỉ admin_he_thong. Nút <KeyRound className="inline h-3 w-3" /> reset mật khẩu về mặc định <code>8888V75</code>;
            nút <UserPlus className="inline h-3 w-3" /> tạo tài khoản mới;
            nút <Trash2 className="inline h-3 w-3 text-destructive" /> xóa tài khoản vĩnh viễn.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2 shrink-0">
          <Button variant="outline" onClick={onBulkCreate} disabled={!!bulkProgress || bulkTargets.length === 0}
            className="flex items-center gap-2"
            title="Tạo tài khoản (CCCD + mật khẩu 8888V75) cho mọi nhân viên đang làm việc chưa có tài khoản">
            {bulkProgress ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
            {bulkProgress ? `Đang tạo ${bulkProgress}` : `Tạo TK cho NV chưa có (${bulkTargets.length})`}
          </Button>
          <Button onClick={onOpenCreate} className="flex items-center gap-2">
            <UserPlus className="h-4 w-4" /> Thêm tài khoản
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {info && (
        <Alert variant="success">
          <AlertTitle>Thành công</AlertTitle>
          <AlertDescription>{info}</AlertDescription>
        </Alert>
      )}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>CCCD</TableHead>
            <TableHead>Họ tên</TableHead>
            <TableHead>Phòng ban</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Trạng thái</TableHead>
            <TableHead>Đăng nhập sai</TableHead>
            <TableHead>Bắt đổi MK</TableHead>
            <TableHead className="text-right">Thao tác</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <TableRowSkeleton cols={8} rows={5} />
          ) : users.length === 0 ? (
            <TableEmpty colSpan={8} />
          ) : users.map(u => {
            const emp = empByCccd.get(u.cccd)
            const lockText = u.locked_until && new Date(u.locked_until) > new Date()
              ? `Khoá đến ${new Date(u.locked_until).toLocaleTimeString('vi-VN')}`
              : `${u.failed_attempts} lần`
            return (
              <TableRow key={u.id}>
                <TableCell className="font-mono text-xs">{u.cccd}</TableCell>
                <TableCell className="font-medium">{emp?.ho_ten ?? '—'}</TableCell>
                <TableCell className="text-sm">
                  {u.department_id ? (deptMap.get(u.department_id)?.name ?? '—') : '—'}
                </TableCell>
                <TableCell>
                  <Badge variant={u.role === 'admin_he_thong' ? 'destructive' : 'info'}>
                    {ROLE_LABEL[u.role]}
                  </Badge>
                </TableCell>
                <TableCell>
                  {u.is_active
                    ? <Badge variant="success">Hoạt động</Badge>
                    : <Badge variant="secondary">Vô hiệu</Badge>}
                </TableCell>
                <TableCell className="text-xs">{lockText}</TableCell>
                <TableCell>
                  {u.must_change_password
                    ? <Badge variant="warning">Có</Badge>
                    : <Badge variant="secondary">Không</Badge>}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    {(u.failed_attempts > 0 || u.locked_until) && (
                      <Button size="sm" variant="outline" onClick={() => onResetLockout(u)} title="Reset khoá tài khoản">
                        <RotateCcw className="h-3 w-3" />
                      </Button>
                    )}
                    {/* Reset password — không cho admin reset chính mình */}
                    {u.id !== myId && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setResetTarget(u)}
                        title="Reset mật khẩu về 8888V75"
                      >
                        <KeyRound className="h-3 w-3" />
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => onEdit(u)}>
                      <Pencil className="h-3 w-3" />
                    </Button>
                    {/* Xóa user — không cho xóa chính mình */}
                    {u.id !== myId && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setDeleteTarget(u)}
                        title="Xóa tài khoản"
                        className="text-destructive hover:bg-destructive hover:text-destructive-foreground"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>

      {/* Confirm delete user dialog */}
      <Dialog open={deleteTarget !== null} onOpenChange={(o) => { if (!o) setDeleteTarget(null) }}>
        <DialogContent onClose={() => setDeleteTarget(null)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" /> Xác nhận xóa tài khoản
            </DialogTitle>
            <DialogDescription>
              Hành động này sẽ xóa vĩnh viễn tài khoản khỏi hệ thống (Auth + DB).
              <strong> Không thể hoàn tác.</strong>
            </DialogDescription>
          </DialogHeader>
          {deleteTarget && (
            <div className="space-y-3 py-2">
              <div className="rounded-md bg-muted p-3 text-sm space-y-1">
                <div><span className="text-muted-foreground">CCCD:</span> <code>{deleteTarget.cccd}</code></div>
                <div>
                  <span className="text-muted-foreground">Họ tên:</span>{' '}
                  <strong>{empByCccd.get(deleteTarget.cccd)?.ho_ten ?? '—'}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Role:</span>{' '}
                  <Badge variant={deleteTarget.role === 'admin_he_thong' ? 'destructive' : 'info'}>
                    {ROLE_LABEL[deleteTarget.role]}
                  </Badge>
                </div>
              </div>
              <Alert variant="destructive">
                <AlertTitle>Cảnh báo</AlertTitle>
                <AlertDescription>
                  Dữ liệu chấm công, bảng lương, nhật ký liên quan đến tài khoản này sẽ
                  <strong> không bị xóa</strong> (chỉ mất thông tin đăng nhập).
                  Nếu muốn vô hiệu hóa tạm thời, hãy dùng nút Sửa và tắt <em>Tài khoản hoạt động</em>.
                </AlertDescription>
              </Alert>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Huỷ
            </Button>
            <Button type="button" variant="destructive" onClick={onConfirmDelete} disabled={deleting}>
              {deleting ? 'Đang xóa...' : 'Xác nhận xóa vĩnh viễn'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm reset password dialog */}
      <Dialog open={resetTarget !== null} onOpenChange={(o) => { if (!o) setResetTarget(null) }}>
        <DialogContent onClose={() => setResetTarget(null)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-primary" /> Xác nhận reset mật khẩu
            </DialogTitle>
            <DialogDescription>
              Mật khẩu sẽ được đặt về <code>8888V75</code>. User phải đổi mật khẩu khi đăng nhập lần kế tiếp.
              Đồng thời bộ đếm khoá (failed_attempts + locked_until) cũng được xoá.
            </DialogDescription>
          </DialogHeader>
          {resetTarget && (
            <div className="space-y-3 py-2">
              <div className="rounded-md bg-muted p-3 text-sm space-y-1">
                <div><span className="text-muted-foreground">CCCD:</span> <code>{resetTarget.cccd}</code></div>
                <div>
                  <span className="text-muted-foreground">Họ tên:</span>{' '}
                  <strong>{empByCccd.get(resetTarget.cccd)?.ho_ten ?? '—'}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Role:</span>{' '}
                  <Badge variant={resetTarget.role === 'admin_he_thong' ? 'destructive' : 'info'}>
                    {ROLE_LABEL[resetTarget.role]}
                  </Badge>
                </div>
              </div>
              <Alert variant="warning">
                <AlertTitle>Lưu ý</AlertTitle>
                <AlertDescription>
                  Hãy thông báo cho user mật khẩu mới trước khi reset. Hành động này không thể hoàn tác.
                </AlertDescription>
              </Alert>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setResetTarget(null)} disabled={resetting}>
              Huỷ
            </Button>
            <Button type="button" onClick={onConfirmResetPassword} disabled={resetting}>
              {resetting ? 'Đang reset...' : 'Xác nhận reset'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openForm} onOpenChange={setOpenForm}>
        <DialogContent onClose={() => setOpenForm(false)}>
          <DialogHeader>
            <DialogTitle>Cập nhật tài khoản {form?.cccd}</DialogTitle>
            <DialogDescription>
              Đổi role, phòng ban, kích hoạt/vô hiệu hoá hoặc bắt buộc đổi mật khẩu lần sau.
            </DialogDescription>
          </DialogHeader>

          {form && (
            <UserEditForm
              form={form}
              setForm={setForm as (f: FormState) => void}
              departments={departments}
              onClose={() => setOpenForm(false)}
              onSubmit={onSubmit}
              submitting={submitting}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog tạo tài khoản mới */}
      <Dialog open={openCreate} onOpenChange={(o) => { if (!o) setOpenCreate(false) }}>
        <DialogContent onClose={() => setOpenCreate(false)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" /> Tạo tài khoản mới
            </DialogTitle>
            <DialogDescription>
              Tạo tài khoản Supabase Auth + hồ sơ user. Mật khẩu mặc định <code>8888V75</code>;
              user phải đổi MK ở lần đăng nhập đầu tiên.
            </DialogDescription>
          </DialogHeader>
          <CreateUserForm
            form={createForm}
            setForm={setCreateForm}
            departments={departments}
            freeEmployees={freeEmployees}
            onClose={() => setOpenCreate(false)}
            onSubmit={onCreateSubmit}
            submitting={creating}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
