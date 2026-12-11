/** Module 10 — lập/sửa đợt kiểm kê: thông tin, Hội đồng và Tổ kiểm kê. */
import { useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Field, Modal } from '@/components/assets/common'
import { DUTY_LABEL, UNITS, UNIT_LABEL, assetError, isoToday, saveSession, type Duty, type InvMember, type InvSession, type Person, type UnitCode } from '@/lib/assets'

export function InventorySessionForm({ session, members, people, onClose, onSaved }: {
  session: InvSession | null; members: InvMember[]; people: Person[]; onClose: () => void; onSaved: (id: string) => void
}) {
  const year = Number(isoToday().slice(0, 4))
  const [f, setF] = useState({
    name: session?.name ?? `Kiểm kê tài sản năm ${year}`, year: String(session?.year ?? year), count_date: session?.count_date ?? `${year}-12-31`,
    start_date: session?.start_date ?? isoToday(), end_date: session?.end_date ?? `${year}-12-31`,
    decision_no: session?.decision_no ?? '', decision_date: session?.decision_date ?? '', note: session?.note ?? '',
  })
  const [list, setList] = useState<InvMember[]>(members)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string) => setF(p => ({ ...p, [k]: v }))
  const patch = (i: number, p: Partial<InvMember>) => setList(l => l.map((m, j) => (j === i ? { ...m, ...p } : m)))
  const locked = !!session && session.status !== 'chuan_bi'

  const pick = (i: number, id: string) => {
    const p = people.find(x => x.employee_id === id)
    if (p) patch(i, { user_id: p.user_id, full_name: p.ho_ten, position: p.chuc_vu ?? p.dept_name })
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (list.some(m => !m.full_name.trim())) { setErr('Có thành viên chưa chọn người.'); return }
    if (f.end_date < f.start_date) { setErr('Ngày kết thúc phải sau ngày bắt đầu.'); return }
    setBusy(true); setErr(null)
    try { onSaved(await saveSession(session?.id ?? null, { ...f, year: Number(f.year), members: list })) }
    catch (x) { setErr(assetError(x)) } finally { setBusy(false) }
  }

  return (
    <Modal title={session ? 'Sửa đợt kiểm kê' : 'Lập đợt kiểm kê'} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Đóng</Button><Button type="submit" form="inv-form" disabled={busy}>Lưu</Button></>}>
      <form id="inv-form" onSubmit={submit} className="space-y-4">
        {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tên đợt" required full><Input required value={f.name} onChange={e => set('name', e.target.value)} /></Field>
          <Field label="Năm" required><Input required type="number" disabled={!!session} value={f.year} onChange={e => set('year', e.target.value)} /></Field>
          <Field label="Thời điểm kiểm kê" required><Input required type="date" disabled={locked} value={f.count_date} onChange={e => set('count_date', e.target.value)} /></Field>
          <Field label="Từ ngày" required><Input required type="date" disabled={locked} value={f.start_date} onChange={e => set('start_date', e.target.value)} /></Field>
          <Field label="Đến ngày" required><Input required type="date" value={f.end_date} onChange={e => set('end_date', e.target.value)} /></Field>
          <Field label="Số quyết định kiểm kê"><Input value={f.decision_no} onChange={e => set('decision_no', e.target.value)} /></Field>
          <Field label="Ngày quyết định"><Input type="date" value={f.decision_date} onChange={e => set('decision_date', e.target.value)} /></Field>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between"><h4 className="font-semibold">Hội đồng và Tổ kiểm kê</h4>
            <Button type="button" size="sm" variant="outline" onClick={() => setList(l => [...l, { user_id: null, full_name: '', position: null, duty: 'uy_vien', unit_code: null }])}><Plus className="mr-1 h-4 w-4" />Thêm người</Button></div>
          <p className="mb-2 text-xs text-muted-foreground">Người được thêm quét QR và ghi phiếu được trong phạm vi đã chọn. Người chưa có tài khoản chỉ hiện tên trên biên bản.</p>
          <ul className="space-y-2">{list.map((m, i) => (
            <li key={i} className="grid gap-2 rounded border p-2 sm:grid-cols-[1fr_11rem_11rem_auto]">
              <div>
                <Select aria-label="Thành viên" value={people.find(p => p.ho_ten === m.full_name && p.user_id === m.user_id)?.employee_id ?? ''} onChange={e => pick(i, e.target.value)}>
                  <option value="">{m.full_name || 'Chọn người'}</option>{people.map(p => <option key={p.employee_id} value={p.employee_id}>{p.ho_ten}{p.dept_name ? ` – ${p.dept_name}` : ''}</option>)}</Select>
                {m.full_name && !m.user_id && <p className="text-xs text-amber-700 dark:text-amber-400">Chưa có tài khoản</p>}
              </div>
              <Select aria-label="Nhiệm vụ" value={m.duty} onChange={e => patch(i, { duty: e.target.value as Duty })}>{Object.entries(DUTY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              <Select aria-label="Phạm vi" value={m.unit_code ?? ''} onChange={e => patch(i, { unit_code: (e.target.value || null) as UnitCode | null })}><option value="">Cả 3 phòng</option>{UNITS.map(u => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</Select>
              <Button type="button" size="icon" variant="ghost" aria-label="Bỏ thành viên" onClick={() => setList(l => l.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </li>))}</ul>
        </div>
      </form>
    </Modal>
  )
}
