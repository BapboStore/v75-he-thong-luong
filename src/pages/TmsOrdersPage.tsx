/**
 * TMS GĐ3 — Vận tải › Yêu cầu & lệnh (v0.45, migration 046) — KHKD.
 * Phiếu yêu cầu (nhiệm vụ / dịch vụ, bảo mật, đoàn khách) → lập lệnh → giao đội.
 * Thiết kế: docs/tms/GD3_dieu_van.md
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, ClipboardList, FilePlus2, Lock, Pencil, Plus, Shield, Trash2, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { useAuth } from '@/contexts/AuthContext'
import { OrderEditor } from '@/components/tms/OrderEditor'
import { hasTmsRole, isTmsStaff, tmsErrorText, useTmsAccess, type TmsRole } from '@/lib/tms'
import { useTmsLookups } from '@/lib/useTmsLookups'
import {
  ORDER_STATUS_LABEL, ORDER_STATUS_VARIANT, REQUEST_CHANNEL_LABEL, REQUEST_STATUS_LABEL, TRIP_KIND_LABEL,
  addDays, cancelRequest, createOrdersFromRequest, fmtDT, fromLocalInput, listGuests, listOrdersForRequest,
  listRequestLines, listRequests, replaceRequestLines, saveGuests, saveRequest, toLocalInput, vnDate, weekStart,
  type Guest, type RequestLine, type TripOrder, type TripRequest,
} from '@/lib/tmsDispatch'
import { cn } from '@/lib/utils'

const REQ_VARIANT: Record<string, 'info' | 'success' | 'secondary' | 'destructive' | 'warning'> = {
  moi: 'warning', da_lap_lenh: 'info', hoan_thanh: 'success', huy: 'secondary', tu_choi: 'destructive',
}

interface ReqForm {
  id?: string
  trip_kind: string; customer_id: string; mission_id: string; contract_id: string; request_channel: string
  document_no: string; requester_name: string; requester_phone: string; title: string; pax_count: string
  service_level: string; itinerary_note: string; is_confidential: string; start_at: string; end_at: string
  lines: { vehicle_type_id: string; quantity: string }[]
}

export default function TmsOrdersPage() {
  const { profile } = useAuth()
  const isAdmin = profile?.user.role === 'admin_he_thong'
  const access = useTmsAccess(profile?.user.id, isAdmin)
  const has = useCallback((r: TmsRole, d?: string | null) => hasTmsRole(access, r, d), [access])
  const staff = isTmsStaff(access)
  const lk = useTmsLookups(staff)

  const [params, setParams] = useSearchParams()
  const week = params.get('tuan') ?? weekStart(vnDate(new Date()))
  const selId = params.get('yc')
  const orderId = params.get('lenh')
  const setParam = (k: string, v: string | null) => setParams(p => { if (v) p.set(k, v); else p.delete(k); return p }, { replace: true })

  const [requests, setRequests] = useState<TripRequest[]>([])
  const [lines, setLines] = useState<RequestLine[]>([])
  const [orders, setOrders] = useState<TripOrder[]>([])
  const [statusF, setStatusF] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<ReqForm | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [guests, setGuests] = useState<Guest[] | null>(null)
  const [genTeam, setGenTeam] = useState('')

  const fromIso = new Date(week + 'T00:00:00+07:00').toISOString()
  const toIso = new Date(addDays(week, 7) + 'T00:00:00+07:00').toISOString()

  const reload = useCallback(async () => {
    try { setRequests(await listRequests(fromIso, toIso)) } catch (e) { setError(tmsErrorText(e, 'Không tải được yêu cầu.')) }
  }, [fromIso, toIso])
  useEffect(() => { if (staff) reload() }, [staff, reload])

  const sel = requests.find(r => r.id === selId) ?? null
  const reloadDetail = useCallback(async () => {
    if (!selId) return
    try {
      const [l, o] = await Promise.all([listRequestLines(selId), listOrdersForRequest(selId)])
      setLines(l); setOrders(o)
    } catch (e) { setError(tmsErrorText(e, 'Không tải được chi tiết.')) }
  }, [selId])
  useEffect(() => { reloadDetail() }, [reloadDetail])

  const visible = useMemo(() => requests.filter(r => !statusF || r.status === statusF), [requests, statusF])

  if (!profile || access === null) return <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Đang tải quyền…</div>
  if (!staff) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
        <Lock className="h-8 w-8" /><div className="font-medium text-foreground">Bạn chưa được cấp vai trò Vận tải</div>
      </div>
    )
  }
  const canKhkd = has('khkd')

  // ---------------- Form yêu cầu ----------------
  const openNew = () => {
    setFormError(null)
    const d = addDays(vnDate(new Date()), 1)
    setForm({
      trip_kind: 'nhiem_vu', customer_id: '', mission_id: '', contract_id: '', request_channel: 'cong_van',
      document_no: '', requester_name: '', requester_phone: '', title: '', pax_count: '', service_level: '',
      itinerary_note: '', is_confidential: 'false',
      start_at: `${d}T08:00`, end_at: `${d}T17:00`,
      lines: [{ vehicle_type_id: lk.vehicleTypes[0]?.id ?? '', quantity: '1' }],
    })
  }
  const openEdit = (r: TripRequest) => {
    setFormError(null)
    setForm({
      id: r.id, trip_kind: r.trip_kind, customer_id: r.customer_id, mission_id: r.mission_id ?? '', contract_id: r.contract_id ?? '',
      request_channel: r.request_channel, document_no: r.document_no ?? '', requester_name: r.requester_name ?? '',
      requester_phone: r.requester_phone ?? '', title: r.title, pax_count: String(r.pax_count), service_level: r.service_level ?? '',
      itinerary_note: r.itinerary_note ?? '', is_confidential: String(r.is_confidential),
      start_at: toLocalInput(r.start_at), end_at: toLocalInput(r.end_at),
      lines: lines.map(l => ({ vehicle_type_id: l.vehicle_type_id, quantity: String(l.quantity) })),
    })
  }
  const onSaveRequest = async () => {
    if (!form) return
    setFormError(null)
    const nv = form.trip_kind === 'nhiem_vu'
    if (!form.customer_id || !form.title.trim() || !Number(form.pax_count)) { setFormError('Nhập khách hàng, tên đoàn và số khách.'); return }
    if (nv && !form.mission_id) { setFormError('Chuyến nhiệm vụ phải chọn nhiệm vụ / dự toán.'); return }
    if (form.end_at <= form.start_at) { setFormError('Giờ kết thúc phải sau giờ bắt đầu.'); return }
    setBusy(true)
    try {
      const saved = await saveRequest(form.id, {
        trip_kind: form.trip_kind as TripRequest['trip_kind'], customer_id: form.customer_id,
        mission_id: nv ? form.mission_id : null, contract_id: nv ? null : (form.contract_id || null),
        request_channel: form.request_channel as TripRequest['request_channel'], document_no: form.document_no || null,
        requester_name: form.requester_name || null, requester_phone: form.requester_phone || null,
        title: form.title.trim(), pax_count: Number(form.pax_count), service_level: form.service_level || null,
        itinerary_note: form.itinerary_note || null, is_confidential: form.is_confidential === 'true',
        start_at: fromLocalInput(form.start_at), end_at: fromLocalInput(form.end_at),
      })
      await replaceRequestLines(saved.id, form.lines.filter(l => l.vehicle_type_id && Number(l.quantity) > 0)
        .map(l => ({ vehicle_type_id: l.vehicle_type_id, quantity: Number(l.quantity) })))
      setForm(null)
      setParams(p => { p.set('yc', saved.id); p.set('tuan', weekStart(vnDate(saved.start_at))); return p }, { replace: true })
      await reload(); await reloadDetail()
    } catch (e) { setFormError(tmsErrorText(e, 'Lưu yêu cầu thất bại.')) } finally { setBusy(false) }
  }

  const onGenerate = async () => {
    if (!sel) return
    if (!lines.length) { setError('Yêu cầu chưa có dòng loại xe × số lượng.'); return }
    setBusy(true); setError(null)
    try {
      const n = await createOrdersFromRequest(sel, lines, genTeam === '__out' ? null : genTeam || null)
      await reload(); await reloadDetail()
      setError(null); alert(`Đã lập ${n} lệnh nháp. Thêm điểm đón/trả rồi bấm "Giao lệnh".`)
    } catch (e) { setError(tmsErrorText(e, 'Lập lệnh thất bại.')) } finally { setBusy(false) }
  }

  const onCancelRequest = async (reject: boolean) => {
    if (!sel) return
    const reason = prompt(`Lý do ${reject ? 'từ chối' : 'huỷ'} yêu cầu ${sel.code}:`)
    if (!reason?.trim()) return
    try { await cancelRequest(sel.id, reason.trim(), reject); await reload(); await reloadDetail() }
    catch (e) { setError(tmsErrorText(e, 'Thao tác thất bại.')) }
  }

  const openGuests = async () => {
    if (!sel) return
    try { setGuests(await listGuests(sel.id)) } catch (e) { setError(tmsErrorText(e, 'Không mở được danh sách đoàn.')) }
  }

  const contractsOf = (customerId: string) => lk.contracts.filter(c => c.customer_id === customerId)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="flex items-center gap-2 text-2xl font-bold"><ClipboardList className="h-6 w-6 text-primary" /> Yêu cầu & lệnh điều xe</h1>
          <p className="text-sm text-muted-foreground">Tiếp nhận yêu cầu, lập lệnh, giao cho đội xe. Gán xe/lái ở trang Điều xe.</p>
        </div>
        {canKhkd && <Button onClick={openNew}><Plus className="mr-1 h-4 w-4" /> Yêu cầu mới</Button>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setParam('tuan', addDays(week, -7))}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="text-sm font-medium">Tuần {week.split('-').reverse().join('/')} – {addDays(week, 6).split('-').reverse().join('/')}</span>
        <Button size="sm" variant="outline" onClick={() => setParam('tuan', addDays(week, 7))}><ChevronRight className="h-4 w-4" /></Button>
        <Button size="sm" variant="ghost" onClick={() => setParam('tuan', weekStart(vnDate(new Date())))}>Tuần này</Button>
        <Select className="w-auto" value={statusF} onChange={e => setStatusF(e.target.value)}>
          <option value="">Trạng thái: tất cả</option>
          {Object.entries(REQUEST_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </div>

      {(error || lk.error) && <Alert variant="destructive"><AlertDescription>{error ?? lk.error}</AlertDescription></Alert>}

      <div className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Mã</TableHead><TableHead>Loại</TableHead><TableHead>Đoàn / khách</TableHead>
            <TableHead className="text-right">Khách</TableHead><TableHead>Thời gian</TableHead><TableHead>Trạng thái</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {visible.length === 0 ? <TableEmpty colSpan={6} /> : visible.map(r => (
              <TableRow key={r.id} className={cn('cursor-pointer', r.id === selId && 'bg-primary/5')}
                onClick={() => setParams(p => { p.set('yc', r.id); p.delete('lenh'); return p }, { replace: true })}>
                <TableCell className="font-mono text-xs">{r.code}</TableCell>
                <TableCell>{TRIP_KIND_LABEL[r.trip_kind]} {r.is_confidential && <Shield className="inline h-3 w-3 text-amber-600" />}</TableCell>
                <TableCell><div className="font-medium">{r.title}</div><div className="text-xs text-muted-foreground">{lk.nameOf.get(r.customer_id)}</div></TableCell>
                <TableCell className="text-right">{r.pax_count}</TableCell>
                <TableCell className="text-sm">{fmtDT(r.start_at)} – {fmtDT(r.end_at)}</TableCell>
                <TableCell><Badge variant={REQ_VARIANT[r.status]}>{REQUEST_STATUS_LABEL[r.status]}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {sel && (
        <div className="space-y-3 rounded-lg border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-lg font-bold">{sel.code}</div>
            <Badge variant={REQ_VARIANT[sel.status]}>{REQUEST_STATUS_LABEL[sel.status]}</Badge>
            <Badge variant="outline">{TRIP_KIND_LABEL[sel.trip_kind]}</Badge>
            {sel.is_confidential && <Badge variant="warning"><Shield className="mr-1 h-3 w-3" /> Bảo mật</Badge>}
            <div className="ml-auto flex flex-wrap gap-2">
              {(canKhkd || has('bgd')) && <Button size="sm" variant="outline" onClick={openGuests}><Users className="mr-1 h-4 w-4" /> Đoàn khách</Button>}
              {canKhkd && ['moi', 'da_lap_lenh'].includes(sel.status) && (
                <>
                  <Button size="sm" variant="outline" onClick={() => openEdit(sel)}><Pencil className="mr-1 h-4 w-4" /> Sửa</Button>
                  <Button size="sm" variant="outline" onClick={() => onCancelRequest(false)}>Huỷ</Button>
                  {sel.status === 'moi' && <Button size="sm" variant="outline" onClick={() => onCancelRequest(true)}>Từ chối</Button>}
                </>
              )}
            </div>
          </div>
          <div className="grid gap-1 text-sm sm:grid-cols-2">
            <div><b>{lk.nameOf.get(sel.customer_id)}</b>{sel.mission_id ? ` · ${lk.nameOf.get(sel.mission_id)}` : ''}{sel.contract_id ? ` · ${lk.nameOf.get(sel.contract_id)}` : ''}</div>
            <div>{REQUEST_CHANNEL_LABEL[sel.request_channel]}{sel.document_no ? ` ${sel.document_no}` : ''} · {[sel.requester_name, sel.requester_phone].filter(Boolean).join(' – ') || '—'}</div>
            <div>{sel.pax_count} khách · {fmtDT(sel.start_at)} – {fmtDT(sel.end_at)}{sel.service_level ? ` · ${sel.service_level}` : ''}</div>
            <div>Xe cần: {lines.map(l => `${lk.nameOf.get(l.vehicle_type_id)} × ${l.quantity}`).join(', ') || '—'}</div>
            {sel.itinerary_note && <div className="sm:col-span-2 text-muted-foreground">{sel.itinerary_note}</div>}
            {sel.cancel_reason && <div className="sm:col-span-2 text-destructive">Lý do: {sel.cancel_reason}</div>}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <div className="font-semibold">Lệnh điều xe</div>
            {canKhkd && ['moi', 'da_lap_lenh'].includes(sel.status) && (
              <div className="ml-auto flex flex-wrap gap-2">
                <Select className="w-auto" value={genTeam} onChange={e => setGenTeam(e.target.value)}>
                  <option value="">Đội thực hiện…</option>
                  {lk.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  <option value="__out">Thuê xe ngoài</option>
                </Select>
                <Button size="sm" disabled={busy || !genTeam} onClick={onGenerate}><FilePlus2 className="mr-1 h-4 w-4" /> Lập lệnh từ yêu cầu</Button>
              </div>
            )}
          </div>
          {orders.length === 0 ? <div className="text-sm text-muted-foreground">Chưa có lệnh.</div> : (
            <div className="space-y-1">
              {orders.map(o => (
                <button key={o.id} type="button" onClick={() => setParam('lenh', o.id)}
                  className={cn('flex w-full flex-wrap items-center gap-2 rounded border px-3 py-2 text-left text-sm hover:bg-accent', o.id === orderId && 'border-primary')}>
                  <span className="font-mono text-xs">{o.code}</span>
                  <Badge variant={ORDER_STATUS_VARIANT[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
                  <span>{lk.nameOf.get(o.vehicle_type_id)} · {o.is_outsourced ? 'Thuê ngoài' : lk.nameOf.get(o.team_department_id ?? '')} · {o.pax_count} khách</span>
                  <span className="ml-auto text-muted-foreground">{fmtDT(o.planned_start)} – {fmtDT(o.planned_end)}</span>
                </button>
              ))}
            </div>
          )}
          {orderId && orders.some(o => o.id === orderId) && (
            <OrderEditor orderId={orderId} canKhkd={canKhkd} canDispatch={false} canCancel={canKhkd || has('bgd')}
              lk={{ ...lk, requests }} onChanged={() => { reload(); reloadDetail() }} onClose={() => setParam('lenh', null)} />
          )}
        </div>
      )}

      {/* Form yêu cầu */}
      <Dialog open={!!form} onOpenChange={o => { if (!o) setForm(null) }}>
        <DialogContent onClose={() => setForm(null)}>
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Sửa yêu cầu' : 'Yêu cầu mới'}</DialogTitle>
            <DialogDescription>Tên đoàn chỉ ghi chung (VD "Đón đoàn ĐSQ"), danh tính khách nhập ở "Đoàn khách".</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label>Loại chuyến *</Label>
                  <Select value={form.trip_kind} onChange={e => setForm({ ...form, trip_kind: e.target.value })}>
                    {Object.entries(TRIP_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select></div>
                <div className="space-y-1"><Label>Khách hàng / cơ quan *</Label>
                  <Select value={form.customer_id} onChange={e => setForm({ ...form, customer_id: e.target.value, contract_id: '' })}>
                    <option value="">—</option>
                    {lk.customers.map(c => <option key={c.id} value={c.id}>{String(c.name)}</option>)}
                  </Select></div>
                {form.trip_kind === 'nhiem_vu' ? (
                  <div className="space-y-1 sm:col-span-2"><Label>Nhiệm vụ / dự toán *</Label>
                    <Select value={form.mission_id} onChange={e => setForm({ ...form, mission_id: e.target.value })}>
                      <option value="">—</option>
                      {lk.missions.filter(m => m.status !== 'closed').map(m => <option key={m.id} value={m.id}>{String(m.code)} — {String(m.name)}</option>)}
                    </Select></div>
                ) : (
                  <div className="space-y-1 sm:col-span-2"><Label>Hợp đồng (trống = bảng giá chung)</Label>
                    <Select value={form.contract_id} onChange={e => setForm({ ...form, contract_id: e.target.value })}>
                      <option value="">—</option>
                      {contractsOf(form.customer_id).map(c => <option key={c.id} value={c.id}>{String(c.contract_no)}</option>)}
                    </Select></div>
                )}
                <div className="space-y-1 sm:col-span-2"><Label>Tên đoàn / mục đích *</Label>
                  <Input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></div>
                <div className="space-y-1"><Label>Nguồn yêu cầu</Label>
                  <Select value={form.request_channel} onChange={e => setForm({ ...form, request_channel: e.target.value })}>
                    {Object.entries(REQUEST_CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select></div>
                <div className="space-y-1"><Label>Số công văn / email</Label>
                  <Input value={form.document_no} onChange={e => setForm({ ...form, document_no: e.target.value })} /></div>
                <div className="space-y-1"><Label>Người đặt xe</Label>
                  <Input value={form.requester_name} onChange={e => setForm({ ...form, requester_name: e.target.value })} /></div>
                <div className="space-y-1"><Label>SĐT người đặt</Label>
                  <Input value={form.requester_phone} onChange={e => setForm({ ...form, requester_phone: e.target.value })} /></div>
                <div className="space-y-1"><Label>Bắt đầu *</Label>
                  <Input type="datetime-local" value={form.start_at} onChange={e => setForm({ ...form, start_at: e.target.value })} /></div>
                <div className="space-y-1"><Label>Kết thúc *</Label>
                  <Input type="datetime-local" value={form.end_at} onChange={e => setForm({ ...form, end_at: e.target.value })} /></div>
                <div className="space-y-1"><Label>Số khách *</Label>
                  <Input inputMode="numeric" value={form.pax_count} onChange={e => setForm({ ...form, pax_count: e.target.value })} /></div>
                <div className="space-y-1"><Label>Mức phục vụ</Label>
                  <Input value={form.service_level} placeholder="Lễ tân cao cấp / tiêu chuẩn" onChange={e => setForm({ ...form, service_level: e.target.value })} /></div>
              </div>
              <div className="space-y-1"><Label>Loại xe × số lượng</Label>
                {form.lines.map((l, i) => (
                  <div key={i} className="flex gap-2">
                    <Select value={l.vehicle_type_id} onChange={e => setForm({ ...form, lines: form.lines.map((x, k) => (k === i ? { ...x, vehicle_type_id: e.target.value } : x)) })}>
                      {lk.vehicleTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </Select>
                    <Input className="w-20" inputMode="numeric" value={l.quantity} onChange={e => setForm({ ...form, lines: form.lines.map((x, k) => (k === i ? { ...x, quantity: e.target.value } : x)) })} />
                    <Button variant="ghost" onClick={() => setForm({ ...form, lines: form.lines.filter((_, k) => k !== i) })}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
                <Button size="sm" variant="outline" onClick={() => setForm({ ...form, lines: [...form.lines, { vehicle_type_id: lk.vehicleTypes[0]?.id ?? '', quantity: '1' }] })}>
                  <Plus className="mr-1 h-3 w-3" /> Thêm loại xe
                </Button>
              </div>
              <div className="space-y-1"><Label>Lịch trình / ghi chú</Label>
                <Textarea rows={2} value={form.itinerary_note} onChange={e => setForm({ ...form, itinerary_note: e.target.value })} /></div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.is_confidential === 'true'} onChange={e => setForm({ ...form, is_confidential: String(e.target.checked) })} />
                <Shield className="h-4 w-4 text-amber-600" /> Đoàn bảo mật (che tên đoàn và lịch trình với người không phụ trách)
              </label>
              {formError && <Alert variant="destructive"><AlertDescription>{formError}</AlertDescription></Alert>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Huỷ</Button>
            <Button disabled={busy} onClick={onSaveRequest}>{busy ? 'Đang lưu…' : 'Lưu'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Đoàn khách */}
      <Dialog open={!!guests} onOpenChange={o => { if (!o) setGuests(null) }}>
        <DialogContent onClose={() => setGuests(null)}>
          <DialogHeader>
            <DialogTitle><Shield className="mr-1 inline h-4 w-4 text-amber-600" /> Đoàn khách — {sel?.code}</DialogTitle>
            <DialogDescription>Mỗi lần mở danh sách này đều được ghi nhật ký (người xem, thời gian, IP).</DialogDescription>
          </DialogHeader>
          {guests && (
            <div className="space-y-2">
              {guests.map((g, i) => (
                <div key={i} className="grid grid-cols-[auto_1fr_1fr_auto] items-center gap-2">
                  <input type="radio" title="Trưởng đoàn" checked={g.is_head} disabled={!canKhkd}
                    onChange={() => setGuests(guests.map((x, k) => ({ ...x, is_head: k === i })))} />
                  <Input placeholder="Họ tên" disabled={!canKhkd} value={g.full_name} onChange={e => setGuests(guests.map((x, k) => (k === i ? { ...x, full_name: e.target.value } : x)))} />
                  <Input placeholder="Chức danh · Quốc tịch · SĐT" disabled={!canKhkd}
                    value={[g.title, g.nationality, g.phone].filter(Boolean).join(' · ')}
                    onChange={e => {
                      const [title, nationality, phone] = e.target.value.split('·').map(x => x.trim())
                      setGuests(guests.map((x, k) => (k === i ? { ...x, title: title || null, nationality: nationality || null, phone: phone || null } : x)))
                    }} />
                  {canKhkd && <Button variant="ghost" onClick={() => setGuests(guests.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></Button>}
                </div>
              ))}
              {canKhkd && (
                <Button size="sm" variant="outline" onClick={() => setGuests([...guests, { full_name: '', title: null, nationality: null, phone: null, is_head: guests.length === 0, note: null }])}>
                  <Plus className="mr-1 h-3 w-3" /> Thêm người
                </Button>
              )}
              <div className="text-xs text-muted-foreground">Chấm tròn = trưởng đoàn (người ký xác nhận hoàn thành chuyến).</div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setGuests(null)}>Đóng</Button>
            {canKhkd && sel && (
              <Button disabled={busy} onClick={async () => {
                try { await saveGuests(sel.id, guests!); setGuests(null) } catch (e) { setError(tmsErrorText(e, 'Lưu đoàn thất bại.')); setGuests(null) }
              }}>Lưu</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
