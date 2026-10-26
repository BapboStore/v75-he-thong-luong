/**
 * TMS GĐ3 — Vận tải › Điều xe (v0.45, migration 046) — Đội xe.
 * Lịch xe × ngày (7 ngày, tự vẽ bằng lưới CSS), lệnh chờ gán, chờ duyệt điều chéo,
 * gán / đổi xe-lái có kiểm tra trực tiếp. Thiết kế: docs/tms/GD3_dieu_van.md
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarRange, Check, ChevronLeft, ChevronRight, Lock, Repeat, Shield, Truck, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useAuth } from '@/contexts/AuthContext'
import { AssignDialog } from '@/components/tms/AssignDialog'
import { OrderEditor } from '@/components/tms/OrderEditor'
import { TripMonitor } from '@/components/tms/TripMonitor'
import { hasTmsRole, isTmsStaff, tmsErrorText, useTmsAccess, type TmsRole } from '@/lib/tms'
import { fetchFleetStatus, type FleetStatusRow } from '@/lib/tmsFleet'
import { useTmsLookups } from '@/lib/useTmsLookups'
import {
  ORDER_STATUS_LABEL, addDays, barPosition, decideCrossTeam, fetchTimeline, fmtDT, listAssignments,
  listOrdersByStatus, listPendingCross, listRequests, vnDate, weekStart,
  type TimelineRow, type TripOrder, type TripRequest,
} from '@/lib/tmsDispatch'
import { cn } from '@/lib/utils'

const DAYS = 7
const DOW = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

const BAR_CLASS: Record<string, string> = {
  cho_gan: 'bg-amber-200 text-amber-900 border-amber-400 border-dashed',
  da_gan: 'bg-sky-500 text-white border-sky-600',
  da_nhan: 'bg-sky-600 text-white border-sky-700',
  dang_chay: 'bg-green-600 text-white border-green-700',
  hoan_thanh: 'bg-slate-400 text-white border-slate-500',
  huy: 'bg-slate-200 text-slate-500 border-slate-300 line-through',
  nhap: 'bg-slate-100 text-slate-600 border-slate-300 border-dashed',
}

export default function TmsDispatchPage() {
  const { profile } = useAuth()
  const isAdmin = profile?.user.role === 'admin_he_thong'
  const access = useTmsAccess(profile?.user.id, isAdmin)
  const has = useCallback((r: TmsRole, d?: string | null) => hasTmsRole(access, r, d), [access])
  const staff = isTmsStaff(access)
  const lk = useTmsLookups(staff)

  const [params, setParams] = useSearchParams()
  const week = params.get('tuan') ?? weekStart(vnDate(new Date()))
  const orderId = params.get('lenh')
  const setParam = (k: string, v: string | null) => setParams(p => { if (v) p.set(k, v); else p.delete(k); return p }, { replace: true })

  // Đội mặc định = đội trong vai trò doi_xe của người dùng
  const myTeam = access?.roles.find(r => r.role === 'doi_xe' && r.department_id)?.department_id ?? ''
  const [team, setTeam] = useState<string | null>(null)
  const teamF = team ?? myTeam

  const [rows, setRows] = useState<TimelineRow[]>([])
  const [waiting, setWaiting] = useState<TripOrder[]>([])
  const [pending, setPending] = useState<Awaited<ReturnType<typeof listPendingCross>>>([])
  const [fleet, setFleet] = useState<Map<string, FleetStatusRow>>(new Map())
  const [requests, setRequests] = useState<TripRequest[]>([])
  const [error, setError] = useState<string | null>(null)
  const [assignFor, setAssignFor] = useState<{ order: TripOrder; mode: 'assign' | 'reassign'; current?: { vehicle_id: string; driver_id: string | null; co_driver_id: string | null; assignment_id: string } } | null>(null)

  const fromIso = new Date(week + 'T00:00:00+07:00').toISOString()
  const toIso = new Date(addDays(week, DAYS) + 'T00:00:00+07:00').toISOString()

  const reload = useCallback(async () => {
    setError(null)
    try {
      const [tl, w, pc, fs, rq] = await Promise.all([
        fetchTimeline(week, addDays(week, DAYS - 1)),
        listOrdersByStatus(['cho_gan'], new Date(Date.now() - 86_400_000).toISOString(), addDays(week, 60) + 'T00:00:00+07:00'),
        listPendingCross(), fetchFleetStatus(), listRequests(fromIso, toIso),
      ])
      setRows(tl); setWaiting(w); setPending(pc); setFleet(new Map(fs.map(f => [f.vehicle_id, f]))); setRequests(rq)
    } catch (e) { setError(tmsErrorText(e, 'Không tải được lịch điều xe.')) }
  }, [week, fromIso, toIso])
  useEffect(() => { if (staff) reload() }, [staff, reload])

  const vehicleRows = useMemo(() => {
    const used = new Set(rows.map(r => r.vehicle_id).filter(Boolean))
    return lk.vehicles
      .filter(v => (v.ownership === 'v75' && v.status === 'dang_su_dung' && (!teamF || v.team_department_id === teamF)) || used.has(v.id))
      .filter(v => !teamF || v.team_department_id === teamF || rows.some(r => r.vehicle_id === v.id && r.team_department_id === teamF))
      .sort((a, b) => String(a.vehicle_type_id).localeCompare(String(b.vehicle_type_id)) || String(a.plate_number).localeCompare(String(b.plate_number)))
  }, [lk.vehicles, rows, teamF])

  const unassigned = rows.filter(r => !r.vehicle_id && (!teamF || r.team_department_id === teamF || !r.team_department_id))
  const myWaiting = waiting.filter(o => !teamF || o.team_department_id === teamF || o.is_outsourced)
  const myPending = pending.filter(p => {
    const d = lk.drivers.find(x => x.id === p.driver_id)
    return has('doi_xe', String(d?.team_department_id ?? ''))
  })

  if (!profile || access === null) return <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Đang tải quyền…</div>
  if (!staff) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
        <Lock className="h-8 w-8" /><div className="font-medium text-foreground">Bạn chưa được cấp vai trò Vận tải</div>
      </div>
    )
  }

  const canDispatchOrder = (o: TripOrder) => has('doi_xe', o.team_department_id) || (o.is_outsourced && (has('khkd') || has('doi_xe')))

  const openAssign = async (o: TripOrder, mode: 'assign' | 'reassign') => {
    if (mode === 'assign') { setAssignFor({ order: o, mode }); return }
    try {
      const a = (await listAssignments(o.id)).find(x => x.status === 'active')
      if (!a) { setAssignFor({ order: o, mode: 'assign' }); return }
      const crew = a.trip_crew.filter(c => c.status === 'active')
      setAssignFor({ order: o, mode, current: {
        vehicle_id: a.vehicle_id, assignment_id: a.id,
        driver_id: crew.find(c => c.role === 'lai_chinh')?.driver_id ?? null,
        co_driver_id: crew.find(c => c.role === 'lai_phu')?.driver_id ?? null,
      } })
    } catch (e) { setError(tmsErrorText(e, 'Không tải được gán hiện tại.')) }
  }

  const days = Array.from({ length: DAYS }, (_, i) => addDays(week, i))
  const today = vnDate(new Date())

  const bar = (r: TimelineRow, key: string) => {
    const p = barPosition(r.start_at, r.end_at, week, DAYS)
    if (!p) return null
    const confidential = r.title === 'Đoàn (bảo mật)'
    return (
      <button key={key} type="button" onClick={() => setParam('lenh', r.order_id)}
        title={`${r.order_code} · ${ORDER_STATUS_LABEL[r.order_status]} · ${fmtDT(r.start_at)} – ${fmtDT(r.end_at)}${r.drivers ? ` · ${r.drivers}` : ''}${r.title ? ` · ${r.title}` : ''}`}
        className={cn('absolute top-1 h-[calc(100%-0.5rem)] overflow-hidden whitespace-nowrap rounded border px-1 text-left text-[11px] leading-tight',
          BAR_CLASS[r.order_status] ?? BAR_CLASS.da_gan, r.pending_cross && 'ring-2 ring-amber-400', r.order_id === orderId && 'ring-2 ring-primary')}
        style={{ left: `${p.left}%`, width: `${p.width}%` }}>
        <div className="font-semibold">{confidential && <Shield className="mr-0.5 inline h-3 w-3" />}{r.order_code.replace(/^LDX-\d{4}-/, '')}</div>
        <div className="truncate opacity-90">{r.drivers ?? r.title ?? ''}</div>
      </button>
    )
  }

  const selectedOrder = orderId ? (waiting.find(o => o.id === orderId) ?? null) : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="flex items-center gap-2 text-2xl font-bold"><CalendarRange className="h-6 w-6 text-primary" /> Điều xe</h1>
          <p className="text-sm text-muted-foreground">Lịch xe theo tuần, gán xe + lái cho lệnh. Bấm thanh lệnh để xem chi tiết.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setParam('tuan', addDays(week, -7))}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="text-sm font-medium">{week.split('-').reverse().join('/')} – {addDays(week, 6).split('-').reverse().join('/')}</span>
        <Button size="sm" variant="outline" onClick={() => setParam('tuan', addDays(week, 7))}><ChevronRight className="h-4 w-4" /></Button>
        <Button size="sm" variant="ghost" onClick={() => setParam('tuan', weekStart(today))}>Tuần này</Button>
        <Select className="w-auto" value={teamF} onChange={e => setTeam(e.target.value)}>
          <option value="">Mọi đội</option>
          {lk.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <div className="ml-auto flex flex-wrap gap-2 text-xs">
          {(['cho_gan', 'da_gan', 'dang_chay', 'hoan_thanh'] as const).map(s => (
            <span key={s} className={cn('rounded border px-2 py-0.5', BAR_CLASS[s])}>{ORDER_STATUS_LABEL[s]}</span>
          ))}
          <span className="rounded border px-2 py-0.5 ring-2 ring-amber-400">Chờ duyệt chéo</span>
        </div>
      </div>

      {(error || lk.error) && <Alert variant="destructive"><AlertDescription>{error ?? lk.error}</AlertDescription></Alert>}

      {/* GĐ4 — sự cố, xác nhận của khách */}
      <TripMonitor nameOf={lk.nameOf} canReview={has('khkd') || has('bgd')} canWaive={has('bgd')} canAddLate={has('khkd')}
        onOpenOrder={id => setParam('lenh', id)} />

      {/* Chờ gán + chờ duyệt chéo */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border p-3">
          <div className="mb-2 font-semibold">Chờ gán ({myWaiting.length})</div>
          {myWaiting.length === 0 ? <div className="text-sm text-muted-foreground">Không có lệnh chờ gán.</div> : (
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {myWaiting.map(o => (
                <div key={o.id} className="flex flex-wrap items-center gap-2 rounded border px-2 py-1 text-sm">
                  <button type="button" className="font-mono text-xs hover:underline" onClick={() => setParam('lenh', o.id)}>{o.code}</button>
                  <span>{lk.nameOf.get(o.vehicle_type_id)} · {o.pax_count} khách · {fmtDT(o.planned_start)}</span>
                  {o.is_outsourced && <Badge variant="outline">Thuê ngoài</Badge>}
                  {canDispatchOrder(o) && <Button size="sm" className="ml-auto" onClick={() => openAssign(o, 'assign')}><Truck className="mr-1 h-3 w-3" /> Gán</Button>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-lg border p-3">
          <div className="mb-2 font-semibold">Chờ duyệt điều chéo đội ({myPending.length})</div>
          {myPending.length === 0 ? <div className="text-sm text-muted-foreground">Không có lái của đội bạn đang được đội khác mượn.</div> : (
            <div className="space-y-1">
              {myPending.map(p => (
                <div key={p.id} className="flex flex-wrap items-center gap-2 rounded border px-2 py-1 text-sm">
                  <span><b>{lk.nameOf.get(p.driver_id)}</b> · lệnh {p.order_code} · {fmtDT(p.start)}</span>
                  <div className="ml-auto flex gap-1">
                    <Button size="sm" onClick={async () => {
                      try { await decideCrossTeam(p.id, true, null); await reload() } catch (e) { setError(tmsErrorText(e, 'Duyệt thất bại.')) }
                    }}><Check className="mr-1 h-3 w-3" /> Đồng ý</Button>
                    <Button size="sm" variant="outline" onClick={async () => {
                      const note = prompt('Lý do từ chối:')
                      if (note === null) return
                      try { await decideCrossTeam(p.id, false, note || null); await reload() } catch (e) { setError(tmsErrorText(e, 'Từ chối thất bại.')) }
                    }}><X className="mr-1 h-3 w-3" /> Từ chối</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Lưới xe × ngày */}
      <div className="overflow-x-auto rounded-lg border">
        <div className="min-w-[860px]">
          <div className="grid grid-cols-[160px_1fr] border-b bg-muted/40 text-xs font-medium">
            <div className="px-2 py-1">Xe</div>
            <div className="grid grid-cols-7">
              {days.map((d, i) => (
                <div key={d} className={cn('border-l px-2 py-1', d === today && 'bg-primary/10 text-primary', i >= 5 && 'text-orange-600')}>
                  {DOW[i]} {d.slice(8)}/{d.slice(5, 7)}
                </div>
              ))}
            </div>
          </div>
          {[...vehicleRows.map(v => ({ key: v.id, v })), { key: '__none', v: null }].map(({ key, v }) => {
            const items = v ? rows.filter(r => r.vehicle_id === v.id) : unassigned
            if (!v && items.length === 0) return null
            const st = v ? fleet.get(v.id) : undefined
            return (
              <div key={key} className="grid grid-cols-[160px_1fr] border-b last:border-b-0">
                <div className="px-2 py-1 text-xs">
                  {v ? (
                    <>
                      <div className="font-semibold">{String(v.plate_number)}</div>
                      <div className="text-muted-foreground">{lk.nameOf.get(String(v.vehicle_type_id))}
                        {st && st.availability !== 'san_sang' && st.availability !== 'dang_chay' && <span className="ml-1 text-destructive">· {st.availability === 'bi_chan' ? 'bị chặn' : st.availability.replace('_', ' ')}</span>}
                      </div>
                    </>
                  ) : <div className="font-semibold text-amber-700">Chưa gán xe</div>}
                </div>
                <div className="relative h-12">
                  <div className="absolute inset-0 grid grid-cols-7">
                    {days.map(d => <div key={d} className={cn('border-l', d === today && 'bg-primary/5')} />)}
                  </div>
                  {items.map((r, i) => bar(r, `${r.order_id}-${r.assignment_id ?? 'x'}-${i}`))}
                </div>
              </div>
            )
          })}
          {vehicleRows.length === 0 && <div className="p-4 text-sm text-muted-foreground">Chưa có xe nào trong danh mục của đội.</div>}
        </div>
      </div>

      {orderId && (
        <OrderEditor orderId={orderId} canKhkd={has('khkd')}
          canDispatch={selectedOrder ? canDispatchOrder(selectedOrder) : (has('doi_xe') || has('khkd'))}
          canCancel={has('khkd') || has('bgd')}
          lk={{ ...lk, requests }} onChanged={reload} onClose={() => setParam('lenh', null)}
          extraActions={o => canDispatchOrder(o) ? (
            o.status === 'cho_gan' && !rows.some(r => r.order_id === o.id && r.assignment_id)
              ? <Button size="sm" onClick={() => openAssign(o, 'assign')}><Truck className="mr-1 h-4 w-4" /> Gán xe</Button>
              : ['cho_gan', 'da_gan', 'da_nhan', 'dang_chay'].includes(o.status)
                ? <Button size="sm" variant="outline" onClick={() => openAssign(o, 'reassign')}><Repeat className="mr-1 h-4 w-4" /> Đổi xe/lái</Button>
                : null
          ) : null} />
      )}

      <AssignDialog order={assignFor?.order ?? null} mode={assignFor?.mode ?? 'assign'} current={assignFor?.current}
        vehicles={lk.vehicles} drivers={lk.drivers} fleet={fleet} nameOf={lk.nameOf}
        onClose={() => setAssignFor(null)} onDone={reload} />
    </div>
  )
}
