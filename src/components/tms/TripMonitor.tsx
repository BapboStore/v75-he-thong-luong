/**
 * TMS GĐ4 — phía cán bộ (v0.46): khối Sự cố / Chờ kiểm tra xác nhận / Thiếu xác nhận
 * trên trang Điều xe, và Nhật ký chuyến trong chi tiết lệnh.
 */
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, FileCheck2, Image as ImageIcon, MapPin, Timer, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { tmsErrorText } from '@/lib/tms'
import {
  CONFIRM_STATUS_LABEL, EVENT_LABEL, EXPENSE_LABEL, INCIDENT_LABEL, addLateConfirmation, getTripLog, handleIncident,
  listMissingConfirmations, listOpenIncidents, listPendingConfirmations, photoPathsByIds, reviewConfirmation,
  tripPhotoUrl, waiveConfirmation, type Confirmation, type Incident, type MissingConfirm,
} from '@/lib/tmsTrip'
import { fmtDT } from '@/lib/tmsDispatch'
import { cn } from '@/lib/utils'

/** Nút xem ảnh (mở link ký sẵn 1 giờ). */
function PhotoLink({ path, label = 'Ảnh' }: { path: string | null | undefined; label?: string }) {
  if (!path) return null
  return (
    <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline"
      onClick={async () => { try { window.open(await tripPhotoUrl(path), '_blank', 'noopener') } catch { alert('Không mở được ảnh.') } }}>
      <ImageIcon className="h-3 w-3" /> {label}
    </button>
  )
}

const mapLink = (lat: number | null, lng: number | null) =>
  lat && lng ? <a className="inline-flex items-center gap-1 text-primary hover:underline" target="_blank" rel="noreferrer"
    href={`https://www.google.com/maps?q=${lat},${lng}`}><MapPin className="h-3 w-3" /> Bản đồ</a> : null

export function TripMonitor({ nameOf, canReview, canWaive, canAddLate, onOpenOrder }: {
  nameOf: Map<string, string>; canReview: boolean; canWaive: boolean; canAddLate: boolean; onOpenOrder: (id: string) => void
}) {
  const [incidents, setIncidents] = useState<Incident[]>([])
  const [pending, setPending] = useState<Confirmation[]>([])
  const [missing, setMissing] = useState<MissingConfirm[]>([])
  const [paths, setPaths] = useState<Map<string, string>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [lateFor, setLateFor] = useState<string | null>(null)

  const reload = async () => {
    try {
      const [i, p, m] = await Promise.all([listOpenIncidents(), listPendingConfirmations(), listMissingConfirmations()])
      setIncidents(i); setPending(p); setMissing(m)
      setPaths(await photoPathsByIds([...p.map(c => c.paper_photo_id), ...p.map(c => c.signature_photo_id), ...i.flatMap(x => x.photo_ids)].filter(Boolean) as string[]))
    } catch (e) { setError(tmsErrorText(e, 'Không tải được theo dõi chuyến.')) }
  }
  useEffect(() => { reload() }, [])

  const run = async (fn: () => Promise<void>) => {
    setError(null)
    try { await fn(); await reload() } catch (e) { setError(tmsErrorText(e, 'Thao tác thất bại.')) }
  }

  const now = Date.now()
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {error && <Alert variant="destructive" className="lg:col-span-3"><AlertDescription>{error}</AlertDescription></Alert>}

      <div className="rounded-lg border p-3">
        <div className="mb-2 flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 text-red-600" /> Sự cố đang mở ({incidents.length})</div>
        {incidents.length === 0 ? <div className="text-sm text-muted-foreground">Không có sự cố.</div> : (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {incidents.map(i => (
              <div key={i.id} className={cn('rounded border p-2 text-sm', i.need_support && 'border-red-400 bg-red-50 dark:bg-red-950/20')}>
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" className="font-mono text-xs hover:underline" onClick={() => onOpenOrder(i.order_id)}>{i.trip_orders?.code}</button>
                  <Badge variant={i.need_support ? 'destructive' : 'warning'}>{INCIDENT_LABEL[i.incident_type]}</Badge>
                  {i.status === 'dang_xu_ly' && <Badge variant="info">Đang xử lý</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">{fmtDT(i.occurred_at)}</span>
                </div>
                <div>{nameOf.get(i.driver_id)}: {i.description}</div>
                <div className="flex flex-wrap gap-2 text-xs">
                  {mapLink(i.lat, i.lng)}
                  {i.photo_ids.map((p, k) => <PhotoLink key={p} path={paths.get(p)} label={`Ảnh ${k + 1}`} />)}
                </div>
                <div className="mt-1 flex gap-1">
                  {i.status === 'mo' && <Button size="sm" variant="outline" onClick={() => run(() => handleIncident(i.id, 'dang_xu_ly', 'Đã tiếp nhận'))}>Tiếp nhận</Button>}
                  <Button size="sm" variant="outline" onClick={() => {
                    const note = prompt('Kết quả xử lý:')
                    if (note) run(() => handleIncident(i.id, 'da_xu_ly', note))
                  }}><Check className="mr-1 h-3 w-3" /> Đã xử lý</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg border p-3">
        <div className="mb-2 flex items-center gap-2 font-semibold"><FileCheck2 className="h-4 w-4 text-sky-600" /> Chờ kiểm tra xác nhận ({pending.length})</div>
        {pending.length === 0 ? <div className="text-sm text-muted-foreground">Không có phiếu chờ kiểm tra.</div> : (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {pending.map(c => (
              <div key={c.id} className="rounded border p-2 text-sm">
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" className="font-mono text-xs hover:underline" onClick={() => onOpenOrder(c.order_id)}>{c.trip_orders?.code}</button>
                  <Badge variant="outline">{c.method === 'phieu_giay' ? 'Phiếu giấy' : 'Bổ sung sau'}</Badge>
                  <span className="ml-auto text-xs text-muted-foreground">{fmtDT(c.occurred_at)}</span>
                </div>
                <div>{c.signer_name ?? '—'}{c.overtime_confirmed ? ' · đồng ý ngoài giờ' : ''}{c.confirmed_end_at ? ` · kết thúc ${fmtDT(c.confirmed_end_at)}` : ''}</div>
                <PhotoLink path={paths.get(c.paper_photo_id ?? '')} label="Xem phiếu" />
                {canReview && (
                  <div className="mt-1 flex gap-1">
                    <Button size="sm" onClick={() => run(() => reviewConfirmation(c.id, true, null))}><Check className="mr-1 h-3 w-3" /> Chấp nhận</Button>
                    <Button size="sm" variant="outline" onClick={() => {
                      const note = prompt('Lý do không chấp nhận (lái/KHKD phải bổ sung):')
                      if (note) run(() => reviewConfirmation(c.id, false, note))
                    }}><X className="mr-1 h-3 w-3" /> Không chấp nhận</Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg border p-3">
        <div className="mb-2 flex items-center gap-2 font-semibold"><Timer className="h-4 w-4 text-amber-600" /> Thiếu xác nhận — khoá thanh toán ({missing.length})</div>
        {missing.length === 0 ? <div className="text-sm text-muted-foreground">Không có chuyến thiếu xác nhận.</div> : (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {missing.map(m => {
              const late = m.confirmation_due_at && new Date(m.confirmation_due_at).getTime() < now
              return (
                <div key={m.id} className="rounded border p-2 text-sm">
                  <div className="flex flex-wrap items-center gap-1">
                    <button type="button" className="font-mono text-xs hover:underline" onClick={() => onOpenOrder(m.id)}>{m.code}</button>
                    <Badge variant={m.confirmation_status === 'qua_han' || late ? 'destructive' : 'warning'}>{CONFIRM_STATUS_LABEL[m.confirmation_status]}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">Kết thúc {fmtDT(m.actual_end_at)} · hạn bổ sung {fmtDT(m.confirmation_due_at)}</div>
                  {m.confirmation_note && <div className="text-xs text-destructive">{m.confirmation_note}</div>}
                  <div className="mt-1 flex gap-1">
                    {canAddLate && <Button size="sm" variant="outline" onClick={() => { setLateFor(m.id); fileRef.current?.click() }}><Upload className="mr-1 h-3 w-3" /> Bổ sung</Button>}
                    {canWaive && <Button size="sm" variant="outline" onClick={() => {
                      const r = prompt('Lý do miễn xác nhận:')
                      if (r) run(() => waiveConfirmation(m.id, r))
                    }}>Miễn</Button>}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f || !lateFor) return
          const signer = prompt('Người xác nhận (tên khách / cơ quan):') ?? null
          run(() => addLateConfirmation(lateFor, f, signer))
        }} />
      </div>
    </div>
  )
}

export function TripLog({ orderId, nameOf }: { orderId: string; nameOf: Map<string, string> }) {
  const [log, setLog] = useState<Awaited<ReturnType<typeof getTripLog>> | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    getTripLog(orderId).then(setLog).catch(e => setError(tmsErrorText(e, 'Không tải được nhật ký chuyến.')))
  }, [orderId])
  if (error) return <div className="text-sm text-destructive">{error}</div>
  if (!log) return <div className="text-sm text-muted-foreground">Đang tải nhật ký…</div>
  const photoPath = new Map(log.photos.map(p => [p.id, p.storage_path]))
  const flagged = [...log.events, ...log.photos, ...log.expenses].filter(x => x.flag).length
  return (
    <div className="space-y-3 text-sm">
      {flagged > 0 && <Alert><AlertDescription>⚠ {flagged} mục có cờ cần xem khi đối soát.</AlertDescription></Alert>}
      <div className="space-y-1">
        {log.events.length === 0 && <div className="text-muted-foreground">Lái xe chưa thao tác.</div>}
        {log.events.map(e => (
          <div key={e.id} className={cn('flex flex-wrap items-center gap-2 rounded border px-2 py-1', e.flag && 'border-amber-300 bg-amber-50 dark:bg-amber-950/20')}>
            <span className="w-28 text-xs text-muted-foreground">{fmtDT(e.occurred_at)}</span>
            <b>{EVENT_LABEL[e.event_type] ?? e.event_type}</b>
            <span className="text-muted-foreground">{nameOf.get(e.driver_id)}</span>
            {e.data && 'km' in e.data ? <span>· {Number(e.data.km).toLocaleString('vi-VN')} km</span> : null}
            {e.data && 'reason' in e.data ? <span>· {String(e.data.reason)}</span> : null}
            {mapLink(e.lat, e.lng)}
            {e.flag && <span className="text-amber-700">⚠ {e.flag}</span>}
            {Math.abs(new Date(e.received_at).getTime() - new Date(e.occurred_at).getTime()) > 10 * 60_000 &&
              <span className="text-xs text-muted-foreground">(gửi lúc {fmtDT(e.received_at)})</span>}
          </div>
        ))}
      </div>
      {log.photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {log.photos.map(p => <span key={p.id} className={cn(p.flag && 'text-amber-700')}><PhotoLink path={p.storage_path} label={p.kind.replace(/_/g, ' ')} />{p.flag ? ' ⚠' : ''}</span>)}
        </div>
      )}
      {log.expenses.length > 0 && (
        <div className="space-y-1">
          <div className="font-semibold">Chi phí lái khai ({log.expenses.reduce((s, x) => s + Number(x.amount), 0).toLocaleString('vi-VN')} đ)</div>
          {log.expenses.map(x => (
            <div key={x.id} className={cn('flex flex-wrap items-center gap-2 rounded border px-2 py-1', x.flag && 'border-amber-300 bg-amber-50 dark:bg-amber-950/20')}>
              <span className="w-28 text-xs text-muted-foreground">{fmtDT(x.occurred_at)}</span>
              <b>{EXPENSE_LABEL[x.expense_type]}</b>
              <span>{Number(x.amount).toLocaleString('vi-VN')} đ{x.quantity ? ` · ${x.quantity} ${x.unit ?? ''}` : ''}</span>
              {x.invoice_no && <span className="text-muted-foreground">HĐ {x.invoice_no}</span>}
              {x.photo_ids.map((id, k) => <PhotoLink key={id} path={photoPath.get(id)} label={`CT ${k + 1}`} />)}
              {x.flag && <span className="text-amber-700">⚠ {x.flag}</span>}
            </div>
          ))}
        </div>
      )}
      {log.confirmations.length > 0 && (
        <div className="space-y-1">
          <div className="font-semibold">Xác nhận của khách</div>
          {log.confirmations.map(c => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 rounded border px-2 py-1">
              <b>{c.method === 'ky_app' ? 'Ký trên app' : c.method === 'phieu_giay' ? 'Phiếu giấy' : 'Bổ sung sau'}</b>
              <span>{c.signer_name}{c.signer_title ? ` (${c.signer_title})` : ''}</span>
              {c.rating ? <span>{'★'.repeat(c.rating)}</span> : null}
              {c.overtime_confirmed && <Badge variant="info">Đồng ý ngoài giờ</Badge>}
              <Badge variant={c.review_status === 'hop_le' ? 'success' : c.review_status === 'bi_tu_choi' ? 'destructive' : 'warning'}>
                {c.review_status === 'hop_le' ? 'Hợp lệ' : c.review_status === 'bi_tu_choi' ? 'Không chấp nhận' : 'Chờ kiểm tra'}
              </Badge>
              <PhotoLink path={photoPath.get(c.signature_photo_id ?? c.paper_photo_id ?? '')} label="Xem" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
