import { useCallback, useEffect, useState } from 'react'
import { Search, Trash2, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { cn, errorText } from '@/lib/utils'
import { InternalLayout } from '@dangbo/components/InternalLayout'
import { Modal } from '@dangbo/components/Modal'
import { useParty } from '@dangbo/lib/PartyContext'
import {
  MEMBER_STATUS_LABEL, POSITION_LABEL, ROLE_LABEL, addMember, addRole, listMembers, listRoles,
  removeMember, revokeRole, saveBranch, updateMember, userDirectory,
  type DirectoryUser, type MemberStatus, type PartyMember, type PartyPosition, type PartyRole, type PartyRoleRow,
} from '@dangbo/lib/party'

type Tab = 'members' | 'roles' | 'branches'

/** Quản trị dữ liệu nền Đảng bộ — admin kỹ thuật + Đảng ủy V75. */
export default function AdminPage() {
  const party = useParty()
  const [tab, setTab] = useState<Tab>('members')

  if (!party.loading && !party.isAdmin && !party.isDangUy) {
    return <InternalLayout><p className="text-sm text-muted-foreground">Chỉ Đảng ủy V75 và quản trị hệ thống được vào trang này.</p></InternalLayout>
  }

  return (
    <InternalLayout>
      <h1 className="border-b-2 border-party-gold pb-2 text-xl font-bold text-party-red">Quản trị Đảng bộ</h1>
      <div className="mt-4 flex gap-1 border-b" role="tablist">
        {([['members', 'Đảng viên'], ['roles', 'Cấp ủy & vai trò'], ['branches', 'Chi bộ']] as [Tab, string][]).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)}
            className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium',
              tab === v ? 'border-party-red text-party-red' : 'border-transparent text-muted-foreground hover:text-foreground')}>{l}</button>
        ))}
      </div>
      <div className="mt-4">
        {tab === 'members' && <MembersTab />}
        {tab === 'roles' && <RolesTab />}
        {tab === 'branches' && <BranchesTab />}
      </div>
    </InternalLayout>
  )
}

// ---------------------------------------------------------------- Đảng viên
function MembersTab() {
  const party = useParty()
  const [rows, setRows] = useState<PartyMember[]>([])
  const [branch, setBranch] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    try { setRows(await listMembers()) } catch (e) { setError(errorText(e, 'Không tải được danh sách đảng viên.')) }
  }, [])
  useEffect(() => { void load() }, [load])

  const name = (id: string) => party.branches.find((b) => b.id === id)?.name ?? '—'
  const shown = rows.filter((r) => !branch || r.branch_id === branch)

  const patch = async (id: string, p: Parameters<typeof updateMember>[1]) => {
    setError(null)
    try { await updateMember(id, p); await load() } catch (e) { setError(errorText(e, 'Không lưu được.')) }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Lọc chi bộ" className="w-auto" value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">Tất cả chi bộ ({rows.length})</option>
          {party.branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({rows.filter((r) => r.branch_id === b.id).length})</option>)}
        </Select>
        <Button className="ml-auto" onClick={() => setAdding(true)}><UserPlus className="mr-1 h-4 w-4" /> Thêm đảng viên</Button>
      </div>
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      <div className="overflow-x-auto rounded-lg border bg-white">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-party-bg text-left text-xs uppercase text-muted-foreground">
            <tr><th className="px-3 py-2">Họ tên</th><th className="px-3 py-2">Mã đảng viên</th><th className="px-3 py-2">Chi bộ</th>
              <th className="px-3 py-2">Đảng tịch</th><th className="px-3 py-2">Ngày vào Đảng</th><th className="px-3 py-2" /></tr>
          </thead>
          <tbody className="divide-y">
            {shown.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">Chưa có đảng viên.</td></tr>}
            {shown.map((m) => (
              <tr key={m.id}>
                <td className="px-3 py-2 font-medium">{m.full_name}</td>
                <td className="px-3 py-2">
                  <Input className="h-8 w-32" defaultValue={m.party_code ?? ''} aria-label={`Mã đảng viên của ${m.full_name}`}
                    onBlur={(e) => { const v = e.target.value.trim(); if (v !== (m.party_code ?? '')) void patch(m.id, { party_code: v || null }) }} />
                </td>
                <td className="px-3 py-2">
                  <Select className="h-8" value={m.branch_id} aria-label={`Chi bộ của ${m.full_name}`}
                    onChange={(e) => void patch(m.id, { branch_id: e.target.value })}>
                    {party.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </Select>
                </td>
                <td className="px-3 py-2">
                  <Select className="h-8" value={m.status} aria-label={`Đảng tịch của ${m.full_name}`}
                    onChange={(e) => void patch(m.id, { status: e.target.value as MemberStatus })}>
                    {(Object.keys(MEMBER_STATUS_LABEL) as MemberStatus[]).map((s) => <option key={s} value={s}>{MEMBER_STATUS_LABEL[s]}</option>)}
                  </Select>
                </td>
                <td className="px-3 py-2">
                  <Input type="date" className="h-8 w-40" defaultValue={m.joined_at ?? ''} aria-label={`Ngày vào Đảng của ${m.full_name}`}
                    onBlur={(e) => { const v = e.target.value || null; if (v !== m.joined_at) void patch(m.id, { joined_at: v }) }} />
                </td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className="rounded p-1 text-red-700 hover:bg-red-50" aria-label={`Xoá ${m.full_name} khỏi danh sách`}
                    onClick={async () => {
                      if (!window.confirm(`Xoá ${m.full_name} khỏi danh sách đảng viên (${name(m.branch_id)})?`)) return
                      try { await removeMember(m.id); await load() } catch (e) { setError(errorText(e, 'Không xoá được.')) }
                    }}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AddMemberDialog open={adding} onClose={() => setAdding(false)} defaultBranch={branch || party.branches[0]?.id || ''}
        onAdded={async () => { await load(); await party.reload() }} />
    </div>
  )
}

function UserPicker({ value, onPick }: { value: DirectoryUser | null; onPick: (u: DirectoryUser) => void }) {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<DirectoryUser[]>([])
  const [error, setError] = useState<string | null>(null)
  const search = async () => {
    setError(null)
    try { setRows(await userDirectory(q.trim())) } catch (e) { setError(errorText(e, 'Không tìm được.')) }
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input placeholder="Họ tên hoặc 4 số cuối CCCD" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search() } }} />
        <Button type="button" variant="outline" onClick={() => void search()}><Search className="h-4 w-4" /></Button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {value && <p className="text-sm">Đã chọn: <b>{value.ho_ten}</b> · {value.department_name ?? '—'} · CCCD {value.cccd_tail}</p>}
      {rows.length > 0 && (
        <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
          {rows.map((u) => (
            <li key={u.user_id}>
              <button type="button" onClick={() => onPick(u)}
                className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted', value?.user_id === u.user_id && 'bg-red-50')}>
                <span className="flex-1"><b>{u.ho_ten}</b> <span className="text-muted-foreground">· {u.department_name ?? '—'} · {u.cccd_tail}</span></span>
                {u.member_id && <span className="rounded bg-slate-100 px-1.5 text-xs">đã là đảng viên</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AddMemberDialog({ open, onClose, defaultBranch, onAdded }: { open: boolean; onClose: () => void; defaultBranch: string; onAdded: () => Promise<void> }) {
  const party = useParty()
  const [user, setUser] = useState<DirectoryUser | null>(null)
  const [branch, setBranch] = useState(defaultBranch)
  const [code, setCode] = useState('')
  const [status, setStatus] = useState<MemberStatus>('chinh_thuc')
  const [joined, setJoined] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) { setUser(null); setBranch(defaultBranch); setCode(''); setStatus('chinh_thuc'); setJoined(''); setError(null) } }, [open, defaultBranch])

  const save = async () => {
    if (!user) { setError('Chưa chọn tài khoản.'); return }
    if (user.member_id) { setError('Người này đã là đảng viên — sửa chi bộ trong danh sách.'); return }
    setSaving(true); setError(null)
    try { await addMember({ user_id: user.user_id, branch_id: branch, party_code: code, status, joined_at: joined || null }); await onAdded(); onClose() }
    catch (e) { setError(errorText(e, 'Không thêm được.')) } finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Thêm đảng viên" size="lg"
      footer={<><Button variant="outline" onClick={onClose}>Huỷ</Button><Button onClick={save} disabled={saving}>{saving ? 'Đang lưu…' : 'Thêm'}</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Chọn từ tài khoản Hệ thống V75. Người chưa có tài khoản: nhờ quản trị tạo ở web lương trước.</p>
        <UserPicker value={user} onPick={setUser} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="m-branch">Chi bộ</Label>
            <Select id="m-branch" value={branch} onChange={(e) => setBranch(e.target.value)}>
              {party.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select></div>
          <div className="space-y-1"><Label htmlFor="m-code">Mã đảng viên (số thẻ)</Label>
            <Input id="m-code" value={code} maxLength={30} onChange={(e) => setCode(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="m-status">Đảng tịch</Label>
            <Select id="m-status" value={status} onChange={(e) => setStatus(e.target.value as MemberStatus)}>
              {(Object.keys(MEMBER_STATUS_LABEL) as MemberStatus[]).map((s) => <option key={s} value={s}>{MEMBER_STATUS_LABEL[s]}</option>)}
            </Select></div>
          <div className="space-y-1"><Label htmlFor="m-joined">Ngày vào Đảng</Label>
            <Input id="m-joined" type="date" value={joined} onChange={(e) => setJoined(e.target.value)} /></div>
        </div>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- Vai trò
function RolesTab() {
  const party = useParty()
  const [rows, setRows] = useState<PartyRoleRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const load = useCallback(async () => {
    try { setRows(await listRoles()) } catch (e) { setError(errorText(e, 'Không tải được vai trò.')) }
  }, [])
  useEffect(() => { void load() }, [load])

  return (
    <div className="space-y-3">
      <div className="flex items-center">
        <p className="text-sm text-muted-foreground">Cấp ủy chi bộ được đăng thông báo và kiểm tra bài của chi bộ mình. Đảng ủy V75 quản lý mọi chi bộ.</p>
        <Button className="ml-auto shrink-0" onClick={() => setOpen(true)}><UserPlus className="mr-1 h-4 w-4" /> Gán vai trò</Button>
      </div>
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      <div className="overflow-x-auto rounded-lg border bg-white">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-party-bg text-left text-xs uppercase text-muted-foreground">
            <tr><th className="px-3 py-2">Họ tên</th><th className="px-3 py-2">Vai trò</th><th className="px-3 py-2">Chức vụ</th><th className="px-3 py-2">Chi bộ</th><th /></tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">Chưa gán vai trò nào.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 font-medium">{r.ho_ten}</td>
                <td className="px-3 py-2">{ROLE_LABEL[r.role]}</td>
                <td className="px-3 py-2">{r.position ? POSITION_LABEL[r.position] : '—'}</td>
                <td className="px-3 py-2">{r.branch_name ?? 'Toàn Đảng bộ'}</td>
                <td className="px-3 py-2 text-right">
                  {(party.isAdmin || r.role === 'chi_uy') && (
                    <button type="button" className="rounded p-1 text-red-700 hover:bg-red-50" aria-label={`Thu hồi vai trò của ${r.ho_ten}`}
                      onClick={async () => {
                        if (!window.confirm(`Thu hồi vai trò ${ROLE_LABEL[r.role]} của ${r.ho_ten}?`)) return
                        try { await revokeRole(r.id); await load(); await party.reload() } catch (e) { setError(errorText(e, 'Không thu hồi được.')) }
                      }}><Trash2 className="h-4 w-4" /></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AddRoleDialog open={open} onClose={() => setOpen(false)} onAdded={async () => { await load(); await party.reload() }} />
    </div>
  )
}

function AddRoleDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => Promise<void> }) {
  const party = useParty()
  const [user, setUser] = useState<DirectoryUser | null>(null)
  const [role, setRole] = useState<PartyRole>('chi_uy')
  const [branch, setBranch] = useState('')
  const [position, setPosition] = useState<PartyPosition>('chi_uy_vien')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) { setUser(null); setRole('chi_uy'); setBranch(party.branches[0]?.id ?? ''); setPosition('chi_uy_vien'); setError(null) } }, [open, party.branches])

  const save = async () => {
    if (!user) { setError('Chưa chọn tài khoản.'); return }
    setSaving(true); setError(null)
    try {
      await addRole({ user_id: user.user_id, role, branch_id: role === 'chi_uy' ? branch : null, position: role === 'chi_uy' ? position : null })
      await onAdded(); onClose()
    } catch (e) { setError(errorText(e, 'Không gán được.')) } finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Gán vai trò Đảng" size="lg"
      footer={<><Button variant="outline" onClick={onClose}>Huỷ</Button><Button onClick={save} disabled={saving}>{saving ? 'Đang lưu…' : 'Gán'}</Button></>}>
      <div className="space-y-3">
        <UserPicker value={user} onPick={setUser} />
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label htmlFor="r-role">Vai trò</Label>
            <Select id="r-role" value={role} onChange={(e) => setRole(e.target.value as PartyRole)}>
              <option value="chi_uy">{ROLE_LABEL.chi_uy}</option>
              {party.isAdmin && <option value="dang_uy_v75">{ROLE_LABEL.dang_uy_v75}</option>}
            </Select></div>
          {role === 'chi_uy' && (
            <>
              <div className="space-y-1"><Label htmlFor="r-branch">Chi bộ</Label>
                <Select id="r-branch" value={branch} onChange={(e) => setBranch(e.target.value)}>
                  {party.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select></div>
              <div className="space-y-1"><Label htmlFor="r-pos">Chức vụ</Label>
                <Select id="r-pos" value={position} onChange={(e) => setPosition(e.target.value as PartyPosition)}>
                  {(Object.keys(POSITION_LABEL) as PartyPosition[]).map((p) => <option key={p} value={p}>{POSITION_LABEL[p]}</option>)}
                </Select></div>
            </>
          )}
        </div>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- Chi bộ
function BranchesTab() {
  const party = useParty()
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState({ code: '', name: '' })

  const save = async (b: Parameters<typeof saveBranch>[0]) => {
    setError(null)
    try { await saveBranch(b); await party.reload() } catch (e) { setError(errorText(e, 'Không lưu được chi bộ.')) }
  }

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      <div className="overflow-x-auto rounded-lg border bg-white">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-party-bg text-left text-xs uppercase text-muted-foreground">
            <tr><th className="px-3 py-2">Mã</th><th className="px-3 py-2">Tên chi bộ</th><th className="px-3 py-2">Thứ tự</th><th className="px-3 py-2">Hoạt động</th></tr>
          </thead>
          <tbody className="divide-y">
            {party.branches.map((b) => (
              <tr key={b.id}>
                <td className="px-3 py-2 font-mono text-xs">{b.code}</td>
                <td className="px-3 py-2">
                  <Input className="h-8" defaultValue={b.name} aria-label={`Tên chi bộ ${b.code}`}
                    onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== b.name) void save({ ...b, name: v }) }} />
                </td>
                <td className="px-3 py-2">
                  <Input type="number" className="h-8 w-20" defaultValue={b.sort} aria-label={`Thứ tự ${b.code}`}
                    onBlur={(e) => { const v = Number(e.target.value); if (v !== b.sort) void save({ ...b, sort: v }) }} />
                </td>
                <td className="px-3 py-2">
                  <input type="checkbox" className="h-4 w-4 accent-red-700" checked={b.is_active} aria-label={`Chi bộ ${b.code} đang hoạt động`}
                    onChange={(e) => void save({ ...b, is_active: e.target.checked })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-white p-3">
        <div className="space-y-1"><Label htmlFor="b-code">Mã (chữ in hoa, số)</Label>
          <Input id="b-code" className="w-32" value={draft.code} maxLength={20} onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value.toUpperCase() }))} /></div>
        <div className="min-w-[16rem] flex-1 space-y-1"><Label htmlFor="b-name">Tên chi bộ</Label>
          <Input id="b-name" value={draft.name} maxLength={200} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} /></div>
        <Button onClick={async () => {
          if (!/^[A-Z0-9_]{1,20}$/.test(draft.code) || !draft.name.trim()) { setError('Mã chỉ gồm chữ in hoa/số/_ và phải có tên.'); return }
          await save({ code: draft.code, name: draft.name, sort: party.branches.length + 1, is_active: true }); setDraft({ code: '', name: '' })
        }}>Thêm chi bộ</Button>
      </div>
    </div>
  )
}
