/**
 * TMS GĐ2B — Chi tiết 1 phiếu sửa chữa / bảo dưỡng (v0.48, migration 052).
 * Báo giá + so sánh + cờ chống khai khống · duyệt · thực hiện · nghiệm thu · file.
 * Quyền thật do RPC/RLS; cờ can* chỉ để ẩn nút.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, ArrowLeft, Camera, Check, ExternalLink, FileUp, Flag, Pencil, Plus, Send, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { tmsErrorText, type Row, type TmsRole } from '@/lib/tms'
import { vehicleFileUrl, type MaintenanceLevel } from '@/lib/tmsFleet'
import {
  APPROVER_LABEL, DISPOSITION_LABEL, FILE_KIND_LABEL, FLAG_LABEL, ITEM_TYPE_LABEL, POSITION_OPTIONS, QUOTE_STATUS_LABEL,
  REPAIR_KIND_LABEL, REPAIR_PLACE_LABEL, REPAIR_SOURCE_LABEL, REPAIR_STATUS_LABEL, REPAIR_STEPS,
  acceptRepair, approvalLevel, cancelRepair, compareQuotes, createQuote, daysInShop, decideQuote, deleteQuote,
  deleteQuoteItem, finishRepair, getRepairOrder, hasEnoughQuotes, itemDone, itemsNeedingJustification, listQuotes,
  listRepairFiles, positionLabel, receiveRepair, saveQuoteItem, setDiagnosis, setQuoteFile, startRepair, submitQuote,
  uploadRepairFile,
  type ApprovalLevel, type Disposition, type FileKind, type ItemType, type Part, type QuoteItem, type RepairFile,
  type RepairOrder, type RepairPlace, type RepairQuote,
} from '@/lib/tmsRepair'
import { cn, fmtVND } from '@/lib/utils'

interface Props {
  orderId: string
  vehicles: Row[]
  vendors: Row[]
  parts: Part[]
  levels: MaintenanceLevel[]
  nameOf: Map<string, string>
  settings: { levels: ApprovalLevel[]; minQuotes: { amount: number; count: number }; overdueDays: number }
  has: (r: TmsRole, d?: string | null) => boolean
  isHead: boolean
  userId: string
  onBack: () => void
  onChanged: () => void
}

const fmtDT = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const fmtKm = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${Math.round(Number(n)).toLocaleString('vi-VN')} km`)
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/\./g, '').replace(',', '.')))
const numDec = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))
const isoToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })

const QUOTE_BADGE: Record<string, 'secondary' | 'warning' | 'success' | 'destructive' | 'outline'> = {
  nhap: 'secondary', trinh: 'warning', duyet: 'success', tu_choi: 'destructive', khong_chon: 'outline',
}

function FileLink({ path, children }: { path: string; children?: ReactNode }) {
  return (
    <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline"
      onClick={async () => { try { window.open(await vehicleFileUrl(path), '_blank', 'noopener') } catch { alert('Không mở được file.') } }}>
      <ExternalLink className="h-3 w-3" /> {children ?? 'Xem'}
    </button>
  )
}

function Flags({ item }: { item: Pick<QuoteItem, 'flags' | 'flag_note'> }) {
  if (!item.flags.length) return null
  return (
    <div className="mt-1 space-y-1">
      <div className="flex flex-wrap gap-1">
        {item.flags.map(f => (
          <span key={f} className="inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">
            <Flag className="h-3 w-3" />{FLAG_LABEL[f] ?? f}
          </span>
        ))}
      </div>
      {item.flag_note && <div className="whitespace-pre-line text-xs text-red-700">{item.flag_note}</div>}
    </div>
  )
}

interface ItemForm {
  id?: string; item_type: ItemType; part_id: string; description: string; position: string; unit: string
  qty: string; unit_price: string; from_stock: boolean; warranty_months: string; warranty_km: string; justification: string
}
const emptyItem = (): ItemForm => ({
  item_type: 'phu_tung', part_id: '', description: '', position: '', unit: '', qty: '1', unit_price: '',
  from_stock: false, warranty_months: '', warranty_km: '', justification: '',
})

export function RepairDetail({ orderId, vehicles, vendors, parts, levels, nameOf, settings, has, isHead, userId, onBack, onChanged }: Props) {
  const [order, setOrder] = useState<RepairOrder | null>(null)
  const [quotes, setQuotes] = useState<RepairQuote[]>([])
  const [files, setFiles] = useState<RepairFile[]>([])
  const [error, setError] = useState<string | null>(null)
  const [banner, setBanner] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    try {
      const [o, q, f] = await Promise.all([getRepairOrder(orderId), listQuotes(orderId), listRepairFiles(orderId)])
      setOrder(o); setQuotes(q); setFiles(f)
    } catch (e) { setError(tmsErrorText(e, 'Không tải được phiếu.')) }
  }, [orderId])
  useEffect(() => { reload() }, [reload])

  /** Chạy 1 thao tác: khoá nút, báo lỗi dễ hiểu, nạp lại. */
  const run = async (fn: () => Promise<unknown>, okMsg?: string): Promise<boolean> => {
    setBusy(true); setError(null); setBanner(null)
    try { await fn(); if (okMsg) setBanner(okMsg); await reload(); onChanged(); return true }
    catch (e) { setError(tmsErrorText(e, 'Thao tác không thành công.')); return false }
    finally { setBusy(false) }
  }

  // ── Hộp thoại ──
  const [receive, setReceive] = useState<{ km: string; diagnosis: string; off_road: boolean } | null>(null)
  const [newQuote, setNewQuote] = useState<{ place: RepairPlace; vendor_id: string; note: string } | null>(null)
  const [itemFor, setItemFor] = useState<{ quote: RepairQuote; form: ItemForm } | null>(null)
  const [submitFor, setSubmitFor] = useState<{ quote: RepairQuote; reason: string } | null>(null)
  const [decideFor, setDecideFor] = useState<{ quote: RepairQuote; approve: boolean; note: string } | null>(null)
  const [doneFor, setDoneFor] = useState<{ item: QuoteItem; qty: string; note: string; serial: string; disposition: Disposition | '' } | null>(null)
  const [finish, setFinish] = useState<{ invoice_no: string; seller_tax: string; invoice_date: string; invoice_amount: string; file_id: string; w_m: string; w_km: string } | null>(null)
  const [accept, setAccept] = useState<{ accept: boolean; km: string; note: string } | null>(null)
  const [cancel, setCancel] = useState<string | null>(null)
  const [diag, setDiag] = useState<string | null>(null)
  const [upKind, setUpKind] = useState<FileKind>('hu_hong')
  const fileInput = useRef<HTMLInputElement>(null)
  const pendingUpload = useRef<{ kind: FileKind; itemId?: string; then?: (f: RepairFile) => Promise<void> | void } | null>(null)

  const pickFile = (kind: FileKind, itemId?: string, then?: (f: RepairFile) => Promise<void> | void) => {
    pendingUpload.current = { kind, itemId, then }
    fileInput.current?.click()
  }
  const onFile = async (file: File | undefined) => {
    const p = pendingUpload.current
    if (!file || !p || !order) return
    await run(async () => { const f = await uploadRepairFile(order, p.kind, file, p.itemId); await p.then?.(f) }, 'Đã tải file.')
    if (fileInput.current) fileInput.current.value = ''
  }

  const vehicle = useMemo(() => vehicles.find(v => v.id === order?.vehicle_id), [vehicles, order])
  const partMap = useMemo(() => new Map(parts.map(p => [p.id, p])), [parts])
  const garages = useMemo(() => vendors.filter(v => Array.isArray(v.kinds) && (v.kinds as string[]).includes('gara') && v.status === 'active' && !v.deleted_at), [vendors])
  const fileMap = useMemo(() => new Map(files.map(f => [f.id, f])), [files])

  if (!order) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="mr-1 h-4 w-4" />Danh sách</Button>
        {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
          : <div className="text-sm text-muted-foreground">Đang tải phiếu…</div>}
      </div>
    )
  }

  const isBdsc = has('bdsc')
  const isTeam = has('doi_xe', order.team_department_id)
  const isBgd = has('bgd')
  const closed = order.status === 'hoan_thanh' || order.status === 'huy'
  const approvedQuotes = quotes.filter(q => q.status === 'duyet')
  const pendingQuote = quotes.find(q => q.status === 'trinh')
  const currentRound = Math.max(0, ...approvedQuotes.map(q => q.round)) + 1
  const canAddQuote = isBdsc && ['tiep_nhan', 'cho_duyet', 'da_duyet', 'dang_sua'].includes(order.status)
  const canStart = isBdsc && (order.status === 'da_duyet' || (order.status === 'tiep_nhan' && order.priority === 'khan'))
  const canCancel = !closed && order.status !== 'cho_nghiem_thu' && (
    (order.status === 'yeu_cau' && (isBdsc || isTeam))
    || ((order.status === 'da_duyet' || order.status === 'dang_sua' || order.approved_total > 0) ? (isHead || isBgd) : isBdsc))
  const days = daysInShop(order.in_at, order.out_at, new Date())
  const rounds = [...new Set(quotes.map(q => q.round))].sort((a, b) => a - b)
  const stepIdx = REPAIR_STEPS.indexOf(order.status)

  const canDecide = (q: RepairQuote) => {
    if (q.status !== 'trinh' || q.created_by === userId || q.submitted_by === userId) return false
    const lv = approvalLevel(settings.levels, Number(order.approved_total), Number(q.total_amount), !!q.sole_source_reason)
    return isBgd || (lv === 'bdsc_head' && isHead)
  }

  const saveItem = async () => {
    if (!itemFor) return
    const f = itemFor.form
    const part = partMap.get(f.part_id)
    const ok = await run(() => saveQuoteItem(itemFor.quote.id, f.id, itemFor.quote.repair_quote_items.length + 1, {
      item_type: f.item_type, part_id: f.part_id || null, description: f.description.trim() || part?.name || '',
      position: f.position || null, unit: f.unit.trim() || part?.unit || 'lần', qty: numDec(f.qty) ?? 0,
      unit_price: num(f.unit_price) ?? 0, from_stock: itemFor.quote.place === 'tram' && f.from_stock,
      warranty_months: num(f.warranty_months), warranty_km: num(f.warranty_km), justification: f.justification.trim() || null,
    }))
    if (ok) setItemFor(null)
  }

  return (
    <div className="space-y-5">
      <input ref={fileInput} type="file" accept="image/*,application/pdf" capture="environment" className="hidden"
        onChange={e => onFile(e.target.files?.[0])} />

      {/* ── Đầu phiếu ── */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={onBack}><ArrowLeft className="mr-1 h-4 w-4" />Danh sách</Button>
          <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            {order.code} · {String(vehicle?.plate_number ?? '')}
            <Badge variant={order.status === 'hoan_thanh' ? 'success' : order.status === 'huy' ? 'outline' : order.status === 'cho_duyet' || order.status === 'cho_nghiem_thu' ? 'warning' : 'info'}>
              {REPAIR_STATUS_LABEL[order.status]}
            </Badge>
            {order.priority === 'khan' && <Badge variant="destructive">Khẩn</Badge>}
          </h2>
          <div className="text-sm text-muted-foreground">
            {REPAIR_KIND_LABEL[order.kind]}{order.maintenance_level_id ? ` · ${levels.find(l => l.id === order.maintenance_level_id)?.name ?? ''}` : ''}
            {' · '}{nameOf.get(order.team_department_id) ?? ''} · {REPAIR_SOURCE_LABEL[order.source]} · lập {fmtDT(order.created_at)}
          </div>
          <div className="text-sm">
            Km vào: <b>{fmtKm(order.odometer_in_km)}</b>
            {order.odometer_out_km !== null && <> · Km ra: <b>{fmtKm(order.odometer_out_km)}</b></>}
            {' · '}{order.off_road ? 'Xe nằm xưởng' : 'Xe vẫn chạy được'}
            {days !== null && <> · <span className={cn(!closed && days > settings.overdueDays && 'font-semibold text-red-600')}>{days} ngày{closed ? '' : ' trong xưởng'}</span></>}
            {order.place && <> · {REPAIR_PLACE_LABEL[order.place]}{order.vendor_id ? `: ${nameOf.get(order.vendor_id) ?? ''}` : ''}</>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {order.status === 'yeu_cau' && isBdsc && (
            <Button onClick={() => setReceive({ km: '', diagnosis: '', off_road: order.off_road })} disabled={busy}>Tiếp nhận xe</Button>
          )}
          {canAddQuote && (
            <Button variant="outline" onClick={() => setNewQuote({ place: 'tram', vendor_id: '', note: '' })} disabled={busy}>
              <Plus className="mr-1 h-4 w-4" />{currentRound > 1 ? 'Báo giá bổ sung' : 'Thêm báo giá'}
            </Button>
          )}
          {canStart && <Button onClick={() => run(() => startRepair(order.id), 'Đã chuyển sang Đang sửa.')} disabled={busy}>Bắt đầu sửa</Button>}
          {order.status === 'dang_sua' && isBdsc && (
            <Button disabled={busy} onClick={() => setFinish({
              invoice_no: order.invoice_no ?? '', seller_tax: order.invoice_seller_tax ?? '', invoice_date: order.invoice_date ?? isoToday(),
              invoice_amount: order.invoice_amount ? String(order.invoice_amount) : '', file_id: order.invoice_file_id ?? '',
              w_m: order.warranty_months?.toString() ?? '', w_km: order.warranty_km?.toString() ?? '',
            })}>Báo hoàn thành</Button>
          )}
          {order.status === 'cho_nghiem_thu' && (isTeam || isBgd) && order.finished_by !== userId && (
            <>
              <Button variant="outline" disabled={busy} onClick={() => setAccept({ accept: false, km: '', note: '' })}>Không nhận</Button>
              <Button disabled={busy} onClick={() => setAccept({ accept: true, km: '', note: '' })}><Check className="mr-1 h-4 w-4" />Nhận xe</Button>
            </>
          )}
          {canCancel && <Button variant="ghost" className="text-red-600" disabled={busy} onClick={() => setCancel('')}>Huỷ phiếu</Button>}
        </div>
      </div>

      {/* Tiến trình */}
      {order.status !== 'huy' && (
        <ol className="flex flex-wrap gap-1 text-xs">
          {REPAIR_STEPS.map((s, i) => (
            <li key={s} className={cn('rounded-full px-2.5 py-1', i < stepIdx ? 'bg-green-100 text-green-800'
              : i === stepIdx ? 'bg-primary text-primary-foreground font-semibold' : 'bg-muted text-muted-foreground')}>
              {i < stepIdx ? '✓ ' : ''}{REPAIR_STATUS_LABEL[s]}
            </li>
          ))}
        </ol>
      )}

      {error && <Alert variant="destructive"><AlertDescription className="whitespace-pre-line">{error}</AlertDescription></Alert>}
      {banner && <Alert><AlertDescription className="whitespace-pre-line">{banner}</AlertDescription></Alert>}
      {order.status === 'huy' && <Alert><AlertDescription>Phiếu đã huỷ: {order.cancel_reason}</AlertDescription></Alert>}
      {order.priority === 'khan' && order.status === 'dang_sua' && !approvedQuotes.length && !pendingQuote && (
        <Alert variant="destructive"><AlertDescription>Phiếu khẩn đang sửa nhưng chưa trình báo giá — phải trình trong 24 giờ kể từ lúc bắt đầu.</AlertDescription></Alert>
      )}

      {/* Tình trạng + chẩn đoán */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border p-3">
          <div className="text-xs font-medium text-muted-foreground">Tình trạng (người lập mô tả)</div>
          <div className="mt-1 whitespace-pre-line text-sm">{order.description}</div>
        </div>
        <div className="rounded-lg border p-3">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            Chẩn đoán của Trạm
            {isBdsc && !closed && order.status !== 'yeu_cau' && (
              <button type="button" className="text-primary hover:underline" onClick={() => setDiag(order.diagnosis ?? '')}>Sửa</button>
            )}
          </div>
          <div className="mt-1 whitespace-pre-line text-sm">{order.diagnosis || '—'}</div>
        </div>
      </div>

      {/* ── Báo giá ── */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Báo giá</h3>
          <div className="text-sm">Tổng đã duyệt: <b>{fmtVND(Number(order.approved_total))}</b>
            {order.actual_total !== null && <> · Thực hiện: <b>{fmtVND(Number(order.actual_total))}</b></>}</div>
        </div>
        {quotes.length === 0 && <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {order.status === 'yeu_cau' ? 'Trạm tiếp nhận xe rồi mới lập báo giá.' : 'Chưa có báo giá.'}</div>}

        {rounds.map(round => {
          const qs = quotes.filter(q => q.round === round)
          const cmp = qs.length > 1 ? compareQuotes(qs) : []
          return (
            <div key={round} className="space-y-3">
              <div className="text-sm font-medium text-muted-foreground">{round === 1 ? 'Lượt 1' : `Lượt ${round} — bổ sung (phát sinh)`}</div>

              {qs.length > 1 && (
                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader><TableRow>
                      <TableHead>So sánh hạng mục</TableHead>
                      {qs.map(q => <TableHead key={q.id} className="text-right">
                        {q.vendor_id ? nameOf.get(q.vendor_id) : 'Trạm tự làm'}
                        {q.status === 'duyet' ? ' ✓' : q.status === 'trinh' ? ' ★' : ''}
                      </TableHead>)}
                    </TableRow></TableHeader>
                    <TableBody>
                      {cmp.map(r => {
                        const vals = r.cells.filter((c): c is number => c !== null)
                        const min = vals.length > 1 ? Math.min(...vals) : null
                        return (
                          <TableRow key={r.key}>
                            <TableCell>{r.label}{r.flagged && <Flag className="ml-1 inline h-3 w-3 text-red-600" />}</TableCell>
                            {r.cells.map((c, i) => <TableCell key={i} className={cn('text-right tabular-nums', c !== null && c === min && 'font-semibold text-green-700')}>
                              {c === null ? '—' : fmtVND(c)}</TableCell>)}
                          </TableRow>
                        )
                      })}
                      <TableRow className="bg-muted/40 font-semibold">
                        <TableCell>Tổng (gồm VAT)</TableCell>
                        {qs.map(q => <TableCell key={q.id} className="text-right tabular-nums">{fmtVND(Number(q.total_amount))}</TableCell>)}
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              )}

              {qs.map(q => {
                const editable = q.status === 'nhap' && isBdsc
                const execEditable = q.status === 'duyet' && order.status === 'dang_sua' && isBdsc
                const showExec = q.status === 'duyet' && ['dang_sua', 'cho_nghiem_thu', 'hoan_thanh'].includes(order.status)
                const lv = approvalLevel(settings.levels, Number(order.approved_total), Number(q.total_amount), !!q.sole_source_reason)
                const scan = q.file_id ? fileMap.get(q.file_id) : undefined
                return (
                  <div key={q.id} className={cn('rounded-lg border', q.status === 'duyet' && 'border-green-300', q.status === 'trinh' && 'border-amber-300')}>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold">{q.code}</span>
                        <span>{REPAIR_PLACE_LABEL[q.place]}{q.vendor_id ? `: ${nameOf.get(q.vendor_id) ?? ''}` : ''}</span>
                        <Badge variant={QUOTE_BADGE[q.status]}>{QUOTE_STATUS_LABEL[q.status]}</Badge>
                        <span className="font-semibold tabular-nums">{fmtVND(Number(q.total_amount))}</span>
                        {scan && <FileLink path={scan.storage_path}>Bản scan</FileLink>}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {editable && <>
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => setItemFor({ quote: q, form: emptyItem() })}><Plus className="mr-1 h-3 w-3" />Hạng mục</Button>
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => pickFile('bao_gia', undefined, f => setQuoteFile(q.id, f.id))}><FileUp className="mr-1 h-3 w-3" />Scan báo giá</Button>
                          <Button size="sm" disabled={busy || !!pendingQuote} onClick={() => setSubmitFor({ quote: q, reason: '' })}><Send className="mr-1 h-3 w-3" />Trình duyệt</Button>
                          <Button size="sm" variant="ghost" className="text-red-600" disabled={busy}
                            onClick={() => { if (confirm(`Xoá báo giá ${q.code}?`)) run(() => deleteQuote(q.id)) }}><Trash2 className="h-3 w-3" /></Button>
                        </>}
                        {canDecide(q) && <>
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => setDecideFor({ quote: q, approve: false, note: '' })}><X className="mr-1 h-3 w-3" />Từ chối</Button>
                          <Button size="sm" disabled={busy} onClick={() => setDecideFor({ quote: q, approve: true, note: '' })}><Check className="mr-1 h-3 w-3" />Duyệt</Button>
                        </>}
                      </div>
                    </div>
                    {q.status === 'trinh' && (
                      <div className="border-b bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
                        Cần <b>{APPROVER_LABEL[lv]}</b> duyệt (tổng cộng dồn {fmtVND(Number(order.approved_total) + Number(q.total_amount))}) · trình {fmtDT(q.submitted_at)}
                        {q.sole_source_reason && <> · Chỉ định: {q.sole_source_reason}</>}
                      </div>
                    )}
                    {q.decision_note && <div className="border-b px-3 py-1.5 text-xs">Ý kiến người duyệt ({fmtDT(q.decided_at)}): {q.decision_note}</div>}
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader><TableRow>
                          <TableHead>Hạng mục</TableHead><TableHead className="text-right">SL</TableHead>
                          <TableHead className="text-right">Đơn giá</TableHead><TableHead className="text-right">Thành tiền</TableHead>
                          {showExec && <TableHead>Thực hiện</TableHead>}<TableHead />
                        </TableRow></TableHeader>
                        <TableBody>
                          {q.repair_quote_items.length === 0 ? <TableEmpty colSpan={showExec ? 6 : 5} /> : q.repair_quote_items.map(it => {
                            const part = it.part_id ? partMap.get(it.part_id) : undefined
                            const oldPhotos = files.filter(f => f.item_id === it.id && f.kind === 'phu_tung_cu')
                            const needOld = !!part?.return_old_required
                            return (
                              <TableRow key={it.id}>
                                <TableCell className="min-w-[220px]">
                                  <div className="font-medium">{it.description}{it.position ? ` (${positionLabel(it.position)})` : ''}</div>
                                  <div className="text-xs text-muted-foreground">
                                    {ITEM_TYPE_LABEL[it.item_type]}{it.from_stock ? ' · lấy từ kho Trạm' : ''}
                                    {(it.warranty_months || it.warranty_km) ? ` · BH ${it.warranty_months ?? '–'} tháng / ${it.warranty_km ? Number(it.warranty_km).toLocaleString('vi-VN') : '–'} km` : ''}
                                  </div>
                                  <Flags item={it} />
                                  {it.justification && <div className="mt-1 text-xs"><b>Giải trình:</b> {it.justification}</div>}
                                </TableCell>
                                <TableCell className="text-right tabular-nums">{Number(it.qty)} {it.unit}</TableCell>
                                <TableCell className="text-right tabular-nums">{fmtVND(Number(it.unit_price))}</TableCell>
                                <TableCell className="text-right tabular-nums">{fmtVND(Number(it.amount))}</TableCell>
                                {showExec && (
                                  <TableCell className="min-w-[180px] text-sm">
                                    {it.done_qty === null ? <span className="text-muted-foreground">Chưa ghi</span>
                                      : <div>Đã làm <b>{Number(it.done_qty)}</b>/{Number(it.qty)}{it.new_part_serial ? ` · seri ${it.new_part_serial}` : ''}</div>}
                                    {it.done_note && <div className="text-xs text-muted-foreground">{it.done_note}</div>}
                                    {needOld && (
                                      <div className={cn('text-xs', oldPhotos.length ? 'text-green-700' : 'text-red-600')}>
                                        Phụ tùng cũ: {oldPhotos.length ? <>{oldPhotos.map((f, i) => <span key={f.id} className="mr-1"><FileLink path={f.storage_path}>ảnh {i + 1}</FileLink></span>)}</> : 'chưa có ảnh'}
                                        {it.old_part_disposition && <> · {DISPOSITION_LABEL[it.old_part_disposition]}</>}
                                      </div>
                                    )}
                                  </TableCell>
                                )}
                                <TableCell className="whitespace-nowrap text-right">
                                  {editable && <>
                                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setItemFor({ quote: q, form: {
                                      id: it.id, item_type: it.item_type, part_id: it.part_id ?? '', description: it.description, position: it.position ?? '',
                                      unit: it.unit, qty: String(it.qty), unit_price: String(it.unit_price), from_stock: it.from_stock,
                                      warranty_months: it.warranty_months?.toString() ?? '', warranty_km: it.warranty_km?.toString() ?? '', justification: it.justification ?? '',
                                    } })}><Pencil className="h-3 w-3" /></Button>
                                    <Button size="sm" variant="ghost" className="text-red-600" disabled={busy} onClick={() => run(() => deleteQuoteItem(it.id))}><Trash2 className="h-3 w-3" /></Button>
                                  </>}
                                  {execEditable && <>
                                    {needOld && <Button size="sm" variant="ghost" disabled={busy} title="Chụp ảnh phụ tùng cũ" onClick={() => pickFile('phu_tung_cu', it.id)}><Camera className="h-4 w-4" /></Button>}
                                    <Button size="sm" variant="outline" disabled={busy} onClick={() => setDoneFor({
                                      item: it, qty: String(it.done_qty ?? it.qty), note: it.done_note ?? '', serial: it.new_part_serial ?? '',
                                      disposition: it.old_part_disposition ?? (needOld ? 'nhap_phe_lieu' : ''),
                                    })}>Ghi kết quả</Button>
                                  </>}
                                </TableCell>
                              </TableRow>
                            )
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )
              })}
            </div>
          )
        })}
      </section>

      {/* ── Hoá đơn / nghiệm thu ── */}
      {(order.invoice_no || order.finished_at || order.accept_note) && (
        <section className="rounded-lg border p-3 text-sm">
          <h3 className="mb-1 font-semibold">Hoàn thành & nghiệm thu</h3>
          {order.finished_at && <div>Trạm báo xong: {fmtDT(order.finished_at)}</div>}
          {order.invoice_no && (
            <div>Hoá đơn <b>{order.invoice_no}</b> · MST {order.invoice_seller_tax} · {order.invoice_date?.split('-').reverse().join('/')} · <b>{fmtVND(Number(order.invoice_amount))}</b>
              {order.invoice_file_id && fileMap.get(order.invoice_file_id) && <> · <FileLink path={fileMap.get(order.invoice_file_id)!.storage_path} /></>}</div>
          )}
          {(order.warranty_months || order.warranty_km) && <div>Bảo hành: {order.warranty_months ?? '–'} tháng / {order.warranty_km ? Number(order.warranty_km).toLocaleString('vi-VN') : '–'} km</div>}
          {order.accepted_at && <div>Đội xe nhận xe: {fmtDT(order.accepted_at)} · km ra {fmtKm(order.odometer_out_km)}</div>}
          {order.accept_note && <div className="whitespace-pre-line text-muted-foreground">{order.accept_note}</div>}
        </section>
      )}

      {/* ── Ảnh & file ── */}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Ảnh & file ({files.length})</h3>
          {!closed && (isBdsc || (isTeam && order.status === 'yeu_cau')) && (
            <div className="flex items-center gap-2">
              <Select className="h-9 w-44" value={upKind} onChange={e => setUpKind(e.target.value as FileKind)}>
                {(['hu_hong', 'phu_tung_moi', 'sau_sua', 'hoa_don', 'bien_ban', 'khac'] as FileKind[]).map(k => <option key={k} value={k}>{FILE_KIND_LABEL[k]}</option>)}
              </Select>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => pickFile(upKind)}><Camera className="mr-1 h-4 w-4" />Chụp / tải lên</Button>
            </div>
          )}
        </div>
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 text-sm">
            {files.map(f => (
              <span key={f.id} className="inline-flex items-center gap-1 rounded border px-2 py-1">
                <span className="text-muted-foreground">{FILE_KIND_LABEL[f.kind]}</span>
                <FileLink path={f.storage_path}>{fmtDT(f.created_at)}</FileLink>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* ══ Hộp thoại ══ */}
      <Dialog open={!!receive} onOpenChange={o => !o && setReceive(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tiếp nhận xe {String(vehicle?.plate_number ?? '')}</DialogTitle>
            <DialogDescription>Ghi số km lúc vào xưởng. Đánh dấu "nằm xưởng" thì xe bị chặn điều cho tới khi nghiệm thu.</DialogDescription></DialogHeader>
          {receive && <div className="space-y-3">
            <div><Label>Số km vào xưởng *</Label><Input inputMode="numeric" value={receive.km} onChange={e => setReceive({ ...receive, km: e.target.value })} placeholder="VD 125.400" /></div>
            <div><Label>Chẩn đoán</Label><Textarea rows={3} value={receive.diagnosis} onChange={e => setReceive({ ...receive, diagnosis: e.target.value })} /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={receive.off_road} onChange={e => setReceive({ ...receive, off_road: e.target.checked })} />Xe phải nằm xưởng (không điều được)</label>
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setReceive(null)}>Đóng</Button>
            <Button disabled={busy || !receive?.km.trim()} onClick={async () => {
              if (!receive) return
              setBusy(true); setError(null)
              try {
                const r = await receiveRepair(order.id, num(receive.km) ?? 0, receive.diagnosis, receive.off_road)
                setReceive(null)
                setBanner(r.affected_orders.length
                  ? 'Đã tiếp nhận. Xe đang có lệnh điều sắp tới — Đội xe cần đổi xe:\n' + r.affected_orders.map(a => `• ${a.code} (${fmtDT(a.from)} → ${fmtDT(a.to)})`).join('\n')
                  : 'Đã tiếp nhận xe.')
                await reload(); onChanged()
              } catch (e) { setError(tmsErrorText(e, 'Không tiếp nhận được.')) } finally { setBusy(false) }
            }}>Tiếp nhận</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={diag !== null} onOpenChange={o => !o && setDiag(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Chẩn đoán của Trạm</DialogTitle></DialogHeader>
          <Textarea rows={4} value={diag ?? ''} onChange={e => setDiag(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDiag(null)}>Đóng</Button>
            <Button disabled={busy} onClick={async () => { if (await run(() => setDiagnosis(order.id, diag ?? ''))) setDiag(null) }}>Lưu</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!newQuote} onOpenChange={o => !o && setNewQuote(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{currentRound > 1 ? 'Báo giá bổ sung (phát sinh)' : 'Thêm báo giá'}</DialogTitle>
            <DialogDescription>Sửa ở gara ngoài từ {fmtVND(settings.minQuotes.amount)} cần {settings.minQuotes.count} báo giá của các gara khác nhau.</DialogDescription></DialogHeader>
          {newQuote && <div className="space-y-3">
            <div><Label>Nơi sửa</Label>
              <Select value={newQuote.place} onChange={e => setNewQuote({ ...newQuote, place: e.target.value as RepairPlace })}>
                <option value="tram">Trạm tự làm</option><option value="gara_ngoai">Gara ngoài</option>
              </Select></div>
            {newQuote.place === 'gara_ngoai' && <div><Label>Gara *</Label>
              <Select value={newQuote.vendor_id} onChange={e => setNewQuote({ ...newQuote, vendor_id: e.target.value })}>
                <option value="">— chọn gara —</option>
                {garages.map(g => <option key={g.id} value={g.id}>{String(g.name)}</option>)}
              </Select>
              {garages.length === 0 && <p className="mt-1 text-xs text-amber-700">Chưa có gara — thêm ở Vận tải › Phụ tùng & kho › Nhà cung cấp.</p>}</div>}
            <div><Label>Ghi chú</Label><Input value={newQuote.note} onChange={e => setNewQuote({ ...newQuote, note: e.target.value })} /></div>
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewQuote(null)}>Đóng</Button>
            <Button disabled={busy || (newQuote?.place === 'gara_ngoai' && !newQuote.vendor_id)} onClick={async () => {
              if (!newQuote) return
              if (await run(() => createQuote(order.id, newQuote.place, newQuote.vendor_id || null, newQuote.note))) setNewQuote(null)
            }}>Tạo báo giá</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!itemFor} onOpenChange={o => !o && setItemFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{itemFor?.form.id ? 'Sửa hạng mục' : 'Thêm hạng mục'} — {itemFor?.quote.code}</DialogTitle></DialogHeader>
          {itemFor && (() => {
            const f = itemFor.form
            const set = (p: Partial<ItemForm>) => setItemFor({ ...itemFor, form: { ...f, ...p } })
            const needPart = f.item_type === 'phu_tung' || f.item_type === 'vat_tu'
            const part = partMap.get(f.part_id)
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Loại</Label>
                    <Select value={f.item_type} onChange={e => set({ item_type: e.target.value as ItemType, part_id: '', position: '' })}>
                      {Object.entries(ITEM_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </Select></div>
                  {needPart && <div><Label>Phụ tùng / vật tư *</Label>
                    <Select value={f.part_id} onChange={e => { const p = partMap.get(e.target.value); set({ part_id: e.target.value, description: p?.name ?? f.description, unit: p?.unit ?? f.unit, position: '' }) }}>
                      <option value="">— chọn —</option>
                      {parts.filter(p => p.item_type === f.item_type).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </Select></div>}
                </div>
                <div><Label>Mô tả *</Label><Input value={f.description} onChange={e => set({ description: e.target.value })} /></div>
                {part?.track_position && <div><Label>Vị trí *</Label>
                  <Select value={f.position} onChange={e => set({ position: e.target.value })}>
                    <option value="">— chọn vị trí —</option>
                    {POSITION_OPTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select></div>}
                <div className="grid grid-cols-3 gap-3">
                  <div><Label>Số lượng *</Label><Input inputMode="decimal" value={f.qty} onChange={e => set({ qty: e.target.value })} /></div>
                  <div><Label>ĐVT</Label><Input value={f.unit} onChange={e => set({ unit: e.target.value })} placeholder={part?.unit ?? 'lần'} /></div>
                  <div><Label>Đơn giá (gồm VAT) *</Label><Input inputMode="numeric" value={f.unit_price} onChange={e => set({ unit_price: e.target.value })} /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Bảo hành (tháng)</Label><Input inputMode="numeric" value={f.warranty_months} onChange={e => set({ warranty_months: e.target.value })} /></div>
                  <div><Label>Bảo hành (km)</Label><Input inputMode="numeric" value={f.warranty_km} onChange={e => set({ warranty_km: e.target.value })} /></div>
                </div>
                {itemFor.quote.place === 'tram' && needPart && (
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.from_stock} onChange={e => set({ from_stock: e.target.checked })} />Lấy từ kho Trạm (tự xuất kho khi nghiệm thu)</label>
                )}
                <div><Label>Giải trình (bắt buộc nếu hạng mục bị gắn cờ thay sớm / còn bảo hành / lặp lại)</Label>
                  <Textarea rows={2} value={f.justification} onChange={e => set({ justification: e.target.value })} /></div>
                <p className="text-xs text-muted-foreground">Sau khi lưu, hệ thống tự đối chiếu lịch sử thay của xe và giá các lần trước để gắn cờ.</p>
              </div>
            )
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setItemFor(null)}>Đóng</Button>
            <Button disabled={busy || !itemFor || (num(itemFor.form.unit_price) === null) || !(numDec(itemFor.form.qty) ?? 0)
              || ((itemFor.form.item_type === 'phu_tung' || itemFor.form.item_type === 'vat_tu') ? !itemFor.form.part_id : !itemFor.form.description.trim())}
              onClick={saveItem}>Lưu</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!submitFor} onOpenChange={o => !o && setSubmitFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Trình duyệt {submitFor?.quote.code}</DialogTitle></DialogHeader>
          {submitFor && (() => {
            const q = submitFor.quote
            const missing = itemsNeedingJustification(q.repair_quote_items)
            const enough = hasEnoughQuotes(q, quotes, settings.minQuotes)
            const lv = approvalLevel(settings.levels, Number(order.approved_total), Number(q.total_amount), !enough)
            return (
              <div className="space-y-3 text-sm">
                <div>Tổng báo giá: <b>{fmtVND(Number(q.total_amount))}</b> · cộng dồn {fmtVND(Number(order.approved_total) + Number(q.total_amount))} ⇒ cần <b>{APPROVER_LABEL[lv]}</b> duyệt.</div>
                {missing.length > 0 && <Alert variant="destructive"><AlertDescription><AlertTriangle className="mr-1 inline h-4 w-4" />Chưa giải trình hạng mục có cờ: {missing.join('; ')}</AlertDescription></Alert>}
                {q.place === 'gara_ngoai' && !q.file_id && <Alert variant="destructive"><AlertDescription>Chưa đính bản scan báo giá của gara.</AlertDescription></Alert>}
                {!enough && <div>
                  <Label>Chỉ có 1 gara báo giá — ghi lý do chỉ định (khi đó chỉ BGĐ duyệt) *</Label>
                  <Textarea rows={2} value={submitFor.reason} onChange={e => setSubmitFor({ ...submitFor, reason: e.target.value })} placeholder="VD: chỉ đại lý chính hãng có phụ tùng" />
                </div>}
              </div>
            )
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubmitFor(null)}>Đóng</Button>
            <Button disabled={busy} onClick={async () => {
              if (!submitFor) return
              if (await run(async () => {
                const r = await submitQuote(submitFor.quote.id, submitFor.reason.trim() || null)
                setBanner(`Đã trình ${submitFor.quote.code} — chờ ${APPROVER_LABEL[r.approver]} duyệt.`)
              })) setSubmitFor(null)
            }}>Trình duyệt</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!decideFor} onOpenChange={o => !o && setDecideFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{decideFor?.approve ? 'Duyệt' : 'Từ chối'} {decideFor?.quote.code}</DialogTitle>
            <DialogDescription>{decideFor && fmtVND(Number(decideFor.quote.total_amount))}
              {decideFor && decideFor.quote.repair_quote_items.some(i => i.flags.length) ? ' · báo giá có hạng mục bị gắn cờ — xem kỹ giải trình.' : ''}</DialogDescription></DialogHeader>
          {decideFor && <div><Label>{decideFor.approve ? 'Ý kiến (không bắt buộc)' : 'Lý do từ chối *'}</Label>
            <Textarea rows={3} value={decideFor.note} onChange={e => setDecideFor({ ...decideFor, note: e.target.value })} /></div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecideFor(null)}>Đóng</Button>
            <Button disabled={busy || (!!decideFor && !decideFor.approve && !decideFor.note.trim())} onClick={async () => {
              if (!decideFor) return
              if (await run(() => decideQuote(decideFor.quote.id, decideFor.approve, decideFor.note), decideFor.approve ? 'Đã duyệt báo giá.' : 'Đã từ chối báo giá.')) setDecideFor(null)
            }}>{decideFor?.approve ? 'Duyệt' : 'Từ chối'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!doneFor} onOpenChange={o => !o && setDoneFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Kết quả: {doneFor?.item.description}</DialogTitle>
            <DialogDescription>Số duyệt: {doneFor && Number(doneFor.item.qty)} {doneFor?.item.unit}. Không làm thì ghi 0 và nêu lý do.</DialogDescription></DialogHeader>
          {doneFor && (() => {
            const needOld = !!(doneFor.item.part_id && partMap.get(doneFor.item.part_id)?.return_old_required)
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Đã làm *</Label><Input inputMode="decimal" value={doneFor.qty} onChange={e => setDoneFor({ ...doneFor, qty: e.target.value })} /></div>
                  <div><Label>Số seri / DOT phụ tùng mới</Label><Input value={doneFor.serial} onChange={e => setDoneFor({ ...doneFor, serial: e.target.value })} /></div>
                </div>
                <div><Label>Ghi chú{(numDec(doneFor.qty) ?? 0) < Number(doneFor.item.qty) ? ' (bắt buộc khi làm ít hơn số duyệt) *' : ''}</Label>
                  <Input value={doneFor.note} onChange={e => setDoneFor({ ...doneFor, note: e.target.value })} /></div>
                {needOld && <div><Label>Phụ tùng cũ để ở *</Label>
                  <Select value={doneFor.disposition} onChange={e => setDoneFor({ ...doneFor, disposition: e.target.value as Disposition })}>
                    {Object.entries(DISPOSITION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                  <p className="mt-1 text-xs text-muted-foreground">Nhớ chụp ảnh phụ tùng cũ (nút máy ảnh trên dòng hạng mục) — thiếu ảnh sẽ không báo hoàn thành được.</p></div>}
              </div>
            )
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDoneFor(null)}>Đóng</Button>
            <Button disabled={busy || !doneFor || numDec(doneFor.qty) === null} onClick={async () => {
              if (!doneFor) return
              if (await run(() => itemDone(doneFor.item.id, numDec(doneFor.qty) ?? 0, doneFor.note, doneFor.serial, doneFor.disposition || null))) setDoneFor(null)
            }}>Lưu</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!finish} onOpenChange={o => !o && setFinish(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Báo hoàn thành {order.code}</DialogTitle>
            <DialogDescription>Sau bước này Đội xe sẽ nhận xe. {order.place === 'gara_ngoai' ? `Hoá đơn không được vượt tổng đã duyệt ${fmtVND(Number(order.approved_total))}.` : ''}</DialogDescription></DialogHeader>
          {finish && <div className="space-y-3">
            {order.place === 'gara_ngoai' && <>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Số hoá đơn *</Label><Input value={finish.invoice_no} onChange={e => setFinish({ ...finish, invoice_no: e.target.value })} /></div>
                <div><Label>MST người bán *</Label><Input inputMode="numeric" value={finish.seller_tax} onChange={e => setFinish({ ...finish, seller_tax: e.target.value })} placeholder="10 số" /></div>
                <div><Label>Ngày hoá đơn *</Label><Input type="date" value={finish.invoice_date} onChange={e => setFinish({ ...finish, invoice_date: e.target.value })} /></div>
                <div><Label>Số tiền *</Label><Input inputMode="numeric" value={finish.invoice_amount} onChange={e => setFinish({ ...finish, invoice_amount: e.target.value })} /></div>
              </div>
              <div><Label>Ảnh hoá đơn *</Label>
                <div className="flex items-center gap-2">
                  <Select value={finish.file_id} onChange={e => setFinish({ ...finish, file_id: e.target.value })}>
                    <option value="">— chọn ảnh hoá đơn đã tải —</option>
                    {files.filter(f => f.kind === 'hoa_don').map(f => <option key={f.id} value={f.id}>Hoá đơn {fmtDT(f.created_at)}</option>)}
                  </Select>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => pickFile('hoa_don', undefined, f => setFinish(cur => (cur ? { ...cur, file_id: f.id } : cur)))}><Camera className="h-4 w-4" /></Button>
                </div></div>
            </>}
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Bảo hành chung (tháng)</Label><Input inputMode="numeric" value={finish.w_m} onChange={e => setFinish({ ...finish, w_m: e.target.value })} /></div>
              <div><Label>Bảo hành chung (km)</Label><Input inputMode="numeric" value={finish.w_km} onChange={e => setFinish({ ...finish, w_km: e.target.value })} /></div>
            </div>
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setFinish(null)}>Đóng</Button>
            <Button disabled={busy} onClick={async () => {
              if (!finish) return
              const gara = order.place === 'gara_ngoai'
              if (await run(() => finishRepair(order.id, {
                invoice_no: gara ? finish.invoice_no.trim() || null : null, seller_tax: gara ? finish.seller_tax.trim() || null : null,
                invoice_date: gara ? finish.invoice_date || null : null, invoice_amount: gara ? num(finish.invoice_amount) : null,
                invoice_file: gara ? finish.file_id || null : null, warranty_months: num(finish.w_m), warranty_km: num(finish.w_km),
              }), 'Đã báo hoàn thành — chờ Đội xe nhận xe.')) setFinish(null)
            }}>Báo hoàn thành</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!accept} onOpenChange={o => !o && setAccept(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{accept?.accept ? 'Nhận xe' : 'Không nhận xe'} — {order.code}</DialogTitle>
            <DialogDescription>{accept?.accept ? 'Chạy thử, kiểm tra các hạng mục đã làm rồi ghi km lúc nhận.' : 'Phiếu sẽ trở về "Đang sửa" để Trạm xử lý tiếp.'}</DialogDescription></DialogHeader>
          {accept && <div className="space-y-3">
            {accept.accept && <div><Label>Số km lúc nhận xe * (km vào: {fmtKm(order.odometer_in_km)})</Label>
              <Input inputMode="numeric" value={accept.km} onChange={e => setAccept({ ...accept, km: e.target.value })} /></div>}
            <div><Label>{accept.accept ? 'Ghi chú' : 'Lý do không nhận *'}</Label>
              <Textarea rows={3} value={accept.note} onChange={e => setAccept({ ...accept, note: e.target.value })} /></div>
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccept(null)}>Đóng</Button>
            <Button disabled={busy || !accept || (accept.accept ? !accept.km.trim() : !accept.note.trim())} onClick={async () => {
              if (!accept) return
              if (await run(() => acceptRepair(order.id, accept.accept, accept.accept ? num(accept.km) : null, accept.note),
                accept.accept ? 'Đã nhận xe — phiếu hoàn thành.' : 'Đã trả phiếu về Trạm.')) setAccept(null)
            }}>{accept?.accept ? 'Nhận xe' : 'Không nhận'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cancel !== null} onOpenChange={o => !o && setCancel(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Huỷ phiếu {order.code}</DialogTitle></DialogHeader>
          <div><Label>Lý do huỷ *</Label><Textarea rows={3} value={cancel ?? ''} onChange={e => setCancel(e.target.value)} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancel(null)}>Đóng</Button>
            <Button variant="destructive" disabled={busy || !(cancel ?? '').trim()} onClick={async () => {
              if (await run(() => cancelRepair(order.id, cancel ?? ''), 'Đã huỷ phiếu.')) setCancel(null)
            }}>Huỷ phiếu</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
