/**
 * TMS — Tab Phân quyền TMS + Tham số + hộp thoại Tuyến (điểm dừng, trạm)
 * và Biểu phí trạm thu phí (v0.43).
 */
import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  TMS_ROLE_LABEL, addTollFee, deleteTollFee, getRouteDetail, grantTmsRole, listTmsSettings,
  listTmsUserRoles, listTollFees, listUserDirectory, revokeTmsRole, saveRouteDetail, tmsErrorText,
  updateTmsSetting, type DirectoryUser, type FleetTeam, type Row, type TmsRole, type TmsUserRoleRow, type TollFee,
} from '@/lib/tms'
import { fmtVND } from '@/lib/utils'

// =============================================================
// Phân quyền TMS (TCHC)
// =============================================================

export function RolesTab({ teams, canEdit }: { teams: FleetTeam[]; canEdit: boolean }) {
  const [grants, setGrants] = useState<TmsUserRoleRow[]>([])
  const [users, setUsers] = useState<DirectoryUser[]>([])
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<{ user_id: string; role: TmsRole; department_id: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = async () => {
    setError(null)
    try {
      const [g, u] = await Promise.all([listTmsUserRoles(), listUserDirectory()])
      setGrants(g); setUsers(u)
    } catch (e) { setError(tmsErrorText(e, 'Không tải được phân quyền.')) }
  }
  useEffect(() => { reload() }, [])

  const userMap = useMemo(() => new Map(users.map(u => [u.user_id, u])), [users])
  const teamMap = useMemo(() => new Map(teams.map(t => [t.id, t.name])), [teams])
  const sorted = useMemo(() => [...grants].sort((a, b) =>
    (userMap.get(a.user_id)?.display_name ?? '').localeCompare(userMap.get(b.user_id)?.display_name ?? '', 'vi')), [grants, userMap])

  const onGrant = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form?.user_id) return
    setBusy(true); setError(null)
    try {
      await grantTmsRole(form.user_id, form.role, form.role === 'doi_xe' && form.department_id ? form.department_id : null)
      setForm(null); await reload()
    } catch (err) { setError(tmsErrorText(err, 'Cấp vai trò thất bại.')) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Vai trò TMS cấp thêm cho tài khoản, không đổi vai trò hệ thống lương. Lái xe không cần cấp — hệ thống tự nhận theo hồ sơ lái xe.
        Admin hệ thống luôn có mọi quyền TMS.
      </p>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {canEdit && (
        <Button onClick={() => setForm({ user_id: '', role: 'khkd', department_id: '' })}><Plus className="mr-1 h-4 w-4" /> Cấp vai trò</Button>
      )}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow><TableHead>Người dùng</TableHead><TableHead>Phòng</TableHead><TableHead>Vai trò TMS</TableHead><TableHead>Phạm vi</TableHead><TableHead /></TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 ? <TableEmpty colSpan={5} /> : sorted.map(g => (
              <TableRow key={g.id}>
                <TableCell className="font-medium">{userMap.get(g.user_id)?.display_name ?? g.user_id}</TableCell>
                <TableCell className="text-sm">{userMap.get(g.user_id)?.dept_name ?? '—'}</TableCell>
                <TableCell>{TMS_ROLE_LABEL[g.role]}</TableCell>
                <TableCell className="text-sm">{g.department_id ? teamMap.get(g.department_id) ?? 'Đội' : 'Toàn trung tâm'}</TableCell>
                <TableCell className="text-right">
                  {canEdit && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
                      if (!confirm('Thu hồi vai trò này?')) return
                      try { await revokeTmsRole(g.id); await reload() } catch (e) { setError(tmsErrorText(e, 'Thu hồi thất bại.')) }
                    }}><X className="mr-1 h-3 w-3" /> Thu hồi</Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!form} onOpenChange={o => { if (!o) setForm(null) }}>
        <DialogContent onClose={() => setForm(null)}>
          <DialogHeader><DialogTitle>Cấp vai trò TMS</DialogTitle></DialogHeader>
          {form && (
            <form onSubmit={onGrant} className="space-y-3">
              <div className="space-y-1"><Label>Người dùng *</Label>
                <Select value={form.user_id} onChange={e => setForm({ ...form, user_id: e.target.value })}>
                  <option value="">— Chọn —</option>
                  {users.map(u => <option key={u.user_id} value={u.user_id}>{u.display_name}{u.dept_code ? ` (${u.dept_code})` : ''}</option>)}
                </Select></div>
              <div className="space-y-1"><Label>Vai trò *</Label>
                <Select value={form.role} onChange={e => setForm({ ...form, role: e.target.value as TmsRole })}>
                  {Object.entries(TMS_ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select></div>
              {form.role === 'doi_xe' && (
                <div className="space-y-1"><Label>Phạm vi đội</Label>
                  <Select value={form.department_id} onChange={e => setForm({ ...form, department_id: e.target.value })}>
                    <option value="">Cả hai đội</option>
                    {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select></div>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>Huỷ</Button>
                <Button type="submit" disabled={busy || !form.user_id}>Cấp</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// =============================================================
// Tham số (TCHC sửa)
// =============================================================

export function SettingsTab({ canEdit }: { canEdit: boolean }) {
  const [rows, setRows] = useState<{ id: string; key: string; value: unknown; description: string | null }[]>([])
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const reload = async () => {
    try {
      const data = await listTmsSettings()
      setRows(data)
      setDraft(Object.fromEntries(data.map(r => [r.id, JSON.stringify(r.value)])))
    } catch (e) { setError(tmsErrorText(e, 'Không tải được tham số.')) }
  }
  useEffect(() => { reload() }, [])

  const onSave = async (id: string) => {
    setError(null); setSaved(null)
    let value: unknown
    try { value = JSON.parse(draft[id]) } catch { setError('Giá trị không hợp lệ (VD: 10, true, [30,15,7]).'); return }
    try { await updateTmsSetting(id, value); setSaved(id); await reload() } catch (e) { setError(tmsErrorText(e, 'Lưu thất bại.')) }
  }

  return (
    <div className="space-y-3">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Table>
        <TableHeader><TableRow><TableHead>Tham số</TableHead><TableHead>Giá trị</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {rows.map(r => (
            <TableRow key={r.id}>
              <TableCell>
                <div className="font-mono text-xs">{r.key}</div>
                <div className="text-sm text-muted-foreground">{r.description}</div>
              </TableCell>
              <TableCell className="w-48">
                <Input value={draft[r.id] ?? ''} disabled={!canEdit} onChange={e => setDraft(d => ({ ...d, [r.id]: e.target.value }))} />
              </TableCell>
              <TableCell className="text-right">
                {canEdit && <Button size="sm" variant="outline" onClick={() => onSave(r.id)}>{saved === r.id ? 'Đã lưu' : 'Lưu'}</Button>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

// =============================================================
// Tuyến: điểm dừng + trạm thu phí
// =============================================================

function OrderedPicker({ label, value, onChange, options }: {
  label: string; value: string[]; onChange: (v: string[]) => void; options: { value: string; label: string }[]
}) {
  const [pick, setPick] = useState('')
  const name = new Map(options.map(o => [o.value, o.label]))
  const move = (i: number, d: number) => {
    const v = [...value]; const j = i + d
    if (j < 0 || j >= v.length) return
    ;[v[i], v[j]] = [v[j], v[i]]; onChange(v)
  }
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <ol className="space-y-1">
        {value.map((id, i) => (
          <li key={`${id}-${i}`} className="flex items-center gap-2 rounded border px-2 py-1 text-sm">
            <span className="w-5 text-muted-foreground">{i + 1}.</span>
            <span className="flex-1">{name.get(id) ?? id}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => move(i, -1)}><ArrowUp className="h-3 w-3" /></Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => move(i, 1)}><ArrowDown className="h-3 w-3" /></Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => onChange(value.filter((_, k) => k !== i))}><X className="h-3 w-3" /></Button>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <Select value={pick} onChange={e => setPick(e.target.value)}>
          <option value="">— Chọn để thêm —</option>
          {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
        <Button type="button" variant="outline" disabled={!pick} onClick={() => { onChange([...value, pick]); setPick('') }}>Thêm</Button>
      </div>
    </div>
  )
}

export function RouteDetailDialog({ route, locations, tollStations, canEdit, onClose }: {
  route: Row | null; locations: Row[]; tollStations: Row[]; canEdit: boolean; onClose: () => void
}) {
  const [stops, setStops] = useState<string[]>([])
  const [tolls, setTolls] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!route) return
    setError(null)
    getRouteDetail(route.id).then(d => { setStops(d.stops); setTolls(d.tolls) })
      .catch(e => setError(tmsErrorText(e, 'Không tải được tuyến.')))
  }, [route])

  const onSave = async () => {
    if (!route) return
    if (new Set(tolls).size !== tolls.length) { setError('Một trạm thu phí bị chọn hai lần.'); return }
    setBusy(true); setError(null)
    try { await saveRouteDetail(route.id, stops, tolls); onClose() }
    catch (e) { setError(tmsErrorText(e, 'Lưu thất bại.')) } finally { setBusy(false) }
  }

  return (
    <Dialog open={!!route} onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent onClose={onClose}>
        <DialogHeader>
          <DialogTitle>Điểm dừng & trạm thu phí</DialogTitle>
          <DialogDescription>{route ? `${String(route.code)} – ${String(route.name)}` : ''}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <OrderedPicker label="Điểm dừng (theo thứ tự)" value={stops} onChange={canEdit ? setStops : () => {}}
            options={locations.map(l => ({ value: l.id, label: `${String(l.code)} – ${String(l.name)}` }))} />
          <OrderedPicker label="Trạm thu phí đi qua" value={tolls} onChange={canEdit ? setTolls : () => {}}
            options={tollStations.map(t => ({ value: t.id, label: `${String(t.code)} – ${String(t.name)}` }))} />
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Đóng</Button>
          {canEdit && <Button disabled={busy} onClick={onSave}>Lưu</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// =============================================================
// Biểu phí trạm thu phí theo nhóm xe
// =============================================================

export function TollFeesDialog({ station, canEdit, onClose }: { station: Row | null; canEdit: boolean; onClose: () => void }) {
  const [fees, setFees] = useState<TollFee[]>([])
  const [form, setForm] = useState({ toll_class: '1', fee: '', effective_from: '' })
  const [error, setError] = useState<string | null>(null)

  const reload = async (id: string) => {
    try { setFees(await listTollFees(id)) } catch (e) { setError(tmsErrorText(e, 'Không tải được biểu phí.')) }
  }
  useEffect(() => { if (station) { setError(null); reload(station.id) } }, [station])

  const onAdd = async () => {
    if (!station) return
    const fee = Number(form.fee.replace(/[.\s]/g, ''))
    if (!form.effective_from || !Number.isFinite(fee) || fee < 0) { setError('Nhập phí (đồng) và ngày áp dụng.'); return }
    setError(null)
    try {
      await addTollFee({ toll_station_id: station.id, toll_class: Number(form.toll_class), fee, effective_from: form.effective_from })
      setForm({ ...form, fee: '' }); await reload(station.id)
    } catch (e) { setError(tmsErrorText(e, 'Thêm thất bại.')) }
  }

  return (
    <Dialog open={!!station} onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent onClose={onClose}>
        <DialogHeader>
          <DialogTitle>Biểu phí</DialogTitle>
          <DialogDescription>{station ? `${String(station.code)} – ${String(station.name)}` : ''}</DialogDescription>
        </DialogHeader>
        <Table>
          <TableHeader><TableRow><TableHead>Nhóm xe</TableHead><TableHead className="text-right">Phí</TableHead><TableHead>Áp dụng từ</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {fees.length === 0 ? <TableEmpty colSpan={4} /> : fees.map(f => (
              <TableRow key={f.id}>
                <TableCell>Nhóm {f.toll_class}</TableCell>
                <TableCell className="text-right">{fmtVND(f.fee)}</TableCell>
                <TableCell>{f.effective_from.split('-').reverse().join('/')}</TableCell>
                <TableCell className="text-right">
                  {canEdit && (
                    <Button size="sm" variant="outline" onClick={async () => {
                      try { await deleteTollFee(f.id); if (station) await reload(station.id) } catch (e) { setError(tmsErrorText(e, 'Xoá thất bại.')) }
                    }}><Trash2 className="h-3 w-3 text-destructive" /></Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {canEdit && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Select value={form.toll_class} onChange={e => setForm({ ...form, toll_class: e.target.value })}>
              {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>Nhóm {n}</option>)}
            </Select>
            <Input placeholder="Phí (đồng)" inputMode="numeric" value={form.fee} onChange={e => setForm({ ...form, fee: e.target.value })} />
            <Input type="date" value={form.effective_from} onChange={e => setForm({ ...form, effective_from: e.target.value })} />
            <Button className="col-span-3" variant="outline" onClick={onAdd}><Plus className="mr-1 h-4 w-4" /> Thêm mức phí</Button>
          </div>
        )}
        {error && <Alert variant="destructive" className="mt-3"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter><Button variant="outline" onClick={onClose}>Đóng</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
