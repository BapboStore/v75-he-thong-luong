/**
 * Lịch sử công tác của 1 NV (v0.39, migration 036) — hiện trong hộp sửa NV.
 * Mỗi mốc "từ tháng X thuộc phòng Y"; bảng lương/chấm công tháng nào lấy NV
 * theo phòng của tháng đó. Admin thêm mốc (kể cả lùi về quá khứ) hoặc xoá mốc
 * nhập nhầm; phòng hiện tại của NV tự cập nhật theo lịch sử.
 */
import { useCallback, useEffect, useState } from 'react'
import { History, Loader2, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { deleteDeptHistory, listDeptHistory, transferEmployee } from '@/lib/api'
import type { Department, EmployeeDeptHistory } from '@/lib/types'

const errMsg = (e: unknown, f: string) => (e as { message?: string })?.message ?? f

const fmtMonth = (iso: string) => (iso <= '2000-01-01' ? 'Từ đầu' : `T${Number(iso.slice(5, 7))}/${iso.slice(0, 4)}`)

function thisMonth(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()).slice(0, 7)
}

export function DeptHistoryPanel({ employeeId, departments, canEdit, onChanged }: {
  employeeId: string
  departments: Department[]
  canEdit: boolean
  /** Gọi sau khi thêm/xoá mốc — phòng hiện tại của NV có thể đã đổi */
  onChanged?: () => void
}) {
  const [rows, setRows] = useState<EmployeeDeptHistory[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dept, setDept] = useState('')
  const [from, setFrom] = useState(thisMonth())

  const load = useCallback(async () => {
    setLoading(true)
    try { setRows(await listDeptHistory(employeeId)); setError(null) }
    catch (e) { setError(errMsg(e, 'Không tải được lịch sử công tác.')) }
    finally { setLoading(false) }
  }, [employeeId])

  useEffect(() => { void load() }, [load])

  const name = (id: string) => departments.find(d => d.id === id)?.name ?? '—'

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setError(null)
    try { await fn(); await load(); onChanged?.() }
    catch (e) { setError(errMsg(e, 'Thao tác thất bại.')) }
    finally { setBusy(null) }
  }

  return (
    <div className="space-y-2 rounded-md border p-3 md:col-span-2">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <History className="h-4 w-4 text-primary" /> Lịch sử công tác
      </div>
      <p className="text-xs text-muted-foreground">
        Bảng lương và chấm công tháng nào lấy nhân viên theo phòng của tháng đó — chuyển phòng không làm mất các tháng cũ. Tài khoản đăng nhập (vai trò Nhân viên) tự đổi phòng theo khi đến tháng chuyển.
      </p>
      {loading ? (
        <p className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Đang tải…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có lịch sử — dùng phòng hiện tại.</p>
      ) : (
        <ul className="divide-y text-sm">
          {rows.map(r => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
              <span>
                <span className="inline-block w-24 font-mono text-xs">{fmtMonth(r.from_month)}</span>
                <span className="font-medium">{name(r.department_id)}</span>
                {r.note && <span className="ml-2 text-xs text-muted-foreground">{r.note}</span>}
              </span>
              {canEdit && rows.length > 1 && (
                <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Xoá mốc này" disabled={!!busy}
                  onClick={() => { if (confirm(`Xoá mốc ${fmtMonth(r.from_month)} – ${name(r.department_id)}?`)) void run(r.id, () => deleteDeptHistory(r.id)) }}>
                  {busy === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5 text-destructive" />}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-2">
          <Select value={dept} onChange={e => setDept(e.target.value)} className="min-w-[200px] flex-1" aria-label="Phòng mới">
            <option value="">— Chuyển sang phòng —</option>
            {departments.filter(d => d.is_active).map(d => <option key={d.id} value={d.id}>{d.code} – {d.name}</option>)}
          </Select>
          <span className="text-xs text-muted-foreground">từ tháng</span>
          <Input type="month" value={from} onChange={e => setFrom(e.target.value)} className="w-40" aria-label="Từ tháng" />
          <Button type="button" size="sm" variant="outline" disabled={!dept || !from || !!busy}
            onClick={() => void run('add', async () => { await transferEmployee(employeeId, dept, from); setDept('') })}>
            {busy === 'add' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />} Thêm mốc
          </Button>
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
