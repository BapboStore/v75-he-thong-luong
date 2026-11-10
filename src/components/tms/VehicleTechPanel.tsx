/**
 * TMS GĐ2A — Hồ sơ kỹ thuật 1 xe (v0.44): Giấy tờ · Bảo dưỡng · Số km · Định mức.
 * Quyền thật do RLS/trigger (migration 044); cờ can* chỉ để ẩn nút.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, ExternalLink, Pencil, Plus, Trash2, Wrench } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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
import { expiryLevel, tmsErrorText, type Row } from '@/lib/tms'
import {
  AVAILABILITY_LABEL, DOC_NO_EXPIRY, DOC_TYPE_LABEL, ODO_SOURCE_LABEL, TECH_STATUS_LABEL,
  approveFuelNorm, deleteFuelNorm, deleteVehicleDoc, insertMaintenanceRecord, insertOdometer, listFuelNorms,
  listMaintenanceRecords, listOdometer, listPlans, listVehicleDocs, nextMaintenanceCode, planRemaining,
  saveFuelNorm, savePlan, saveVehicleDoc, setTechStatus, uploadVehicleFile, vehicleFileUrl,
  type DocType, type FleetStatusRow, type FuelNorm, type MaintenanceLevel, type MaintenancePlan,
  type MaintenanceRecord, type OdometerReading, type TechStatus, type VehicleDoc,
} from '@/lib/tmsFleet'
import { VehicleRepairTab } from '@/components/tms/RepairWidgets'
import { cn, fmtVND } from '@/lib/utils'

export interface FleetPerms { canTech: boolean; canOdo: boolean; canNorm: boolean; canApprove: boolean }

interface Props {
  vehicle: Row
  status: FleetStatusRow | undefined
  levels: MaintenanceLevel[]
  perms: FleetPerms
  nameOf: Map<string, string>
  onBack: () => void
  onChanged: () => void
}

type Tab = 'docs' | 'maint' | 'odo' | 'norms' | 'repair'
const fmtDate = (d: string | null | undefined) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—')
const fmtKm = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${Math.round(n).toLocaleString('vi-VN')} km`)
const today = () => new Date()
const isoToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
/** Số nguyên / tiền / km: bỏ dấu chấm hàng nghìn (52.340 → 52340). */
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/\./g, '').replace(',', '.')))
/** Số thập phân (định mức): dấu phẩy hoặc chấm là phần thập phân (14,5 = 14.5). */
const numDec = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))

function FileLink({ path }: { path: string | null }) {
  if (!path) return <span className="text-muted-foreground">—</span>
  return (
    <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline"
      onClick={async () => { try { window.open(await vehicleFileUrl(path), '_blank', 'noopener') } catch { alert('Không mở được file.') } }}>
      <ExternalLink className="h-3 w-3" /> Xem
    </button>
  )
}

function FormDialog({ open, title, desc, onClose, onSubmit, busy, error, children }: {
  open: boolean; title: string; desc?: string; onClose: () => void; onSubmit: () => void
  busy: boolean; error: string | null; children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent onClose={onClose}>
        <DialogHeader><DialogTitle>{title}</DialogTitle>{desc && <DialogDescription>{desc}</DialogDescription>}</DialogHeader>
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSubmit() }}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Huỷ</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const F = ({ label, children, full }: { label: string; children: ReactNode; full?: boolean }) => (
  <div className={cn('space-y-1', full && 'sm:col-span-2')}><Label>{label}</Label>{children}</div>
)

export function VehicleTechPanel({ vehicle, status, levels, perms, nameOf, onBack, onChanged }: Props) {
  const vid = vehicle.id
  const isV75 = vehicle.ownership === 'v75'
  const [tab, setTab] = useState<Tab>('docs')
  const [docs, setDocs] = useState<VehicleDoc[]>([])
  const [plans, setPlans] = useState<MaintenancePlan[]>([])
  const [records, setRecords] = useState<MaintenanceRecord[]>([])
  const [odo, setOdo] = useState<OdometerReading[]>([])
  const [norms, setNorms] = useState<FuelNorm[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)

  const [docForm, setDocForm] = useState<(Partial<Record<keyof VehicleDoc, string>> & { id?: string }) | null>(null)
  const [techForm, setTechForm] = useState<{ status: TechStatus; note: string } | null>(null)
  const [planForm, setPlanForm] = useState<{ id?: string; level_id: string; interval_km: string; interval_months: string; last_done_date: string; last_done_km: string } | null>(null)
  const [recForm, setRecForm] = useState<{ level_id: string; done_date: string; odometer_km: string; workshop: string; cost: string; note: string } | null>(null)
  const [odoForm, setOdoForm] = useState<{ reading_km: string; read_at: string; note: string; is_reset: boolean } | null>(null)
  const [normForm, setNormForm] = useState<{ id?: string; effective_from: string; value: string; basis: string; decision_no: string } | null>(null)

  const electric = vehicle.fuel_type === 'dien'
  const currentKm = status?.current_km ?? null

  const reload = async () => {
    setError(null)
    try {
      const [d, p, r, o, n] = await Promise.all([
        listVehicleDocs(vid), listPlans(vid), listMaintenanceRecords(vid), listOdometer(vid), listFuelNorms(vid),
      ])
      setDocs(d); setPlans(p); setRecords(r); setOdo(o); setNorms(n)
    } catch (e) { setError(tmsErrorText(e, 'Không tải được hồ sơ kỹ thuật.')) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload() }, [vid])

  const run = async (fn: () => Promise<void>, close: () => void, fallback: string) => {
    setBusy(true); setFormError(null)
    try { await fn(); close(); setFile(null); await reload(); onChanged() }
    catch (e) { setFormError(tmsErrorText(e, fallback)) }
    finally { setBusy(false) }
  }

  const levelName = new Map(levels.map(l => [l.id, `${l.code} – ${l.name}`]))
  const avail = status?.availability ?? 'san_sang'

  // ---------------- Lưu từng form ----------------
  const saveDoc = () => run(async () => {
    const f = docForm!
    const type = f.doc_type as DocType
    if (!type) throw new Error('Chọn loại giấy tờ.')
    if (!f.expiry_date && !DOC_NO_EXPIRY.includes(type)) throw new Error('Nhập hạn của giấy tờ.')
    const up = file ? await uploadVehicleFile(vid, type, file) : null
    await saveVehicleDoc(f.id, {
      vehicle_id: vid, doc_type: type, doc_no: f.doc_no || null, issuer: f.issuer || null,
      issued_date: f.issued_date || null, valid_from: f.issued_date || null, expiry_date: f.expiry_date || null,
      amount: num(f.amount ?? ''), note: f.note || null,
      ...(up ? { file_path: up.path, file_sha256: up.sha256 } : {}),
    })
  }, () => setDocForm(null), 'Lưu giấy tờ thất bại.')

  const saveTech = () => run(async () => {
    await setTechStatus(vid, techForm!.status, techForm!.note.trim())
  }, () => setTechForm(null), 'Đổi trạng thái thất bại.')

  const savePlanForm = () => run(async () => {
    const f = planForm!
    await savePlan(f.id, {
      vehicle_id: vid, level_id: f.level_id, interval_km: num(f.interval_km), interval_months: num(f.interval_months),
      last_done_date: f.last_done_date || null, last_done_km: num(f.last_done_km),
    })
  }, () => setPlanForm(null), 'Lưu kế hoạch thất bại.')

  const saveRecord = () => run(async () => {
    const f = recForm!
    const km = num(f.odometer_km)
    if (!f.level_id || !f.done_date || km === null) throw new Error('Nhập cấp bảo dưỡng, ngày làm và số km.')
    const up = file ? await uploadVehicleFile(vid, 'bao_duong', file) : null
    await insertMaintenanceRecord({
      code: await nextMaintenanceCode(Number(f.done_date.slice(0, 4))),
      vehicle_id: vid, level_id: f.level_id, done_date: f.done_date, odometer_km: km,
      workshop: f.workshop || null, cost: num(f.cost), note: f.note || null,
      ...(up ? { file_path: up.path, file_sha256: up.sha256 } : {}),
    })
  }, () => setRecForm(null), 'Ghi bảo dưỡng thất bại.')

  const saveOdo = () => run(async () => {
    const f = odoForm!
    const km = num(f.reading_km)
    if (km === null) throw new Error('Nhập số km.')
    const up = file ? await uploadVehicleFile(vid, 'so_km', file) : null
    await insertOdometer({
      vehicle_id: vid, reading_km: km, read_at: new Date(f.read_at).toISOString(), source: 'nhap_tay',
      note: f.note || null, is_reset: f.is_reset,
      ...(up ? { photo_path: up.path, photo_sha256: up.sha256 } : {}),
    })
  }, () => setOdoForm(null), 'Ghi số km thất bại.')

  const saveNorm = () => run(async () => {
    const f = normForm!
    const v = numDec(f.value)
    if (!f.effective_from || v === null) throw new Error('Nhập ngày hiệu lực và định mức.')
    await saveFuelNorm(f.id, {
      vehicle_id: vid, effective_from: f.effective_from,
      liters_per_100km: electric ? null : v, kwh_per_100km: electric ? v : null,
      basis: f.basis || null, decision_no: f.decision_no || null,
    })
  }, () => setNormForm(null), 'Lưu định mức thất bại.')

  const docBadge = (d: VehicleDoc) => {
    if (!d.expiry_date) return <Badge variant="success">Không thời hạn</Badge>
    const lv = expiryLevel(d.expiry_date, today())
    const v = lv === 'ok' ? 'success' : lv === 'warn' ? 'info' : lv === 'soon' ? 'warning' : 'destructive'
    return <Badge variant={v}>{fmtDate(d.expiry_date)}{lv === 'expired' ? ' · hết hạn' : lv !== 'ok' ? ' · sắp hết' : ''}</Badge>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <Button variant="outline" size="sm" onClick={onBack}><ArrowLeft className="mr-1 h-4 w-4" /> Danh sách</Button>
        <div className="min-w-0 flex-1">
          <div className="text-xl font-bold">{String(vehicle.plate_number)}</div>
          <div className="text-sm text-muted-foreground">
            {[vehicle.brand, vehicle.model, vehicle.manufacture_year].filter(Boolean).join(' ')} · {nameOf.get(String(vehicle.vehicle_type_id))}
            {' '}· {nameOf.get(String(vehicle.team_department_id ?? vehicle.vendor_id))} · {fmtKm(currentKm)}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={avail === 'san_sang' ? 'success' : avail === 'bi_chan' ? 'destructive' : 'warning'}>
            {AVAILABILITY_LABEL[avail] ?? avail}
          </Badge>
          {perms.canTech && (
            <Button size="sm" variant="outline" onClick={() => { setFormError(null); setTechForm({ status: (vehicle.tech_status as TechStatus) ?? 'san_sang', note: '' }) }}>
              <Wrench className="mr-1 h-4 w-4" /> Trạng thái kỹ thuật
            </Button>
          )}
        </div>
      </div>

      {vehicle.tech_status !== 'san_sang' && vehicle.tech_status_note ? (
        <Alert><AlertDescription>Kỹ thuật: {TECH_STATUS_LABEL[vehicle.tech_status as TechStatus]} — {String(vehicle.tech_status_note)}</AlertDescription></Alert>
      ) : null}
      {status && (status.blocks.length > 0 || status.warnings.length > 0) && (
        <div className="space-y-1 text-sm">
          {status.blocks.map(b => <div key={b} className="text-destructive">⛔ {b}</div>)}
          {status.warnings.map(w => <div key={w} className="text-amber-600">⚠ {w}</div>)}
        </div>
      )}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      <div className="flex gap-1 overflow-x-auto border-b">
        {([['docs', 'Giấy tờ'], ['maint', 'Bảo dưỡng'], ['odo', 'Số km'], ['norms', 'Định mức nhiên liệu'], ['repair', 'Sửa chữa & phụ tùng']] as [Tab, string][])
          .filter(([k]) => isV75 || k === 'docs' || k === 'odo')
          .map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)}
              className={cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium',
                tab === k ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>{l}</button>
          ))}
      </div>

      {tab === 'repair' && <VehicleRepairTab vehicleId={vehicle.id} />}

      {tab === 'docs' && (
        <div className="space-y-2">
          {perms.canTech && (
            <Button size="sm" onClick={() => { setFormError(null); setFile(null); setDocForm({ doc_type: 'dang_kiem' }) }}>
              <Plus className="mr-1 h-4 w-4" /> Thêm giấy tờ
            </Button>
          )}
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Loại</TableHead><TableHead>Số</TableHead><TableHead>Nơi cấp</TableHead>
                <TableHead>Hạn</TableHead><TableHead>File</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {docs.length === 0 ? <TableEmpty colSpan={6} /> : docs.map(d => (
                  <TableRow key={d.id}>
                    <TableCell className="font-medium">{DOC_TYPE_LABEL[d.doc_type]}</TableCell>
                    <TableCell>{d.doc_no ?? '—'}</TableCell>
                    <TableCell className="text-sm">{d.issuer ?? '—'}</TableCell>
                    <TableCell>{docBadge(d)}</TableCell>
                    <TableCell><FileLink path={d.file_path} /></TableCell>
                    <TableCell className="text-right">
                      {perms.canTech && (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => {
                            setFormError(null); setFile(null)
                            setDocForm({ id: d.id, doc_type: d.doc_type, doc_no: d.doc_no ?? '', issuer: d.issuer ?? '', issued_date: d.issued_date ?? '',
                              expiry_date: d.expiry_date ?? '', amount: d.amount?.toString() ?? '', note: d.note ?? '' })
                          }}><Pencil className="h-3 w-3" /></Button>
                          <Button size="sm" variant="outline" onClick={async () => {
                            if (!confirm(`Xoá ${DOC_TYPE_LABEL[d.doc_type]} ${d.doc_no ?? ''}?`)) return
                            try { await deleteVehicleDoc(d.id); await reload(); onChanged() } catch (e) { setError(tmsErrorText(e, 'Xoá thất bại.')) }
                          }}><Trash2 className="h-3 w-3 text-destructive" /></Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {tab === 'maint' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {perms.canTech && (
              <>
                <Button size="sm" onClick={() => { setFormError(null); setFile(null); setRecForm({ level_id: levels[0]?.id ?? '', done_date: isoToday(), odometer_km: currentKm?.toString() ?? '', workshop: '', cost: '', note: '' }) }}>
                  <Plus className="mr-1 h-4 w-4" /> Ghi bảo dưỡng
                </Button>
                <Button size="sm" variant="outline" onClick={() => { setFormError(null); setPlanForm({ level_id: levels.find(l => !plans.some(p => p.level_id === l.id))?.id ?? '', interval_km: '', interval_months: '', last_done_date: '', last_done_km: '' }) }}>
                  <Plus className="mr-1 h-4 w-4" /> Kế hoạch
                </Button>
              </>
            )}
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Cấp</TableHead><TableHead>Chu kỳ</TableHead><TableHead>Lần cuối</TableHead>
                <TableHead>Hạn kế tiếp</TableHead><TableHead>Còn</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {plans.length === 0 ? <TableEmpty colSpan={6}>Chưa lập kế hoạch bảo dưỡng</TableEmpty> : plans.map(p => {
                  const rem = planRemaining(p, currentKm, today())
                  const late = (rem.days !== null && rem.days < 0) || (rem.km !== null && rem.km < 0)
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">{levelName.get(p.level_id)}</TableCell>
                      <TableCell className="text-sm">{[p.interval_km ? `${p.interval_km.toLocaleString('vi-VN')} km` : '', p.interval_months ? `${p.interval_months} tháng` : ''].filter(Boolean).join(' / ')}</TableCell>
                      <TableCell className="text-sm">{fmtDate(p.last_done_date)} · {fmtKm(p.last_done_km)}</TableCell>
                      <TableCell className="text-sm">{fmtDate(p.next_due_date)} · {fmtKm(p.next_due_km)}</TableCell>
                      <TableCell className={cn('text-sm', late && 'font-semibold text-destructive')}>
                        {[rem.km !== null ? `${rem.km.toLocaleString('vi-VN')} km` : '', rem.days !== null ? `${rem.days} ngày` : ''].filter(Boolean).join(' / ') || '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        {perms.canTech && (
                          <Button size="sm" variant="outline" onClick={() => {
                            setFormError(null)
                            setPlanForm({ id: p.id, level_id: p.level_id, interval_km: p.interval_km?.toString() ?? '', interval_months: p.interval_months?.toString() ?? '',
                              last_done_date: p.last_done_date ?? '', last_done_km: p.last_done_km?.toString() ?? '' })
                          }}><Pencil className="h-3 w-3" /></Button>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <div className="font-semibold">Lịch sử bảo dưỡng</div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Mã</TableHead><TableHead>Ngày</TableHead><TableHead>Cấp</TableHead><TableHead>Km</TableHead>
                <TableHead>Nơi làm</TableHead><TableHead className="text-right">Chi phí</TableHead><TableHead>File</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {records.length === 0 ? <TableEmpty colSpan={7} /> : records.map(r => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs">{r.code}</TableCell>
                    <TableCell>{fmtDate(r.done_date)}</TableCell>
                    <TableCell className="text-sm">{levelName.get(r.level_id)}</TableCell>
                    <TableCell>{fmtKm(r.odometer_km)}</TableCell>
                    <TableCell className="text-sm">{r.workshop ?? 'Trạm BDSC'}</TableCell>
                    <TableCell className="text-right">{r.cost ? fmtVND(r.cost) : '—'}</TableCell>
                    <TableCell><FileLink path={r.file_path} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {tab === 'odo' && (
        <div className="space-y-2">
          {perms.canOdo && (
            <Button size="sm" onClick={() => {
              setFormError(null); setFile(null)
              setOdoForm({ reading_km: '', read_at: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16), note: '', is_reset: false })
            }}><Plus className="mr-1 h-4 w-4" /> Ghi số km</Button>
          )}
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Thời điểm</TableHead><TableHead className="text-right">Số km</TableHead><TableHead>Nguồn</TableHead>
                <TableHead>Ảnh</TableHead><TableHead>Ghi chú</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {odo.length === 0 ? <TableEmpty colSpan={5} /> : odo.map(o => (
                  <TableRow key={o.id} className={o.is_anomaly ? 'bg-destructive/5' : ''}>
                    <TableCell className="text-sm">{new Date(o.read_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</TableCell>
                    <TableCell className="text-right font-medium">{Math.round(o.reading_km).toLocaleString('vi-VN')}</TableCell>
                    <TableCell className="text-sm">{ODO_SOURCE_LABEL[o.source]}{o.is_reset && <Badge variant="warning" className="ml-1">Đặt lại</Badge>}</TableCell>
                    <TableCell><FileLink path={o.photo_path} /></TableCell>
                    <TableCell className="text-sm">
                      {o.is_anomaly && <span className="text-destructive">⚠ {o.anomaly_note} </span>}{o.note}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {tab === 'norms' && (
        <div className="space-y-2">
          {perms.canNorm && (
            <Button size="sm" onClick={() => { setFormError(null); setNormForm({ effective_from: isoToday(), value: '', basis: '', decision_no: '' }) }}>
              <Plus className="mr-1 h-4 w-4" /> Định mức mới
            </Button>
          )}
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Từ ngày</TableHead><TableHead className="text-right">Định mức</TableHead><TableHead>Căn cứ</TableHead>
                <TableHead>Trạng thái</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {norms.length === 0 ? <TableEmpty colSpan={5} /> : norms.map(n => (
                  <TableRow key={n.id}>
                    <TableCell>{fmtDate(n.effective_from)}</TableCell>
                    <TableCell className="text-right font-medium">{n.liters_per_100km ? `${n.liters_per_100km} L/100km` : `${n.kwh_per_100km} kWh/100km`}</TableCell>
                    <TableCell className="text-sm">{[n.basis, n.decision_no].filter(Boolean).join(' · ') || '—'}</TableCell>
                    <TableCell>{n.approved_at ? <Badge variant="success">Đã duyệt {fmtDate(n.approved_at)}</Badge> : <Badge variant="warning">Chờ BGĐ duyệt</Badge>}</TableCell>
                    <TableCell className="text-right">
                      {!n.approved_at && (
                        <div className="flex justify-end gap-1">
                          {perms.canApprove && (
                            <Button size="sm" disabled={busy} onClick={async () => {
                              try { await approveFuelNorm(n.id); await reload() } catch (e) { setError(tmsErrorText(e, 'Duyệt thất bại.')) }
                            }}><Check className="mr-1 h-3 w-3" /> Duyệt</Button>
                          )}
                          {perms.canNorm && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => { setFormError(null); setNormForm({ id: n.id, effective_from: n.effective_from, value: String(n.liters_per_100km ?? n.kwh_per_100km ?? ''), basis: n.basis ?? '', decision_no: n.decision_no ?? '' }) }}>
                                <Pencil className="h-3 w-3" />
                              </Button>
                              <Button size="sm" variant="outline" onClick={async () => {
                                if (!confirm('Xoá định mức chưa duyệt này?')) return
                                try { await deleteFuelNorm(n.id); await reload() } catch (e) { setError(tmsErrorText(e, 'Xoá thất bại.')) }
                              }}><Trash2 className="h-3 w-3 text-destructive" /></Button>
                            </>
                          )}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* ---------------- Hộp thoại ---------------- */}
      <FormDialog open={!!docForm} title={docForm?.id ? 'Sửa giấy tờ' : 'Thêm giấy tờ'} desc="Ảnh được nén tự động (~200KB). Giấy tờ gia hạn: thêm bản mới, giữ bản cũ làm lịch sử."
        onClose={() => setDocForm(null)} onSubmit={saveDoc} busy={busy} error={formError}>
        {docForm && (<>
          <F label="Loại giấy tờ *">
            <Select value={docForm.doc_type ?? ''} onChange={e => setDocForm({ ...docForm, doc_type: e.target.value })}>
              {Object.entries(DOC_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </F>
          <F label="Số giấy tờ"><Input value={docForm.doc_no ?? ''} onChange={e => setDocForm({ ...docForm, doc_no: e.target.value })} /></F>
          <F label="Nơi cấp / Công ty BH" full><Input value={docForm.issuer ?? ''} onChange={e => setDocForm({ ...docForm, issuer: e.target.value })} /></F>
          <F label="Ngày cấp"><Input type="date" value={docForm.issued_date ?? ''} onChange={e => setDocForm({ ...docForm, issued_date: e.target.value })} /></F>
          <F label={DOC_NO_EXPIRY.includes(docForm.doc_type as DocType) ? 'Hạn' : 'Hạn *'}>
            <Input type="date" value={docForm.expiry_date ?? ''} onChange={e => setDocForm({ ...docForm, expiry_date: e.target.value })} />
          </F>
          <F label="Phí (đồng)"><Input inputMode="numeric" value={docForm.amount ?? ''} onChange={e => setDocForm({ ...docForm, amount: e.target.value })} /></F>
          <F label="Ảnh / scan (ảnh hoặc PDF)">
            <Input type="file" accept="image/*,application/pdf" capture="environment" onChange={e => setFile(e.target.files?.[0] ?? null)} />
          </F>
          <F label="Ghi chú" full><Input value={docForm.note ?? ''} onChange={e => setDocForm({ ...docForm, note: e.target.value })} /></F>
        </>)}
      </FormDialog>

      <FormDialog open={!!techForm} title="Trạng thái kỹ thuật" desc="Khác 'Sẵn sàng' thì xe không gán được cho chuyến. Bắt buộc ghi lý do."
        onClose={() => setTechForm(null)} onSubmit={saveTech} busy={busy} error={formError}>
        {techForm && (<>
          <F label="Trạng thái *" full>
            <Select value={techForm.status} onChange={e => setTechForm({ ...techForm, status: e.target.value as TechStatus })}>
              {Object.entries(TECH_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </F>
          <F label={techForm.status === 'san_sang' ? 'Ghi chú' : 'Lý do *'} full>
            <Input value={techForm.note} placeholder="VD: thay má phanh, chờ phụ tùng" onChange={e => setTechForm({ ...techForm, note: e.target.value })} />
          </F>
        </>)}
      </FormDialog>

      <FormDialog open={!!planForm} title={planForm?.id ? 'Sửa kế hoạch bảo dưỡng' : 'Thêm kế hoạch bảo dưỡng'}
        desc="Chu kỳ để trống = theo cấp bảo dưỡng. Lần cuối: ngày/km lần bảo dưỡng gần nhất của cấp này."
        onClose={() => setPlanForm(null)} onSubmit={savePlanForm} busy={busy} error={formError}>
        {planForm && (<>
          <F label="Cấp bảo dưỡng *" full>
            <Select value={planForm.level_id} disabled={!!planForm.id} onChange={e => {
              const l = levels.find(x => x.id === e.target.value)
              setPlanForm({ ...planForm, level_id: e.target.value, interval_km: l?.interval_km?.toString() ?? '', interval_months: l?.interval_months?.toString() ?? '' })
            }}>
              <option value="">—</option>
              {levels.map(l => <option key={l.id} value={l.id}>{l.code} – {l.name}</option>)}
            </Select>
          </F>
          <F label="Chu kỳ km"><Input inputMode="numeric" value={planForm.interval_km} onChange={e => setPlanForm({ ...planForm, interval_km: e.target.value })} /></F>
          <F label="Chu kỳ tháng"><Input inputMode="numeric" value={planForm.interval_months} onChange={e => setPlanForm({ ...planForm, interval_months: e.target.value })} /></F>
          <F label="Lần cuối — ngày"><Input type="date" value={planForm.last_done_date} onChange={e => setPlanForm({ ...planForm, last_done_date: e.target.value })} /></F>
          <F label="Lần cuối — km"><Input inputMode="numeric" value={planForm.last_done_km} onChange={e => setPlanForm({ ...planForm, last_done_km: e.target.value })} /></F>
        </>)}
      </FormDialog>

      <FormDialog open={!!recForm} title="Ghi bảo dưỡng đã làm" desc="Lưu xong: hạn các cấp ≤ cấp này tính lại; số km được ghi vào lịch sử."
        onClose={() => setRecForm(null)} onSubmit={saveRecord} busy={busy} error={formError}>
        {recForm && (<>
          <F label="Cấp bảo dưỡng *" full>
            <Select value={recForm.level_id} onChange={e => setRecForm({ ...recForm, level_id: e.target.value })}>
              {levels.map(l => <option key={l.id} value={l.id}>{l.code} – {l.name}</option>)}
            </Select>
          </F>
          <F label="Ngày làm *"><Input type="date" max={isoToday()} value={recForm.done_date} onChange={e => setRecForm({ ...recForm, done_date: e.target.value })} /></F>
          <F label="Số km lúc làm *"><Input inputMode="numeric" value={recForm.odometer_km} onChange={e => setRecForm({ ...recForm, odometer_km: e.target.value })} /></F>
          <F label="Nơi làm (trống = Trạm BDSC)"><Input value={recForm.workshop} onChange={e => setRecForm({ ...recForm, workshop: e.target.value })} /></F>
          <F label="Chi phí (đồng)"><Input inputMode="numeric" value={recForm.cost} onChange={e => setRecForm({ ...recForm, cost: e.target.value })} /></F>
          <F label="Phiếu / hoá đơn (ảnh, PDF)" full>
            <Input type="file" accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />
          </F>
          <F label="Ghi chú" full><Input value={recForm.note} onChange={e => setRecForm({ ...recForm, note: e.target.value })} /></F>
        </>)}
      </FormDialog>

      <FormDialog open={!!odoForm} title="Ghi số km" desc={`Lần ghi gần nhất: ${fmtKm(currentKm)}. Số km không được nhỏ hơn lần trước.`}
        onClose={() => setOdoForm(null)} onSubmit={saveOdo} busy={busy} error={formError}>
        {odoForm && (<>
          <F label="Số km *"><Input inputMode="numeric" autoFocus value={odoForm.reading_km} onChange={e => setOdoForm({ ...odoForm, reading_km: e.target.value })} /></F>
          <F label="Thời điểm *"><Input type="datetime-local" value={odoForm.read_at} onChange={e => setOdoForm({ ...odoForm, read_at: e.target.value })} /></F>
          <F label="Ảnh đồng hồ" full>
            <Input type="file" accept="image/*" capture="environment" onChange={e => setFile(e.target.files?.[0] ?? null)} />
          </F>
          <F label={odoForm.is_reset ? 'Ghi chú * (lý do đặt lại)' : 'Ghi chú'} full>
            <Input value={odoForm.note} onChange={e => setOdoForm({ ...odoForm, note: e.target.value })} />
          </F>
          {perms.canTech && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={odoForm.is_reset} onChange={e => setOdoForm({ ...odoForm, is_reset: e.target.checked })} />
              Đặt lại đồng hồ (thay đồng hồ / sửa nhập nhầm) — chỉ BDSC
            </label>
          )}
        </>)}
      </FormDialog>

      <FormDialog open={!!normForm} title={normForm?.id ? 'Sửa định mức' : 'Định mức nhiên liệu mới'} desc="Chờ Ban Giám đốc duyệt; đã duyệt thì không sửa được."
        onClose={() => setNormForm(null)} onSubmit={saveNorm} busy={busy} error={formError}>
        {normForm && (<>
          <F label="Hiệu lực từ *"><Input type="date" value={normForm.effective_from} onChange={e => setNormForm({ ...normForm, effective_from: e.target.value })} /></F>
          <F label={electric ? 'kWh / 100 km *' : 'Lít / 100 km *'}><Input inputMode="decimal" value={normForm.value} onChange={e => setNormForm({ ...normForm, value: e.target.value })} /></F>
          <F label="Căn cứ" full><Input value={normForm.basis} placeholder="Thông số NSX / chạy thử / …" onChange={e => setNormForm({ ...normForm, basis: e.target.value })} /></F>
          <F label="Số quyết định"><Input value={normForm.decision_no} onChange={e => setNormForm({ ...normForm, decision_no: e.target.value })} /></F>
        </>)}
      </FormDialog>
    </div>
  )
}
