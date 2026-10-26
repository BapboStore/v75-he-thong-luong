/**
 * TMS GĐ3 — Chi tiết 1 lệnh điều xe (v0.45): thông tin lệnh, điểm dừng, gợi ý
 * từ tuyến, giao lệnh, đổi giờ, huỷ, ghép yêu cầu, lịch sử gán xe/lái.
 * Dùng ở trang Yêu cầu & lệnh (KHKD) và trang Điều xe (Đội xe).
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Ban, Clock, Plus, Send, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { getRouteDetail, tmsErrorText, type FleetTeam, type Row, type VehicleType } from '@/lib/tms'
import { TripLog } from '@/components/tms/TripMonitor'
import { CONFIRM_STATUS_LABEL } from '@/lib/tmsTrip'
import {
  ORDER_STATUS_LABEL, ORDER_STATUS_VARIANT, STOP_TYPE_LABEL, addStop, cancelOrder, deleteStop, fmtDT, fromLocalInput, getOrder,
  linkOrderRequest, listAssignments, listStops, parseRange, saveOrder, sendOrder, setOrderPeriod, toLocalInput,
  unlinkOrderRequest, type Assignment, type StopType, type TripOrder, type TripRequest, type TripStop,
} from '@/lib/tmsDispatch'
import { cn } from '@/lib/utils'

export interface OrderLookups {
  vehicleTypes: VehicleType[]
  teams: FleetTeam[]
  locations: Row[]
  routes: Row[]
  /** id → tên hiển thị (xe: biển số, lái: họ tên, loại xe, đội). */
  nameOf: Map<string, string>
  /** Yêu cầu đang mở để ghép chuyến. */
  requests: TripRequest[]
}

interface Props {
  orderId: string
  lk: OrderLookups
  canKhkd: boolean
  canDispatch: boolean
  canCancel: boolean
  onChanged: () => void
  onClose: () => void
  /** Nút phụ ở đầu (VD "Gán xe" trên trang Điều xe). */
  extraActions?: (o: TripOrder) => ReactNode
}

export function OrderEditor({ orderId, lk, canKhkd, canDispatch, canCancel, onChanged, onClose, extraActions }: Props) {
  const [o, setO] = useState<TripOrder | null>(null)
  const [stops, setStops] = useState<TripStop[]>([])
  const [assigns, setAssigns] = useState<Assignment[]>([])
  const [form, setForm] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [stopForm, setStopForm] = useState({ stop_type: 'don' as StopType, location_id: '', address: '', planned_at: '' })
  const [periodForm, setPeriodForm] = useState<{ start: string; end: string; reason: string } | null>(null)
  const [mergeId, setMergeId] = useState('')

  const reload = async () => {
    try {
      const [ord, st, as] = await Promise.all([getOrder(orderId), listStops(orderId), listAssignments(orderId)])
      setO(ord); setStops(st); setAssigns(as)
      setForm({
        vehicle_type_id: ord.vehicle_type_id, team_department_id: ord.team_department_id ?? '',
        is_outsourced: String(ord.is_outsourced), pax_count: String(ord.pax_count),
        planned_start: toLocalInput(ord.planned_start), planned_end: toLocalInput(ord.planned_end),
        est_driving_minutes: ord.est_driving_minutes?.toString() ?? '', max_leg_minutes: ord.max_leg_minutes?.toString() ?? '',
        note: ord.note ?? '',
      })
    } catch (e) { setError(tmsErrorText(e, 'Không tải được lệnh.')) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload() }, [orderId])

  if (!o) return <div className="p-4 text-sm text-muted-foreground">{error ?? 'Đang tải lệnh…'}</div>

  const editable = canKhkd && (o.status === 'nhap' || o.status === 'cho_gan')
  const stopsEditable = (canKhkd || canDispatch) && o.status !== 'hoan_thanh' && o.status !== 'huy'
  const run = async (fn: () => Promise<void>, fallback: string) => {
    setBusy(true); setError(null)
    try { await fn(); await reload(); onChanged() } catch (e) { setError(tmsErrorText(e, fallback)) } finally { setBusy(false) }
  }
  const n = (s: string) => (s.trim() === '' ? null : Number(s))
  const lastSeq = stops.length ? stops[stops.length - 1].seq : 0

  const onSave = () => run(async () => {
    const outsourced = form.is_outsourced === 'true'
    if (!outsourced && !form.team_department_id) throw new Error('Chọn đội thực hiện hoặc đánh dấu thuê ngoài.')
    await saveOrder(o.id, {
      vehicle_type_id: form.vehicle_type_id, team_department_id: outsourced ? null : form.team_department_id,
      is_outsourced: outsourced, pax_count: Number(form.pax_count || 0),
      planned_start: fromLocalInput(form.planned_start), planned_end: fromLocalInput(form.planned_end),
      est_driving_minutes: n(form.est_driving_minutes), max_leg_minutes: n(form.max_leg_minutes), note: form.note || null,
    })
  }, 'Lưu lệnh thất bại.')

  const onAddStop = () => run(async () => {
    if (!stopForm.location_id && !stopForm.address.trim()) throw new Error('Chọn địa điểm hoặc gõ địa chỉ.')
    await addStop({
      order_id: o.id, seq: lastSeq + 1, stop_type: stopForm.stop_type,
      location_id: stopForm.location_id || null, address: stopForm.address.trim() || null,
      planned_at: stopForm.planned_at ? fromLocalInput(stopForm.planned_at) : null,
    })
    setStopForm({ stop_type: 'dung', location_id: '', address: '', planned_at: '' })
  }, 'Thêm điểm thất bại.')

  const onPickRoute = (routeId: string) => run(async () => {
    const r = lk.routes.find(x => x.id === routeId)
    if (!r) return
    const d = await getRouteDetail(routeId)
    const ids = d.stops.length ? d.stops : [String(r.origin_location_id), String(r.destination_location_id)]
    let seq = lastSeq
    for (const [i, loc] of ids.entries()) {
      await addStop({ order_id: o.id, seq: ++seq, location_id: loc, stop_type: i === 0 ? 'don' : i === ids.length - 1 ? 'tra' : 'dung' })
    }
    const minutes = Number(r.standard_minutes ?? 0) * (r.is_round_trip ? 2 : 1)
    if (minutes && editable && !form.est_driving_minutes) {
      await saveOrder(o.id, { est_driving_minutes: minutes, max_leg_minutes: Number(r.standard_minutes ?? 0) || null })
    }
  }, 'Không lấy được tuyến.')

  const linked = o.trip_order_requests ?? []
  const reqName = (id: string) => {
    const r = lk.requests.find(x => x.id === id)
    return r ? `${r.code} — ${r.title}` : id.slice(0, 8)
  }
  const mergeCandidates = lk.requests.filter(r => !linked.some(l => l.request_id === r.id)
    && (r.status === 'moi' || r.status === 'da_lap_lenh'))

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-lg font-bold">{o.code}</div>
        <Badge variant={ORDER_STATUS_VARIANT[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
        <span className="text-sm text-muted-foreground">{lk.nameOf.get(o.vehicle_type_id)} · {o.is_outsourced ? 'Thuê ngoài' : lk.nameOf.get(o.team_department_id ?? '')} · {o.pax_count} khách</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {extraActions?.(o)}
          {canKhkd && o.status === 'nhap' && (
            <Button size="sm" disabled={busy} onClick={() => run(() => sendOrder(o.id), 'Giao lệnh thất bại.')}><Send className="mr-1 h-4 w-4" /> Giao lệnh</Button>
          )}
          {(canKhkd || canDispatch) && ['da_gan', 'da_nhan', 'dang_chay'].includes(o.status) && (
            <Button size="sm" variant="outline" onClick={() => setPeriodForm({ start: toLocalInput(o.planned_start), end: toLocalInput(o.planned_end), reason: '' })}>
              <Clock className="mr-1 h-4 w-4" /> Đổi thời gian
            </Button>
          )}
          {canCancel && !['hoan_thanh', 'huy', 'dang_chay'].includes(o.status) && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => {
              const reason = prompt(`Lý do huỷ lệnh ${o.code}:`)
              if (reason?.trim()) run(() => cancelOrder(o.id, reason.trim()), 'Huỷ thất bại.')
            }}><Ban className="mr-1 h-4 w-4 text-destructive" /> Huỷ lệnh</Button>
          )}
          <Button size="sm" variant="ghost" onClick={onClose}><X className="h-4 w-4" /></Button>
        </div>
      </div>
      {o.cancel_reason && <div className="text-sm text-destructive">Lý do huỷ: {o.cancel_reason}</div>}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      {/* Thông tin lệnh */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1"><Label>Loại xe</Label>
          <Select disabled={!editable} value={form.vehicle_type_id} onChange={e => setForm({ ...form, vehicle_type_id: e.target.value })}>
            {lk.vehicleTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select></div>
        <div className="space-y-1"><Label>Đội thực hiện</Label>
          <Select disabled={!editable || o.status !== 'nhap'} value={form.is_outsourced === 'true' ? '__out' : form.team_department_id}
            onChange={e => setForm({ ...form, is_outsourced: String(e.target.value === '__out'), team_department_id: e.target.value === '__out' ? '' : e.target.value })}>
            <option value="">—</option>
            {lk.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="__out">Thuê xe ngoài</option>
          </Select></div>
        <div className="space-y-1"><Label>Số khách</Label>
          <Input disabled={!editable} inputMode="numeric" value={form.pax_count} onChange={e => setForm({ ...form, pax_count: e.target.value })} /></div>
        <div className="space-y-1"><Label>Lái dự kiến (phút) / chặng dài nhất</Label>
          <div className="flex gap-1">
            <Input disabled={!editable && !canDispatch} inputMode="numeric" value={form.est_driving_minutes} onChange={e => setForm({ ...form, est_driving_minutes: e.target.value })} />
            <Input disabled={!editable && !canDispatch} inputMode="numeric" value={form.max_leg_minutes} onChange={e => setForm({ ...form, max_leg_minutes: e.target.value })} />
          </div></div>
        <div className="space-y-1"><Label>Bắt đầu</Label>
          <Input type="datetime-local" disabled={!editable} value={form.planned_start} onChange={e => setForm({ ...form, planned_start: e.target.value })} /></div>
        <div className="space-y-1"><Label>Kết thúc</Label>
          <Input type="datetime-local" disabled={!editable} value={form.planned_end} onChange={e => setForm({ ...form, planned_end: e.target.value })} /></div>
        <div className="space-y-1 sm:col-span-2"><Label>Ghi chú</Label>
          <Input disabled={!canKhkd && !canDispatch} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></div>
      </div>
      {(editable || canDispatch) && (
        <Button size="sm" variant="outline" disabled={busy} onClick={editable ? onSave : () => run(async () => {
          await saveOrder(o.id, { note: form.note || null, est_driving_minutes: n(form.est_driving_minutes), max_leg_minutes: n(form.max_leg_minutes) })
        }, 'Lưu thất bại.')}>Lưu thông tin lệnh</Button>
      )}

      {/* Điểm dừng */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="font-semibold">Lịch trình</div>
          {stopsEditable && lk.routes.length > 0 && (
            <Select className="ml-auto w-auto" value="" onChange={e => { if (e.target.value) onPickRoute(e.target.value) }}>
              <option value="">+ Thêm theo tuyến…</option>
              {lk.routes.map(r => <option key={r.id} value={r.id}>{String(r.code)} – {String(r.name)}</option>)}
            </Select>
          )}
        </div>
        <ol className="space-y-1">
          {stops.length === 0 && <li className="text-sm text-muted-foreground">Chưa có điểm đón / trả.</li>}
          {stops.map(s => (
            <li key={s.id} className={cn('flex items-center gap-2 rounded border px-2 py-1 text-sm', s.added_after_dispatch && 'border-amber-300 bg-amber-50 dark:bg-amber-950/20')}>
              <span className="w-5 text-muted-foreground">{s.seq}.</span>
              <Badge variant="outline">{STOP_TYPE_LABEL[s.stop_type]}</Badge>
              <span className="flex-1">{s.location_id ? lk.nameOf.get(s.location_id) : s.address}{s.note ? ` — ${s.note}` : ''}</span>
              {s.added_after_dispatch && <Badge variant="warning">Phát sinh</Badge>}
              <span className="text-muted-foreground">{s.planned_at ? fmtDT(s.planned_at) : ''}</span>
              {stopsEditable && (
                <Button size="sm" variant="ghost" onClick={() => run(() => deleteStop(s.id), 'Xoá điểm thất bại.')}><Trash2 className="h-3 w-3 text-destructive" /></Button>
              )}
            </li>
          ))}
        </ol>
        {stopsEditable && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr_1fr_190px_auto]">
            <Select value={stopForm.stop_type} onChange={e => setStopForm({ ...stopForm, stop_type: e.target.value as StopType })}>
              {Object.entries(STOP_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Select value={stopForm.location_id} onChange={e => setStopForm({ ...stopForm, location_id: e.target.value })}>
              <option value="">Địa điểm (danh mục)…</option>
              {lk.locations.map(l => <option key={l.id} value={l.id}>{String(l.name)}</option>)}
            </Select>
            <Input placeholder="hoặc gõ địa chỉ" value={stopForm.address} onChange={e => setStopForm({ ...stopForm, address: e.target.value })} />
            <Input type="datetime-local" value={stopForm.planned_at} onChange={e => setStopForm({ ...stopForm, planned_at: e.target.value })} />
            <Button variant="outline" disabled={busy} onClick={onAddStop}><Plus className="h-4 w-4" /></Button>
          </div>
        )}
      </div>

      {/* Yêu cầu phục vụ (ghép chuyến) */}
      <div className="space-y-2">
        <div className="font-semibold">Phục vụ yêu cầu</div>
        {linked.map(l => (
          <div key={l.request_id} className="flex items-center gap-2 text-sm">
            <span className="flex-1">{reqName(l.request_id)} · {l.pax_count} khách</span>
            {canKhkd && linked.length > 1 && o.status !== 'huy' && (
              <Button size="sm" variant="ghost" onClick={() => run(() => unlinkOrderRequest(o.id, l.request_id), 'Gỡ thất bại.')}><X className="h-3 w-3" /></Button>
            )}
          </div>
        ))}
        {editable && mergeCandidates.length > 0 && (
          <div className="flex gap-2">
            <Select value={mergeId} onChange={e => setMergeId(e.target.value)}>
              <option value="">+ Ghép thêm yêu cầu…</option>
              {mergeCandidates.map(r => <option key={r.id} value={r.id}>{r.code} — {r.title} ({r.pax_count} khách)</option>)}
            </Select>
            <Button variant="outline" disabled={!mergeId || busy} onClick={() => {
              const r = lk.requests.find(x => x.id === mergeId)!
              run(async () => {
                await saveOrder(o.id, { pax_count: o.pax_count + r.pax_count })
                await linkOrderRequest(o.id, r.id, r.pax_count)
                setMergeId('')
              }, 'Ghép thất bại.')
            }}>Ghép</Button>
          </div>
        )}
      </div>

      {/* Lịch sử gán */}
      {assigns.length > 0 && (
        <div className="space-y-1">
          <div className="font-semibold">Xe & lái</div>
          {assigns.map(a => {
            const [s, e] = parseRange(a.period)
            return (
              <div key={a.id} className={cn('rounded border px-2 py-1 text-sm', a.status !== 'active' && 'opacity-60')}>
                <b>{lk.nameOf.get(a.vehicle_id)}</b> · {fmtDT(s.toISOString())} – {fmtDT(e.toISOString())} ·{' '}
                {a.trip_crew.filter(c => c.status !== 'cancelled' || a.status !== 'active').map(c => (
                  <span key={c.id} className="mr-2">
                    {lk.nameOf.get(c.driver_id)}{c.role === 'lai_phu' ? ' (phụ)' : ''}
                    {c.cross_team_status === 'cho_duyet' && <Badge variant="warning" className="ml-1">chờ đội gốc duyệt</Badge>}
                    {c.cross_team_status === 'tu_choi' && <Badge variant="destructive" className="ml-1">đội gốc từ chối</Badge>}
                  </span>
                ))}
                {a.status === 'replaced' && <Badge variant="secondary">Đã thay</Badge>}
                {a.status === 'cancelled' && <Badge variant="secondary">Huỷ</Badge>}
                {a.outsource_price ? <span className="ml-2 text-muted-foreground">Giá thuê {Number(a.outsource_price).toLocaleString('vi-VN')} đ</span> : null}
                {a.end_reason && <div className="text-xs text-muted-foreground">Lý do: {a.end_reason}</div>}
              </div>
            )
          })}
        </div>
      )}

      {/* GĐ4 — nhật ký chuyến của lái xe */}
      {['da_nhan', 'dang_chay', 'hoan_thanh'].includes(o.status) && (
        <details className="rounded border p-2" open={o.status !== 'da_nhan'}>
          <summary className="cursor-pointer font-semibold">
            Nhật ký chuyến{o.status === 'hoan_thanh' ? ` · ${CONFIRM_STATUS_LABEL[o.confirmation_status ?? 'chua_co']}` : ''}
          </summary>
          <div className="mt-2"><TripLog orderId={o.id} nameOf={lk.nameOf} /></div>
        </details>
      )}

      <Dialog open={!!periodForm} onOpenChange={op => { if (!op) setPeriodForm(null) }}>
        <DialogContent onClose={() => setPeriodForm(null)}>
          <DialogHeader>
            <DialogTitle>Đổi thời gian lệnh</DialogTitle>
            <DialogDescription>Xe và lái kéo theo; trùng lệnh khác thì hệ thống báo. Chuyến đang chạy chỉ đổi giờ kết thúc.</DialogDescription>
          </DialogHeader>
          {periodForm && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label>Bắt đầu</Label>
                <Input type="datetime-local" disabled={o.status === 'dang_chay'} value={periodForm.start} onChange={e => setPeriodForm({ ...periodForm, start: e.target.value })} /></div>
              <div className="space-y-1"><Label>Kết thúc</Label>
                <Input type="datetime-local" value={periodForm.end} onChange={e => setPeriodForm({ ...periodForm, end: e.target.value })} /></div>
              <div className="space-y-1 sm:col-span-2"><Label>Lý do *</Label>
                <Input value={periodForm.reason} placeholder="Đoàn về muộn, phát sinh điểm…" onChange={e => setPeriodForm({ ...periodForm, reason: e.target.value })} /></div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPeriodForm(null)}>Huỷ</Button>
            <Button disabled={busy} onClick={() => run(async () => {
              const w = await setOrderPeriod(o.id, fromLocalInput(periodForm!.start), fromLocalInput(periodForm!.end), periodForm!.reason)
              setPeriodForm(null)
              if (w.length) alert('Đã đổi. Lưu ý:\n' + w.join('\n'))
            }, 'Đổi thời gian thất bại.')}>Đổi</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
