/**
 * /leave — Quản lý nghỉ phép (v0.25, migration 023).
 *
 * - Mọi NV: xem số dư phép năm (định mức/đã dùng/còn lại), gửi đơn
 *   (phép năm / ốm / việc riêng / khác), theo dõi + huỷ đơn pending.
 * - Trưởng phòng / admin: tab "Duyệt đơn" — duyệt/từ chối kèm ghi chú;
 *   đơn phép năm hiện số dư còn lại của NV; server chặn duyệt vượt định mức.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarDays, Check, CircleSlash, Plus, RotateCw, X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useAuth } from '@/contexts/AuthContext'
import {
  cancelLeaveRequest, createLeaveRequest, decideLeaveRequest,
  fetchLeaveBalance, listMyLeaveRequests, listPendingLeaveRequests,
  notifyPush, type LeaveRequestInput,
} from '@/lib/api'
import {
  LEAVE_STATUS_LABEL, LEAVE_TYPE_LABEL,
  type LeaveBalance, type LeaveRequest, type LeaveStatus, type LeaveType,
} from '@/lib/types'
import { errorText } from '@/lib/utils'

const LEAVE_TYPES = Object.keys(LEAVE_TYPE_LABEL) as LeaveType[]

function fmtDate(iso: string): string {
  return new Date(iso + 'T00:00:00').toLocaleDateString('vi-VN')
}

function StatusBadge({ status }: { status: LeaveStatus }) {
  const variant: 'warning' | 'success' | 'destructive' | 'secondary' = (
    status === 'pending' ? 'warning' :
    status === 'approved' ? 'success' :
    status === 'rejected' ? 'destructive' : 'secondary'
  )
  return <Badge variant={variant}>{LEAVE_STATUS_LABEL[status]}</Badge>
}

/** Số ngày làm việc gợi ý = số ngày dương lịch trừ T7/CN trong khoảng. */
function suggestDays(from: string, to: string): number {
  if (!from || !to) return 0
  const a = new Date(from + 'T00:00:00'), b = new Date(to + 'T00:00:00')
  if (b < a) return 0
  let n = 0
  for (const d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) {
    const wd = d.getDay()
    if (wd !== 0 && wd !== 6) n++
  }
  return n
}

// ─── Dialog gửi đơn ──────────────────────────────────────────────────────────

function RequestDialog({ balance, onClose, onSaved }: {
  balance: LeaveBalance | null
  onClose: () => void
  onSaved: () => void
}) {
  const today = new Date().toISOString().slice(0, 10)
  const [type, setType] = useState<LeaveType>('phep_nam')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [days, setDays] = useState('1')
  const [daysTouched, setDaysTouched] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Gợi ý số ngày theo khoảng ngày (trừ T7/CN) — user sửa tay thì thôi
  useEffect(() => {
    if (!daysTouched) {
      const s = suggestDays(from, to)
      if (s > 0) setDays(String(s))
    }
  }, [from, to, daysTouched])

  const onSave = async () => {
    const n = Number(days)
    if (!from || !to || to < from) { setError('Khoảng ngày không hợp lệ.'); return }
    if (!Number.isFinite(n) || n <= 0) { setError('Số ngày nghỉ phải lớn hơn 0.'); return }
    if (type === 'phep_nam' && balance && n > balance.con_lai) {
      setError(`Phép năm chỉ còn ${balance.con_lai} ngày — đơn xin ${n} ngày sẽ không duyệt được.`)
      return
    }
    setBusy(true); setError(null)
    try {
      const input: LeaveRequestInput = {
        type, from_date: from, to_date: to, so_ngay: n,
        reason: reason.trim() || null,
      }
      const created = await createLeaveRequest(input)
      notifyPush('leave', created.id) // báo người duyệt có đơn mới
      onSaved()
    } catch (e) {
      setError(errorText(e, 'Không gửi được đơn.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-primary" /> Gửi đơn nghỉ phép
          </DialogTitle>
          <DialogDescription>
            Đơn sẽ chuyển tới trưởng phòng / quản trị để duyệt.
            {balance && <> Phép năm còn lại: <strong>{balance.con_lai} ngày</strong>.</>}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {error && (
            <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="lv_type">Loại nghỉ</Label>
              <Select id="lv_type" value={type} onChange={e => setType(e.target.value as LeaveType)}>
                {LEAVE_TYPES.map(t => <option key={t} value={t}>{LEAVE_TYPE_LABEL[t]}</option>)}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lv_days">Số ngày nghỉ</Label>
              <Input
                id="lv_days" type="number" min="0.5" step="0.5" value={days}
                onChange={e => { setDays(e.target.value); setDaysTouched(true) }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lv_from">Từ ngày</Label>
              <Input id="lv_from" type="date" value={from} onChange={e => setFrom(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lv_to">Đến ngày</Label>
              <Input id="lv_to" type="date" value={to} min={from} onChange={e => setTo(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lv_reason">Lý do</Label>
            <Textarea id="lv_reason" rows={3} value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} placeholder="VD: Về quê giải quyết việc gia đình…" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button onClick={onSave} disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi đơn'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Dialog duyệt / từ chối ──────────────────────────────────────────────────

function DecideDialog({ req, approve, onClose, onDone, onStale }: {
  req: LeaveRequest
  approve: boolean
  onClose: () => void
  onDone: () => void
  /** Đơn đã được xử lý ở nơi khác (huỷ / người khác duyệt) — đóng hộp, báo lý do, tải lại danh sách */
  onStale: (msg: string) => void
}) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onConfirm = async () => {
    setBusy(true); setError(null)
    try {
      await decideLeaveRequest(req.id, approve, note.trim() || undefined)
      notifyPush('leave', req.id) // báo NV kết quả duyệt
      onDone()
    } catch (e) {
      const msg = errorText(e, 'Không xử lý được đơn.')
      if (/đã được xử lý/i.test(msg)) onStale(msg)
      else setError(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-md">
        <DialogHeader>
          <DialogTitle>{approve ? 'Duyệt đơn nghỉ phép' : 'Từ chối đơn nghỉ phép'}</DialogTitle>
          <DialogDescription>
            {req.employee_name} · {LEAVE_TYPE_LABEL[req.type]} · {fmtDate(req.from_date)} → {fmtDate(req.to_date)} ({req.so_ngay} ngày)
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {error && (
            <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="decide_note">Ghi chú {approve ? '(tuỳ chọn)' : '— nên ghi lý do từ chối'}</Label>
            <Textarea id="decide_note" rows={3} value={note} onChange={e => setNote(e.target.value)} maxLength={500} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Đóng</Button>
          <Button variant={approve ? 'default' : 'destructive'} onClick={onConfirm} disabled={busy}>
            {busy ? 'Đang xử lý…' : approve ? 'Duyệt' : 'Từ chối'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Trang chính ─────────────────────────────────────────────────────────────

export default function LeavePage() {
  const { profile, hasRole } = useAuth()
  const employeeId = profile?.user.employee_id ?? null
  const canApprove = hasRole('truong_phong', 'admin_luong', 'admin_he_thong')

  const [tab, setTab] = useState<'mine' | 'approve'>('mine')
  const [mine, setMine] = useState<LeaveRequest[]>([])
  const [pending, setPending] = useState<LeaveRequest[]>([])
  const [balance, setBalance] = useState<LeaveBalance | null>(null)
  const [pendingBalances, setPendingBalances] = useState<Map<string, LeaveBalance>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showRequest, setShowRequest] = useState(false)
  const [decide, setDecide] = useState<{ req: LeaveRequest; approve: boolean } | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const jobs: Promise<void>[] = []
      if (employeeId) {
        jobs.push(listMyLeaveRequests(employeeId).then(setMine))
        jobs.push(fetchLeaveBalance().then(setBalance).catch(() => setBalance(null)))
      }
      if (canApprove) {
        jobs.push(listPendingLeaveRequests().then(async (rows) => {
          setPending(rows)
          // Số dư phép năm của từng NV có đơn phép năm (để người duyệt thấy)
          const ids = [...new Set(rows.filter(r => r.type === 'phep_nam').map(r => r.employee_id))]
          const entries = await Promise.all(ids.map(async id => {
            try { return [id, await fetchLeaveBalance(id)] as const }
            catch { return null }
          }))
          setPendingBalances(new Map(entries.filter((e): e is [string, LeaveBalance] => e !== null)))
        }))
      }
      await Promise.all(jobs)
    } catch (e) {
      setError(errorText(e, 'Không tải được dữ liệu nghỉ phép.'))
    } finally {
      setLoading(false)
    }
  }, [employeeId, canApprove])

  useEffect(() => { void load() }, [load])

  const onCancel = async (r: LeaveRequest) => {
    if (!confirm(`Huỷ đơn ${LEAVE_TYPE_LABEL[r.type]} ${fmtDate(r.from_date)} → ${fmtDate(r.to_date)}?`)) return
    try {
      await cancelLeaveRequest(r.id)
      setMine(prev => prev.map(x => x.id === r.id ? { ...x, status: 'cancelled' } : x))
      // Đơn đã huỷ không còn chờ duyệt — bỏ khỏi tab Duyệt đơn ngay
      setPending(prev => prev.filter(x => x.id !== r.id))
    } catch (e) {
      setError(errorText(e, 'Không huỷ được đơn.'))
    }
  }

  const myPendingCount = useMemo(() => pending.length, [pending])

  if (!employeeId && !canApprove) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <CalendarDays className="h-6 w-6 text-primary" /> Nghỉ phép
        </h1>
        <Alert variant="warning">
          <AlertTitle>Chưa liên kết hồ sơ nhân viên</AlertTitle>
          <AlertDescription>Tài khoản chưa liên kết hồ sơ nhân viên. Liên hệ quản trị hệ thống.</AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <CalendarDays className="h-6 w-6 text-primary" /> Nghỉ phép
          </h1>
          <p className="text-sm text-muted-foreground">
            Gửi đơn xin nghỉ và theo dõi duyệt. Phép năm trừ dần theo định mức.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RotateCw className={`mr-1.5 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </Button>
          {employeeId && (
            <Button size="sm" onClick={() => setShowRequest(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Gửi đơn
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Tabs */}
      {canApprove && (
        <div className="flex gap-1 border-b">
          {(['mine', 'approve'] as const).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t === 'mine' ? 'Đơn của tôi' : `Duyệt đơn${myPendingCount > 0 ? ` (${myPendingCount})` : ''}`}
            </button>
          ))}
        </div>
      )}

      {/* ── TAB: Đơn của tôi ── */}
      {tab === 'mine' && (
        <>
          {employeeId && (
            loading && !balance ? (
              <div className="grid gap-4 sm:grid-cols-3">
                {[1, 2, 3].map(i => (
                  <Card key={i}><CardContent className="pt-4 pb-4 space-y-2">
                    <Skeleton className="h-4 w-28" /><Skeleton className="h-8 w-16" />
                  </CardContent></Card>
                ))}
              </div>
            ) : balance && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Card><CardContent className="pt-4 pb-4">
                  <div className="text-sm text-muted-foreground mb-1">Định mức phép năm {new Date().getFullYear()}</div>
                  <div className="text-2xl font-bold">{balance.dinh_muc} <span className="text-sm font-normal text-muted-foreground">ngày</span></div>
                </CardContent></Card>
                <Card><CardContent className="pt-4 pb-4">
                  <div className="text-sm text-muted-foreground mb-1">Đã dùng (đơn được duyệt)</div>
                  <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">{balance.da_dung} <span className="text-sm font-normal text-muted-foreground">ngày</span></div>
                </CardContent></Card>
                <Card><CardContent className="pt-4 pb-4">
                  <div className="text-sm text-muted-foreground mb-1">Còn lại</div>
                  <div className={`text-2xl font-bold ${balance.con_lai <= 0 ? 'text-destructive' : 'text-primary'}`}>{balance.con_lai} <span className="text-sm font-normal text-muted-foreground">ngày</span></div>
                </CardContent></Card>
              </div>
            )
          )}

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Loại</TableHead>
                  <TableHead>Thời gian</TableHead>
                  <TableHead className="text-right">Số ngày</TableHead>
                  <TableHead>Lý do</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Người duyệt</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && mine.length === 0 ? (
                  <TableEmpty colSpan={7}>Đang tải…</TableEmpty>
                ) : mine.length === 0 ? (
                  <TableEmpty colSpan={7}>Bạn chưa có đơn nghỉ phép nào.</TableEmpty>
                ) : mine.map(r => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{LEAVE_TYPE_LABEL[r.type]}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{fmtDate(r.from_date)} → {fmtDate(r.to_date)}</TableCell>
                    <TableCell className="text-right">{r.so_ngay}</TableCell>
                    <TableCell className="max-w-[240px] truncate text-sm text-muted-foreground" title={r.reason ?? ''}>{r.reason ?? '—'}</TableCell>
                    <TableCell><StatusBadge status={r.status} /></TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {r.decided_by_name ?? '—'}
                      {r.decide_note && <div className="text-xs italic">"{r.decide_note}"</div>}
                    </TableCell>
                    <TableCell>
                      {r.status === 'pending' && (
                        <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10" onClick={() => onCancel(r)}>
                          <CircleSlash className="mr-1 h-3.5 w-3.5" /> Huỷ
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {/* ── TAB: Duyệt đơn ── */}
      {tab === 'approve' && canApprove && (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nhân viên</TableHead>
                <TableHead>Loại</TableHead>
                <TableHead>Thời gian</TableHead>
                <TableHead className="text-right">Số ngày</TableHead>
                <TableHead>Phép còn lại</TableHead>
                <TableHead>Lý do</TableHead>
                <TableHead>Gửi lúc</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && pending.length === 0 ? (
                <TableEmpty colSpan={8}>Đang tải…</TableEmpty>
              ) : pending.length === 0 ? (
                <TableEmpty colSpan={8}>Không có đơn nào chờ duyệt. 🎉</TableEmpty>
              ) : pending.map(r => {
                const bal = r.type === 'phep_nam' ? pendingBalances.get(r.employee_id) : undefined
                const wouldExceed = bal !== undefined && r.so_ngay > bal.con_lai
                return (
                  <TableRow key={r.id} className={wouldExceed ? 'bg-amber-50 dark:bg-amber-950/30' : undefined}>
                    <TableCell className="font-medium">{r.employee_name ?? '—'}</TableCell>
                    <TableCell>{LEAVE_TYPE_LABEL[r.type]}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{fmtDate(r.from_date)} → {fmtDate(r.to_date)}</TableCell>
                    <TableCell className="text-right">{r.so_ngay}</TableCell>
                    <TableCell className="text-sm">
                      {bal === undefined ? '—' : (
                        <span className={wouldExceed ? 'font-semibold text-amber-600 dark:text-amber-400' : ''}>
                          {bal.con_lai}/{bal.dinh_muc} ngày{wouldExceed ? ' ⚠ thiếu' : ''}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate text-sm text-muted-foreground" title={r.reason ?? ''}>{r.reason ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{new Date(r.created_at).toLocaleDateString('vi-VN')}</TableCell>
                    <TableCell>
                      <div className="flex gap-1.5">
                        <Button size="sm" onClick={() => setDecide({ req: r, approve: true })}>
                          <Check className="mr-1 h-3.5 w-3.5" /> Duyệt
                        </Button>
                        <Button size="sm" variant="outline" className="text-destructive" onClick={() => setDecide({ req: r, approve: false })}>
                          <X className="mr-1 h-3.5 w-3.5" /> Từ chối
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {showRequest && (
        <RequestDialog
          balance={balance}
          onClose={() => setShowRequest(false)}
          onSaved={() => { setShowRequest(false); void load() }}
        />
      )}
      {decide && (
        <DecideDialog
          req={decide.req}
          approve={decide.approve}
          onClose={() => setDecide(null)}
          onDone={() => { setDecide(null); void load() }}
          onStale={(msg) => { setDecide(null); setError(`${msg} Danh sách đã được tải lại.`); void load() }}
        />
      )}
    </div>
  )
}
