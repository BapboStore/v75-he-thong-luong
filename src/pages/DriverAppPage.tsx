/**
 * TMS GĐ4 — App lái xe /lai-xe (v0.46, migration 047–048).
 * Giao diện riêng cho lái xe lớn tuổi: chữ to, nút to, mỗi màn hình một việc.
 * Mọi thao tác vào hàng đợi IndexedDB rồi gửi (mất mạng vẫn làm được).
 * Thiết kế: docs/tms/GD4_app_lai_xe.md
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, Camera, Check, CheckCircle2, CloudUpload, Flag, Home, MapPin, Phone, Play, Receipt,
  RefreshCw, Shield, Trash2, X,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { CameraCapture } from '@/components/driver/CameraCapture'
import { SignaturePad, type SignaturePadHandle } from '@/components/driver/SignaturePad'
import {
  ACTION_LABEL, deviceId, enqueue, fetchChecklistTemplate, fetchMyOrders, flushQueue, getPos, makePhoto, nextStep, nextStop,
  queueAll, queueDelete, type DriverOrder, type PhotoKind, type QueueItem, type QueuedPhoto,
} from '@/lib/tmsDriver'
import { cn } from '@/lib/utils'

const EXPENSE_TYPES: { code: string; label: string; icon: string; unit?: string }[] = [
  { code: 'xang_dau', label: 'Xăng dầu', icon: '⛽', unit: 'lít' },
  { code: 'sac_dien', label: 'Sạc điện', icon: '🔌', unit: 'kWh' },
  { code: 'cau_duong', label: 'Cầu đường', icon: '🛣' },
  { code: 'gui_xe', label: 'Gửi xe', icon: '🅿' },
  { code: 'luu_tru', label: 'Lưu trú', icon: '🏨', unit: 'đêm' },
  { code: 'an_uong', label: 'Ăn uống', icon: '🍜' },
  { code: 'rua_xe', label: 'Rửa xe', icon: '🧽' },
  { code: 'sua_chua_nho', label: 'Sửa nhỏ', icon: '🔧' },
  { code: 'khac', label: 'Khác', icon: '…' },
]
const INCIDENT_TYPES = [
  { code: 'hong_xe', label: 'Hỏng xe' }, { code: 'va_cham', label: 'Va chạm' }, { code: 'tai_nan', label: 'Tai nạn' },
  { code: 'khach_tre', label: 'Khách đến trễ' }, { code: 'tac_duong', label: 'Tắc đường' }, { code: 'khac', label: 'Khác' },
]
const STATUS_TEXT: Record<string, { text: string; cls: string }> = {
  da_gan: { text: 'LỆNH MỚI', cls: 'bg-amber-100 text-amber-900' },
  da_nhan: { text: 'ĐÃ NHẬN', cls: 'bg-sky-100 text-sky-900' },
  dang_chay: { text: 'ĐANG CHẠY', cls: 'bg-green-600 text-white' },
  hoan_thanh: { text: 'ĐÃ XONG', cls: 'bg-slate-200 text-slate-700' },
  cho_gan: { text: 'CHỜ ĐỘI XE', cls: 'bg-slate-200 text-slate-700' },
  huy: { text: 'ĐÃ HUỶ', cls: 'bg-red-100 text-red-800' },
}

const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '')
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })

// ---------------------------------------------------------------------
// Khối giao diện to, rõ
// ---------------------------------------------------------------------
function BigButton({ children, onClick, tone = 'primary', disabled }: {
  children: ReactNode; onClick: () => void; tone?: 'primary' | 'green' | 'red' | 'light'; disabled?: boolean
}) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={cn('flex min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl px-4 text-xl font-bold shadow-sm active:scale-[0.99] disabled:opacity-50',
        tone === 'primary' && 'bg-sky-600 text-white', tone === 'green' && 'bg-green-600 text-white',
        tone === 'red' && 'bg-red-600 text-white', tone === 'light' && 'border-2 border-slate-300 bg-white text-slate-800')}>
      {children}
    </button>
  )
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-50">
      <div className="flex items-center gap-2 border-b bg-white p-3">
        <button type="button" onClick={onClose} aria-label="Quay lại" className="rounded-full p-2 hover:bg-slate-100"><ArrowLeft className="h-7 w-7" /></button>
        <div className="text-xl font-bold">{title}</div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-lg">{children}</div>
    </div>
  )
}

const inputCls = 'h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-xl'

function PhotoStrip({ photos, onAdd, onRemove, label }: { photos: QueuedPhoto[]; onAdd: () => void; onRemove: (k: string) => void; label: string }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {photos.map(p => (
          <div key={p.key} className="relative h-20 w-20 overflow-hidden rounded-lg border">
            <img src={URL.createObjectURL(p.blob)} alt="" className="h-full w-full object-cover" />
            <button type="button" onClick={() => onRemove(p.key)} className="absolute right-0 top-0 rounded-bl bg-black/60 p-1 text-white"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      <BigButton tone="light" onClick={onAdd}><Camera className="h-6 w-6" /> {label}</BigButton>
    </div>
  )
}

// ---------------------------------------------------------------------
// Trang
// ---------------------------------------------------------------------
type Sheet_ =
  | { kind: 'respond_reject' } | { kind: 'checklist' } | { kind: 'km'; point: 'start' | 'end' | 'handover' }
  | { kind: 'expense' } | { kind: 'incident' } | { kind: 'confirm' } | null

export default function DriverAppPage() {
  const { profile } = useAuth()
  const [orders, setOrders] = useState<DriverOrder[] | null>(null)
  const [fromCache, setFromCache] = useState<string | null>(null)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [selId, setSelId] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Sheet_>(null)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)

  const refreshQueue = useCallback(async () => setQueue(await queueAll().catch(() => [])), [])

  const load = useCallback(async () => {
    try {
      const r = await fetchMyOrders()
      setOrders(r.orders); setFromCache(r.fromCache ? r.savedAt : null); setError(null)
    } catch (e) { setError(String((e as { message?: string })?.message ?? e)); setOrders(o => o ?? []) }
  }, [])

  const sync = useCallback(async () => {
    setSyncing(true)
    try {
      const r = await flushQueue()
      await refreshQueue()
      if (r.sent > 0 || !r.offline) await load()
    } finally { setSyncing(false) }
  }, [load, refreshQueue])

  useEffect(() => {
    refreshQueue().then(() => sync())
    const on = () => { setOnline(true); sync() }
    const off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    const t = setInterval(() => { if (navigator.onLine) sync() }, 60_000)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(t) }
  }, [sync, refreshQueue])

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t) } }, [toast])

  const sel = orders?.find(o => o.id === selId) ?? null
  const pendingFor = useCallback((id: string) => queue.filter(q => q.order_id === id && !q.error), [queue])

  /** Thêm thao tác vào hàng đợi rồi thử gửi ngay. */
  const act = async (kind: QueueItem['kind'], o: DriverOrder, params: Record<string, unknown>, photos: QueuedPhoto[] = [], msg = 'Đã lưu') => {
    await enqueue(kind, o, { p_order: o.id, ...params }, photos)
    await refreshQueue()
    setSheet(null)
    setToast(navigator.onLine ? `${msg} — đang gửi…` : `${msg} — sẽ gửi khi có mạng`)
    sync()
  }

  if (!profile) return null

  const failed = queue.filter(q => q.error)
  const waiting = queue.length - failed.length

  return (
    <div className="mx-auto min-h-screen max-w-xl bg-slate-50 pb-10 text-slate-900">
      {/* Thanh trên */}
      <div className="sticky top-0 z-40 border-b bg-white">
        <div className="flex items-center gap-2 p-3">
          {sel ? (
            <button type="button" onClick={() => setSelId(null)} className="rounded-full p-2 hover:bg-slate-100" aria-label="Danh sách"><ArrowLeft className="h-7 w-7" /></button>
          ) : (
            <Link to="/" className="rounded-full p-2 hover:bg-slate-100" aria-label="Trang chủ"><Home className="h-7 w-7" /></Link>
          )}
          <div className="flex-1 text-xl font-bold">{sel ? sel.code : 'Lệnh của tôi'}</div>
          <button type="button" onClick={() => { load(); sync() }} className="rounded-full p-2 hover:bg-slate-100" aria-label="Tải lại">
            <RefreshCw className={cn('h-6 w-6', syncing && 'animate-spin')} />
          </button>
        </div>
        {(!online || waiting > 0) && (
          <button type="button" onClick={sync} className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-base font-semibold', online ? 'bg-amber-100 text-amber-900' : 'bg-slate-700 text-white')}>
            <CloudUpload className="h-5 w-5" />
            {!online ? 'Mất mạng — vẫn làm bình thường, sẽ tự gửi' : ''}{waiting > 0 ? ` Còn ${waiting} mục chưa gửi · Gửi ngay` : ''}
          </button>
        )}
        {fromCache && <div className="bg-slate-100 px-3 py-1 text-sm text-slate-600">Đang xem bản lưu lúc {new Date(fromCache).toLocaleString('vi-VN')}</div>}
      </div>

      {toast && <div className="fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-full bg-slate-900 px-5 py-3 text-lg text-white shadow-lg">{toast}</div>}

      <div className="space-y-4 p-3">
        {error && !orders?.length && <div className="rounded-xl bg-red-50 p-4 text-lg text-red-800">{error}</div>}

        {failed.length > 0 && (
          <div className="space-y-2 rounded-xl border-2 border-red-300 bg-red-50 p-3">
            <div className="text-lg font-bold text-red-800">Có {failed.length} mục máy chủ không nhận — xem lại:</div>
            {failed.map(f => (
              <div key={f.client_uuid} className="flex items-start gap-2 text-base">
                <div className="flex-1"><b>{ACTION_LABEL[f.kind]}</b> · {f.order_code}<div className="text-red-700">{f.error}</div></div>
                <button type="button" className="rounded-lg border border-red-300 px-3 py-2" onClick={async () => { await queueDelete(f.client_uuid); refreshQueue() }}>
                  <Trash2 className="h-5 w-5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {!sel && <OrderList orders={orders} pendingFor={pendingFor} onOpen={setSelId} />}
        {sel && <OrderDetail o={sel} pending={pendingFor(sel.id)} act={act} openSheet={setSheet} />}
      </div>

      {sel && sheet?.kind === 'respond_reject' && (
        <RejectSheet onClose={() => setSheet(null)} onSubmit={reason => act('respond', sel, {
          p_accept: false, p_reason: reason, p_at: new Date().toISOString(), p_device: deviceId(),
        }, [], 'Đã gửi từ chối')} />
      )}
      {sel && sheet?.kind === 'checklist' && <ChecklistSheet o={sel} onClose={() => setSheet(null)} act={act} />}
      {sel && sheet?.kind === 'km' && <KmSheet o={sel} point={sheet.point} onClose={() => setSheet(null)} act={act} />}
      {sel && sheet?.kind === 'expense' && <ExpenseSheet o={sel} onClose={() => setSheet(null)} act={act} />}
      {sel && sheet?.kind === 'incident' && <IncidentSheet o={sel} onClose={() => setSheet(null)} act={act} />}
      {sel && sheet?.kind === 'confirm' && <ConfirmSheet o={sel} onClose={() => setSheet(null)} act={act} />}
    </div>
  )
}

type Act = (kind: QueueItem['kind'], o: DriverOrder, params: Record<string, unknown>, photos?: QueuedPhoto[], msg?: string) => Promise<void>

// ---------------------------------------------------------------------
// Danh sách lệnh
// ---------------------------------------------------------------------
function OrderList({ orders, pendingFor, onOpen }: { orders: DriverOrder[] | null; pendingFor: (id: string) => QueueItem[]; onOpen: (id: string) => void }) {
  const groups = useMemo(() => {
    const m = new Map<string, DriverOrder[]>()
    for (const o of orders ?? []) {
      if (o.crew_status === 'cancelled') continue
      const k = dayKey(o.planned_start)
      m.set(k, [...(m.get(k) ?? []), o])
    }
    return [...m.entries()]
  }, [orders])
  if (orders === null) return <div className="p-6 text-center text-lg text-slate-500">Đang tải…</div>
  if (groups.length === 0) return <div className="rounded-xl bg-white p-6 text-center text-lg text-slate-600">Chưa có lệnh nào.</div>
  const today = dayKey(new Date().toISOString())
  return (
    <>
      {groups.map(([day, list]) => (
        <div key={day} className="space-y-2">
          <div className="px-1 text-base font-bold uppercase text-slate-500">{day === today ? 'Hôm nay' : fmtDay(list[0].planned_start)}</div>
          {list.map(o => {
            const st = STATUS_TEXT[o.status] ?? { text: o.status, cls: 'bg-slate-200' }
            const pend = pendingFor(o.id).map(q => q.kind)
            const ns = nextStep(o, pend)
            return (
              <button key={o.id} type="button" onClick={() => onOpen(o.id)}
                className="w-full space-y-1 rounded-2xl border-2 bg-white p-4 text-left shadow-sm active:bg-slate-50">
                <div className="flex items-center gap-2">
                  <div className="text-2xl font-bold">{fmtTime(o.planned_start)} – {fmtTime(o.planned_end)}</div>
                  <span className={cn('ml-auto rounded-full px-3 py-1 text-sm font-bold', st.cls)}>{st.text}</span>
                </div>
                <div className="text-lg">{o.code} · <b>{o.plate_number}</b> · {o.pax_count} khách</div>
                {o.title && <div className="text-lg text-slate-600">{o.title}</div>}
                {ns !== 'done' && ns !== 'wait' && <div className="text-lg font-semibold text-sky-700">▶ {NEXT_LABEL[ns]}</div>}
                {o.my_role === 'lai_phu' && <div className="text-base text-slate-500">Bạn là lái phụ</div>}
              </button>
            )
          })}
        </div>
      ))}
    </>
  )
}

const NEXT_LABEL: Record<string, string> = {
  respond: 'Nhận lệnh', checklist: 'Kiểm tra xe', start: 'Bắt đầu chuyến', checkin: 'Báo đã đến điểm',
  end: 'Kết thúc chuyến', confirm: 'Khách xác nhận',
}

// ---------------------------------------------------------------------
// Chi tiết lệnh
// ---------------------------------------------------------------------
function OrderDetail({ o, pending, act, openSheet }: { o: DriverOrder; pending: QueueItem[]; act: Act; openSheet: (s: Sheet_) => void }) {
  const pendKinds = pending.map(q => q.kind)
  const pendStops = pending.filter(q => q.kind === 'checkin').map(q => String(q.params.p_stop))
  const ns = nextStep(o, pendKinds)
  const stop = nextStop(o, pendStops)
  const [busy, setBusy] = useState(false)
  const st = STATUS_TEXT[o.status] ?? { text: o.status, cls: 'bg-slate-200' }
  const running = o.status === 'dang_chay' || pendKinds.includes('start')
  const ended = o.status === 'hoan_thanh' || pendKinds.includes('end')

  const checkin = async () => {
    if (!stop) return
    setBusy(true)
    const pos = await getPos()
    await act('checkin', o, {
      p_stop: stop.id, p_at: new Date().toISOString(), p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null,
      p_acc: pos?.acc ?? null, p_device: deviceId(),
    }, [], `Đã báo đến ${stop.name ?? 'điểm'}`)
    setBusy(false)
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <span className={cn('rounded-full px-3 py-1 text-sm font-bold', st.cls)}>{st.text}</span>
          {o.my_role === 'lai_phu' && <span className="text-base text-slate-500">Bạn là lái phụ</span>}
        </div>
        <div className="text-2xl font-bold">{o.plate_number} · {o.vehicle_type}</div>
        <div className="text-lg">{fmtDay(o.planned_start)} · {fmtTime(o.planned_start)} – {fmtTime(o.planned_end)} · {o.pax_count} khách</div>
        {o.title && <div className="text-lg text-slate-600">{o.title}</div>}
        {o.co_driver && <div className="text-lg">Cùng xe: {o.co_driver}</div>}
        {o.head && (
          <div className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-lg">
            <Shield className="h-5 w-5 text-amber-600" />
            <div className="flex-1">Trưởng đoàn: <b>{o.head.name}</b>{o.head.title ? ` (${o.head.title})` : ''}</div>
            {o.head.phone && <a href={`tel:${o.head.phone}`} className="flex items-center gap-1 rounded-xl bg-green-600 px-3 py-2 text-white"><Phone className="h-5 w-5" /> Gọi</a>}
          </div>
        )}
        {o.note && <div className="text-base text-slate-600">Ghi chú: {o.note}</div>}
        {(o.km_start !== null || o.km_end !== null) && (
          <div className="text-lg">Km đầu: <b>{o.km_start?.toLocaleString('vi-VN') ?? '—'}</b> · Km cuối: <b>{o.km_end?.toLocaleString('vi-VN') ?? '—'}</b></div>
        )}
      </div>

      {/* Lịch trình */}
      <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
        <div className="text-lg font-bold">Lịch trình</div>
        {o.stops.map(s => {
          const done = s.checked_in || pendStops.includes(s.id)
          return (
            <div key={s.id} className={cn('flex items-start gap-3 rounded-xl p-2 text-lg', stop?.id === s.id && running && 'bg-sky-50 ring-2 ring-sky-300')}>
              <div className={cn('mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold', done ? 'bg-green-600 text-white' : 'bg-slate-200')}>
                {done ? <Check className="h-4 w-4" /> : s.seq}
              </div>
              <div className="flex-1">
                <div className="font-semibold">{s.type === 'don' ? 'Đón' : s.type === 'tra' ? 'Trả' : 'Dừng'}: {s.name}</div>
                {s.address && s.address !== s.name && <div className="text-base text-slate-500">{s.address}</div>}
              </div>
              <div className="text-base text-slate-500">{fmtTime(s.planned_at)}</div>
              {s.lat && s.lng && (
                <a href={`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`} target="_blank" rel="noreferrer"
                  className="rounded-lg border p-2"><MapPin className="h-5 w-5" /></a>
              )}
            </div>
          )
        })}
      </div>

      {/* Nút bước tiếp theo */}
      <div className="space-y-3">
        {ns === 'respond' && (
          <>
            <BigButton tone="green" onClick={() => act('respond', o, { p_accept: true, p_reason: null, p_at: new Date().toISOString(), p_device: deviceId() }, [], 'Đã nhận lệnh')}>
              <CheckCircle2 className="h-7 w-7" /> NHẬN LỆNH
            </BigButton>
            <BigButton tone="light" onClick={() => openSheet({ kind: 'respond_reject' })}><X className="h-6 w-6" /> Từ chối</BigButton>
          </>
        )}
        {ns === 'checklist' && <BigButton onClick={() => openSheet({ kind: 'checklist' })}>🔍 KIỂM TRA XE TRƯỚC CHUYẾN</BigButton>}
        {ns === 'start' && <BigButton tone="green" onClick={() => openSheet({ kind: 'km', point: 'start' })}><Play className="h-7 w-7" /> BẮT ĐẦU CHUYẾN</BigButton>}
        {ns === 'checkin' && stop && <BigButton disabled={busy} onClick={checkin}><MapPin className="h-7 w-7" /> ĐÃ ĐẾN: {stop.name}</BigButton>}
        {ns === 'end' && <BigButton tone="red" onClick={() => openSheet({ kind: 'km', point: 'end' })}><Flag className="h-7 w-7" /> KẾT THÚC CHUYẾN</BigButton>}
        {ns === 'confirm' && <BigButton tone="green" onClick={() => openSheet({ kind: 'confirm' })}>✍ KHÁCH XÁC NHẬN</BigButton>}
        {ns === 'wait' && o.my_role === 'lai_phu' && <div className="rounded-xl bg-white p-4 text-center text-lg text-slate-600">Lái chính thực hiện các bước chính.</div>}
        {ns === 'done' && ended && <div className="rounded-xl bg-green-50 p-4 text-center text-lg font-semibold text-green-800">✓ Chuyến đã hoàn tất</div>}

        {running && !ended && ns === 'checkin' && (
          <BigButton tone="light" onClick={() => openSheet({ kind: 'km', point: 'end' })}><Flag className="h-6 w-6" /> Kết thúc chuyến sớm</BigButton>
        )}
        {(running || ended) && o.crew_status === 'active' && (
          <div className="grid grid-cols-2 gap-3">
            <BigButton tone="light" onClick={() => openSheet({ kind: 'expense' })}><Receipt className="h-6 w-6" /> Chi phí</BigButton>
            <BigButton tone="light" onClick={() => openSheet({ kind: 'incident' })}><AlertTriangle className="h-6 w-6" /> Sự cố</BigButton>
          </div>
        )}
        {(running && !ended && o.crew_status === 'active') && (
          <button type="button" className="w-full py-2 text-base text-slate-500 underline" onClick={() => openSheet({ kind: 'km', point: 'handover' })}>
            Ghi km bàn giao xe (đổi lái giữa chừng)
          </button>
        )}
        {o.crew_status !== 'active' && <div className="rounded-xl bg-slate-100 p-4 text-center text-lg">Bạn đã được thay ở lệnh này.</div>}
        {o.expense_total > 0 && <div className="text-center text-base text-slate-600">Đã khai chi phí: {Number(o.expense_total).toLocaleString('vi-VN')} đ</div>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------
// Các màn hình thao tác
// ---------------------------------------------------------------------
function RejectSheet({ onClose, onSubmit }: { onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  return (
    <Sheet title="Từ chối lệnh" onClose={onClose}>
      <div>Lý do (bắt buộc) — Đội xe sẽ nhận thông báo để gán lái khác:</div>
      <textarea className="min-h-[120px] w-full rounded-xl border-2 border-slate-300 p-3 text-xl" value={reason} onChange={e => setReason(e.target.value)} />
      {['Ốm', 'Việc gia đình', 'Trùng lịch khác'].map(r => (
        <button key={r} type="button" onClick={() => setReason(r)} className="mr-2 rounded-full border px-4 py-2">{r}</button>
      ))}
      <BigButton tone="red" disabled={!reason.trim()} onClick={() => onSubmit(reason.trim())}>GỬI TỪ CHỐI</BigButton>
    </Sheet>
  )
}

function useCamera() {
  const [cam, setCam] = useState<{ title: string; kind: PhotoKind; cb: (p: QueuedPhoto) => void } | null>(null)
  const open = (title: string, kind: PhotoKind, cb: (p: QueuedPhoto) => void) => setCam({ title, kind, cb })
  const node = cam ? (
    <CameraCapture title={cam.title} onClose={() => setCam(null)} onCapture={async blob => {
      const pos = await getPos()
      cam.cb(await makePhoto(cam.kind, blob, pos)); setCam(null)
    }} />
  ) : null
  return { open, node }
}

function ChecklistSheet({ o, onClose, act }: { o: DriverOrder; onClose: () => void; act: Act }) {
  const [tpl, setTpl] = useState<{ code: string; label: string; critical: boolean }[] | null>(null)
  const [res, setRes] = useState<Record<string, { ok: boolean | null; note: string }>>({})
  const [photos, setPhotos] = useState<QueuedPhoto[]>([])
  const cam = useCamera()
  useEffect(() => { fetchChecklistTemplate().then(setTpl) }, [])
  const all = tpl?.every(t => res[t.code]?.ok !== undefined && res[t.code]?.ok !== null) ?? false
  const anyFail = tpl?.some(t => res[t.code]?.ok === false) ?? false
  const submit = async () => {
    const pos = await getPos()
    await act('checklist', o, {
      p_items: tpl!.map(t => ({ code: t.code, ok: res[t.code].ok, note: res[t.code].note || null })),
      p_photo_ids: photos.map(p => `@photo:${p.key}`), p_at: new Date().toISOString(),
      p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_device: deviceId(),
    }, photos, 'Đã lưu kiểm tra xe')
  }
  return (
    <Sheet title="Kiểm tra xe trước chuyến" onClose={onClose}>
      {tpl === null ? <div>Đang tải…</div> : tpl.length === 0 ? <div>Chưa có danh mục — mở app khi có mạng một lần.</div> : tpl.map(t => (
        <div key={t.code} className="space-y-2 rounded-xl bg-white p-3 shadow-sm">
          <div className="text-xl font-semibold">{t.label}{t.critical && ' ⭐'}</div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setRes(r => ({ ...r, [t.code]: { ok: true, note: '' } }))}
              className={cn('h-14 rounded-xl border-2 text-xl font-bold', res[t.code]?.ok === true ? 'border-green-600 bg-green-600 text-white' : 'border-slate-300')}>Đạt</button>
            <button type="button" onClick={() => setRes(r => ({ ...r, [t.code]: { ok: false, note: r[t.code]?.note ?? '' } }))}
              className={cn('h-14 rounded-xl border-2 text-xl font-bold', res[t.code]?.ok === false ? 'border-red-600 bg-red-600 text-white' : 'border-slate-300')}>Không đạt</button>
          </div>
          {res[t.code]?.ok === false && (
            <input className={inputCls} placeholder="Ghi chú lỗi" value={res[t.code].note} onChange={e => setRes(r => ({ ...r, [t.code]: { ok: false, note: e.target.value } }))} />
          )}
        </div>
      ))}
      {anyFail && (
        <>
          <div className="rounded-xl bg-amber-50 p-3 text-amber-900">Có hạng mục không đạt — chụp ảnh để Đội xe / BDSC xem. Hạng mục ⭐ lỗi sẽ báo ngay cho Đội xe.</div>
          <PhotoStrip photos={photos} label="Chụp ảnh lỗi" onAdd={() => cam.open('Ảnh lỗi xe', 'kiem_tra_xe', p => setPhotos(x => [...x, p]))}
            onRemove={k => setPhotos(x => x.filter(p => p.key !== k))} />
        </>
      )}
      <BigButton disabled={!all} onClick={submit}>HOÀN TẤT KIỂM TRA</BigButton>
      {cam.node}
    </Sheet>
  )
}

function KmSheet({ o, point, onClose, act }: { o: DriverOrder; point: 'start' | 'end' | 'handover'; onClose: () => void; act: Act }) {
  const [photo, setPhoto] = useState<QueuedPhoto | null>(null)
  const [km, setKm] = useState('')
  const cam = useCamera()
  const opened = useRef(false)
  const kind: PhotoKind = point === 'start' ? 'dong_ho_dau' : point === 'end' ? 'dong_ho_cuoi' : 'dong_ho_ban_giao'
  const title = point === 'start' ? 'Bắt đầu chuyến' : point === 'end' ? 'Kết thúc chuyến' : 'Km bàn giao xe'
  // Mở camera ngay khi vào màn hình
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    cam.open('Chụp đồng hồ km', kind, setPhoto)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const value = Number(km.replace(/[^\d]/g, ''))
  const prev = point === 'end' ? o.km_start : null
  const submit = async () => {
    const pos = await getPos()
    await act(point === 'start' ? 'start' : point === 'end' ? 'end' : 'handover', o, {
      p_km: value, p_photo: `@photo:${photo!.key}`, p_at: new Date().toISOString(),
      p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, ...(point !== 'handover' ? { p_acc: pos?.acc ?? null } : {}),
      p_device: deviceId(),
    }, [photo!], point === 'start' ? 'Đã bắt đầu chuyến' : point === 'end' ? 'Đã kết thúc chuyến' : 'Đã ghi km bàn giao')
  }
  return (
    <Sheet title={title} onClose={onClose}>
      {photo ? (
        <img src={URL.createObjectURL(photo.blob)} alt="Ảnh đồng hồ" className="max-h-64 w-full rounded-xl object-contain" />
      ) : <div className="rounded-xl bg-amber-50 p-3">Bắt buộc chụp ảnh đồng hồ km.</div>}
      <BigButton tone="light" onClick={() => cam.open('Chụp đồng hồ km', kind, setPhoto)}><Camera className="h-6 w-6" /> {photo ? 'Chụp lại' : 'Chụp đồng hồ'}</BigButton>
      <div>Số km trên đồng hồ{prev ? ` (km đầu: ${prev.toLocaleString('vi-VN')})` : ''}</div>
      <input className={inputCls} inputMode="numeric" autoFocus value={km} onChange={e => setKm(e.target.value)} placeholder="VD 52340" />
      {prev !== null && value > 0 && value < prev && <div className="text-red-700">Số km nhỏ hơn km đầu chuyến — kiểm tra lại.</div>}
      <BigButton tone={point === 'end' ? 'red' : 'green'} disabled={!photo || !value} onClick={submit}>LƯU</BigButton>
      {cam.node}
    </Sheet>
  )
}

function ExpenseSheet({ o, onClose, act }: { o: DriverOrder; onClose: () => void; act: Act }) {
  const [type, setType] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [qty, setQty] = useState('')
  const [invoice, setInvoice] = useState('')
  const [tax, setTax] = useState('')
  const [vendor, setVendor] = useState('')
  const [paidBy, setPaidBy] = useState('tien_mat')
  const [photos, setPhotos] = useState<QueuedPhoto[]>([])
  const cam = useCamera()
  const t = EXPENSE_TYPES.find(x => x.code === type)
  const value = Number(amount.replace(/[^\d]/g, ''))
  const submit = () => act('expense', o, {
    p_type: type, p_amount: value, p_quantity: qty ? Number(qty.replace(',', '.')) : null, p_unit: t?.unit ?? null,
    p_vendor: vendor || null, p_tax_code: tax || null, p_invoice_no: invoice || null, p_invoice_date: null,
    p_paid_by: paidBy, p_photo_ids: photos.map(p => `@photo:${p.key}`), p_note: null, p_at: new Date().toISOString(),
  }, photos, 'Đã lưu chi phí')
  return (
    <Sheet title="Chi phí phát sinh" onClose={onClose}>
      <div className="grid grid-cols-3 gap-2">
        {EXPENSE_TYPES.map(e => (
          <button key={e.code} type="button" onClick={() => setType(e.code)}
            className={cn('flex h-20 flex-col items-center justify-center rounded-xl border-2 text-base font-semibold', type === e.code ? 'border-sky-600 bg-sky-50' : 'border-slate-300 bg-white')}>
            <span className="text-2xl">{e.icon}</span>{e.label}
          </button>
        ))}
      </div>
      {type && (
        <>
          <div>Số tiền (đồng)</div>
          <input className={inputCls} inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} />
          {value > 0 && <div className="text-base text-slate-600">{value.toLocaleString('vi-VN')} đ</div>}
          {t?.unit && (<><div>Số {t.unit}</div><input className={inputCls} inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></>)}
          <PhotoStrip photos={photos} label="Chụp hoá đơn / vé (bắt buộc)" onAdd={() => cam.open('Chụp chứng từ', 'chung_tu', p => setPhotos(x => [...x, p]))}
            onRemove={k => setPhotos(x => x.filter(p => p.key !== k))} />
          <details className="rounded-xl bg-white p-3">
            <summary className="text-base text-slate-600">Thêm số hoá đơn, mã số thuế (không bắt buộc)</summary>
            <div className="mt-2 space-y-2">
              <input className={inputCls} placeholder="Số hoá đơn" value={invoice} onChange={e => setInvoice(e.target.value)} />
              <input className={inputCls} placeholder="Mã số thuế người bán" inputMode="numeric" value={tax} onChange={e => setTax(e.target.value)} />
              <input className={inputCls} placeholder="Tên cửa hàng / trạm" value={vendor} onChange={e => setVendor(e.target.value)} />
              <select className={inputCls} value={paidBy} onChange={e => setPaidBy(e.target.value)}>
                <option value="tien_mat">Tiền mặt (lái ứng)</option><option value="chuyen_khoan">Chuyển khoản</option>
                <option value="the_cong_ty">Thẻ công ty</option><option value="etc">Thu phí không dừng</option>
              </select>
            </div>
          </details>
          <BigButton disabled={!value || photos.length === 0} onClick={submit}>LƯU CHI PHÍ</BigButton>
        </>
      )}
      {cam.node}
    </Sheet>
  )
}

function IncidentSheet({ o, onClose, act }: { o: DriverOrder; onClose: () => void; act: Act }) {
  const [type, setType] = useState<string | null>(null)
  const [desc, setDesc] = useState('')
  const [support, setSupport] = useState(false)
  const [photos, setPhotos] = useState<QueuedPhoto[]>([])
  const cam = useCamera()
  const submit = async () => {
    const pos = await getPos()
    await act('incident', o, {
      p_type: type, p_description: desc.trim(), p_need_support: support, p_photo_ids: photos.map(p => `@photo:${p.key}`),
      p_at: new Date().toISOString(), p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null,
    }, photos, 'Đã báo sự cố')
  }
  return (
    <Sheet title="Báo sự cố" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        {INCIDENT_TYPES.map(i => (
          <button key={i.code} type="button" onClick={() => setType(i.code)}
            className={cn('h-14 rounded-xl border-2 text-lg font-semibold', type === i.code ? 'border-red-600 bg-red-50' : 'border-slate-300 bg-white')}>{i.label}</button>
        ))}
      </div>
      <div>Mô tả</div>
      <textarea className="min-h-[100px] w-full rounded-xl border-2 border-slate-300 p-3 text-xl" value={desc} onChange={e => setDesc(e.target.value)} />
      <label className="flex items-center gap-3 rounded-xl bg-white p-3 text-xl">
        <input type="checkbox" className="h-7 w-7" checked={support} onChange={e => setSupport(e.target.checked)} /> Cần Đội xe hỗ trợ ngay
      </label>
      <PhotoStrip photos={photos} label="Chụp ảnh" onAdd={() => cam.open('Ảnh sự cố', 'su_co', p => setPhotos(x => [...x, p]))}
        onRemove={k => setPhotos(x => x.filter(p => p.key !== k))} />
      <BigButton tone="red" disabled={!type || !desc.trim()} onClick={submit}>GỬI BÁO SỰ CỐ</BigButton>
      {cam.node}
    </Sheet>
  )
}

function ConfirmSheet({ o, onClose, act }: { o: DriverOrder; onClose: () => void; act: Act }) {
  const [mode, setMode] = useState<'ky' | 'giay'>('ky')
  const [name, setName] = useState(o.head?.name ?? '')
  const [title, setTitle] = useState(o.head?.title ?? '')
  const [endAt, setEndAt] = useState(new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16))
  const [overtime, setOvertime] = useState(false)
  const [rating, setRating] = useState(0)
  const [paper, setPaper] = useState<QueuedPhoto | null>(null)
  const pad = useRef<SignaturePadHandle>(null)
  const cam = useCamera()
  const submit = async () => {
    const pos = await getPos()
    const base = {
      p_signer_name: name.trim() || null, p_signer_title: title || null, p_confirmed_end_at: endAt ? new Date(endAt).toISOString() : null,
      p_overtime: overtime, p_rating: rating || null, p_comment: null, p_at: new Date().toISOString(),
      p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null,
    }
    if (mode === 'ky') {
      const blob = await pad.current!.toBlob()
      if (!blob) return
      const sig = await makePhoto('chu_ky', blob, pos)
      await act('confirm', o, { ...base, p_method: 'ky_app', p_signature_photo: `@photo:${sig.key}`, p_paper_photo: null }, [sig], 'Đã lưu xác nhận')
    } else {
      await act('confirm', o, { ...base, p_method: 'phieu_giay', p_signature_photo: null, p_paper_photo: `@photo:${paper!.key}` }, [paper!], 'Đã lưu ảnh phiếu')
    }
  }
  return (
    <Sheet title="Khách xác nhận hoàn thành" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setMode('ky')} className={cn('h-14 rounded-xl border-2 text-lg font-bold', mode === 'ky' ? 'border-sky-600 bg-sky-50' : 'border-slate-300 bg-white')}>Ký trên máy</button>
        <button type="button" onClick={() => setMode('giay')} className={cn('h-14 rounded-xl border-2 text-lg font-bold', mode === 'giay' ? 'border-sky-600 bg-sky-50' : 'border-slate-300 bg-white')}>Chụp phiếu giấy</button>
      </div>
      <div>Người xác nhận</div>
      <input className={inputCls} value={name} onChange={e => setName(e.target.value)} />
      <input className={inputCls} placeholder="Chức danh" value={title} onChange={e => setTitle(e.target.value)} />
      <div>Giờ kết thúc phục vụ</div>
      <input className={inputCls} type="datetime-local" value={endAt} onChange={e => setEndAt(e.target.value)} />
      <label className="flex items-center gap-3 rounded-xl bg-white p-3 text-xl">
        <input type="checkbox" className="h-7 w-7" checked={overtime} onChange={e => setOvertime(e.target.checked)} /> Khách đồng ý phục vụ ngoài giờ
      </label>
      <div className="flex justify-center gap-1 text-4xl">
        {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" onClick={() => setRating(n)} className={n <= rating ? 'text-amber-400' : 'text-slate-300'}>★</button>)}
      </div>
      {mode === 'ky' ? (
        <>
          <div>Mời khách ký vào ô dưới:</div>
          <SignaturePad ref={pad} />
          <BigButton tone="light" onClick={() => pad.current?.clear()}>Ký lại</BigButton>
          <BigButton tone="green" disabled={!name.trim()} onClick={submit}>XÁC NHẬN</BigButton>
        </>
      ) : (
        <>
          {paper && <img src={URL.createObjectURL(paper.blob)} alt="Phiếu" className="max-h-64 w-full rounded-xl object-contain" />}
          <BigButton tone="light" onClick={() => cam.open('Chụp phiếu xác nhận', 'phieu_xac_nhan', setPaper)}><Camera className="h-6 w-6" /> {paper ? 'Chụp lại' : 'Chụp phiếu có chữ ký'}</BigButton>
          <BigButton tone="green" disabled={!paper} onClick={submit}>GỬI ẢNH PHIẾU</BigButton>
          <div className="text-base text-slate-500">Phiếu giấy cần KHKD kiểm tra trước khi tính là đã xác nhận.</div>
        </>
      )}
      {cam.node}
    </Sheet>
  )
}
