/**
 * TMS GĐ2B — Vận tải › Sửa chữa (v0.48, migration 051–052).
 * Danh sách phiếu sửa chữa / bảo dưỡng, việc chờ tôi, sự cố chờ lập phiếu, lập phiếu, chi tiết phiếu.
 * Thiết kế: docs/tms/GD2B_sua_chua_vat_tu.md
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, Flag, Lock, Plus, Wrench } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAuth } from '@/contexts/AuthContext'
import { RepairDetail } from '@/components/tms/RepairDetail'
import {
  hasTmsRole, isTmsStaff, listFleetTeams, listRows, tmsErrorText, useTmsAccess, type FleetTeam, type Row, type TmsRole,
} from '@/lib/tms'
import { listMaintenanceLevels, type MaintenanceLevel } from '@/lib/tmsFleet'
import {
  REPAIR_KIND_LABEL, REPAIR_OPEN, REPAIR_PLACE_LABEL, REPAIR_SOURCE_LABEL, REPAIR_STATUS_LABEL,
  createRepair, daysInShop, fetchPendingMine, getRepairSettings, listOpenIncidents, listParts, listRepairOrders,
  type OpenIncident, type Part, type PendingMine, type RepairKind, type RepairOrder, type RepairStatus,
} from '@/lib/tmsRepair'
import { cn, fmtVND } from '@/lib/utils'

const STATUS_BADGE: Record<RepairStatus, 'secondary' | 'info' | 'warning' | 'success' | 'outline'> = {
  yeu_cau: 'secondary', tiep_nhan: 'info', cho_duyet: 'warning', da_duyet: 'info', dang_sua: 'info',
  cho_nghiem_thu: 'warning', hoan_thanh: 'success', huy: 'outline',
}
const INCIDENT_LABEL: Record<string, string> = { hong_xe: 'Hỏng xe', tai_nan: 'Tai nạn', va_cham: 'Va chạm' }
const fmtDate = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—')

interface NewForm {
  vehicle_id: string; kind: RepairKind; level_id: string; priority: 'thuong' | 'khan'; description: string
  off_road: boolean; incident_id: string | null
}

export default function TmsRepairsPage() {
  const { profile } = useAuth()
  const isAdmin = profile?.user.role === 'admin_he_thong'
  const access = useTmsAccess(profile?.user.id, isAdmin)
  const has = useCallback((r: TmsRole, d?: string | null) => hasTmsRole(access, r, d), [access])
  const staff = isTmsStaff(access)
  const isHead = isAdmin || (has('bdsc') && profile?.user.role === 'truong_phong')

  const [params, setParams] = useSearchParams()
  const orderId = params.get('phieu')
  const openOrder = (id: string | null) => setParams(p => { if (id) p.set('phieu', id); else p.delete('phieu'); return p })

  const [orders, setOrders] = useState<RepairOrder[]>([])
  const [pending, setPending] = useState<PendingMine[]>([])
  const [incidents, setIncidents] = useState<OpenIncident[]>([])
  const [vehicles, setVehicles] = useState<Row[]>([])
  const [vendors, setVendors] = useState<Row[]>([])
  const [teams, setTeams] = useState<FleetTeam[]>([])
  const [parts, setParts] = useState<Part[]>([])
  const [levels, setLevels] = useState<MaintenanceLevel[]>([])
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof getRepairSettings>>>({
    levels: [{ max: null, approver: 'bgd' }], minQuotes: { amount: 10_000_000, count: 2 }, overdueDays: 7,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [fStatus, setFStatus] = useState<'open' | 'all' | RepairStatus>('open')
  const [fTeam, setFTeam] = useState('')
  const [q, setQ] = useState('')
  const [form, setForm] = useState<NewForm | null>(null)
  const [formErr, setFormErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const reload = useCallback(async () => {
    setError(null)
    try {
      const since = new Date(Date.now() - 365 * 86_400_000).toISOString()
      const [o, p, i] = await Promise.all([listRepairOrders(since), fetchPendingMine(), listOpenIncidents()])
      setOrders(o); setPending(p); setIncidents(i)
    } catch (e) { setError(tmsErrorText(e, 'Không tải được danh sách phiếu.')) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (!staff) return
    reload()
    Promise.all([
      listRows('vehicles').then(setVehicles), listRows('vendors').then(setVendors), listFleetTeams().then(setTeams),
      listParts().then(setParts), listMaintenanceLevels().then(setLevels), getRepairSettings().then(setSettings),
    ]).catch(e => setError(tmsErrorText(e, 'Không tải được danh mục.')))
  }, [staff, reload])

  const vehicleMap = useMemo(() => new Map(vehicles.map(v => [v.id, v])), [vehicles])
  const nameOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const t of teams) m.set(t.id, t.name)
    for (const v of vendors) m.set(v.id, String(v.name))
    return m
  }, [teams, vendors])

  const myVehicles = useMemo(() => vehicles
    .filter(v => v.ownership === 'v75' && !v.deleted_at && v.status !== 'thanh_ly')
    .filter(v => has('bdsc') || has('doi_xe', String(v.team_department_id ?? '')))
    .sort((a, b) => String(a.plate_number).localeCompare(String(b.plate_number))), [vehicles, has])
  const canCreate = myVehicles.length > 0 && (has('bdsc') || has('doi_xe'))

  const now = useMemo(() => new Date(), [])
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/[^0-9a-z]/g, '')
    return orders.filter(o => {
      if (fStatus === 'open' ? !REPAIR_OPEN.includes(o.status) : fStatus !== 'all' && o.status !== fStatus) return false
      if (fTeam && o.team_department_id !== fTeam) return false
      if (needle) {
        const hay = `${o.code}${String(vehicleMap.get(o.vehicle_id)?.plate_number ?? '')}`.toLowerCase().replace(/[^0-9a-z]/g, '')
        if (!hay.includes(needle)) return false
      }
      return true
    })
  }, [orders, fStatus, fTeam, q, vehicleMap])
  const inShop = orders.filter(o => o.off_road && ['tiep_nhan', 'cho_duyet', 'da_duyet', 'dang_sua', 'cho_nghiem_thu'].includes(o.status)).length

  const exportExcel = async () => {
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Sửa chữa')
    ws.columns = [
      { header: 'Mã phiếu', key: 'code', width: 16 }, { header: 'Biển số', key: 'plate', width: 14 },
      { header: 'Đội', key: 'team', width: 22 }, { header: 'Loại', key: 'kind', width: 12 },
      { header: 'Nội dung', key: 'desc', width: 40 }, { header: 'Trạng thái', key: 'status', width: 14 },
      { header: 'Nơi sửa', key: 'place', width: 14 }, { header: 'Nhà cung cấp', key: 'vendor', width: 26 },
      { header: 'Ngày vào', key: 'in', width: 12 }, { header: 'Ngày ra', key: 'out', width: 12 },
      { header: 'Km vào', key: 'km_in', width: 12 }, { header: 'Km ra', key: 'km_out', width: 12 },
      { header: 'Đã duyệt', key: 'approved', width: 15 }, { header: 'Thực hiện', key: 'actual', width: 15 },
      { header: 'Số hoá đơn', key: 'inv', width: 14 }, { header: 'MST người bán', key: 'tax', width: 16 },
      { header: 'Ngày HĐ', key: 'inv_date', width: 12 }, { header: 'Tiền hoá đơn', key: 'inv_amount', width: 15 },
    ]
    ws.getRow(1).font = { bold: true }
    for (const o of visible) {
      ws.addRow({
        code: o.code, plate: String(vehicleMap.get(o.vehicle_id)?.plate_number ?? ''), team: nameOf.get(o.team_department_id) ?? '',
        kind: REPAIR_KIND_LABEL[o.kind], desc: o.description, status: REPAIR_STATUS_LABEL[o.status],
        place: o.place ? REPAIR_PLACE_LABEL[o.place] : '', vendor: o.vendor_id ? nameOf.get(o.vendor_id) ?? '' : '',
        in: fmtDate(o.in_at), out: fmtDate(o.out_at), km_in: o.odometer_in_km, km_out: o.odometer_out_km,
        approved: Number(o.approved_total), actual: o.actual_total === null ? null : Number(o.actual_total),
        inv: o.invoice_no ?? '', tax: o.invoice_seller_tax ?? '', inv_date: o.invoice_date ?? '',
        inv_amount: o.invoice_amount === null ? null : Number(o.invoice_amount),
      })
    }
    for (const k of ['approved', 'actual', 'inv_amount']) ws.getColumn(k).numFmt = '#,##0'
    const buf = await wb.xlsx.writeBuffer()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    a.download = `sua-chua-${new Date().toLocaleDateString('sv-SE')}.xlsx`
    a.click(); URL.revokeObjectURL(a.href)
  }

  const submitNew = async () => {
    if (!form) return
    setSaving(true); setFormErr(null)
    try {
      const r = await createRepair({
        vehicle_id: form.vehicle_id, kind: form.kind, source: form.incident_id ? 'su_co' : form.kind === 'bao_duong' ? 'dinh_ky' : has('bdsc') ? 'bdsc' : 'doi_xe',
        incident_id: form.incident_id, level_id: form.kind === 'bao_duong' ? form.level_id : null,
        priority: form.priority, description: form.description, off_road: form.off_road,
      })
      setForm(null); await reload(); openOrder(r.id)
    } catch (e) { setFormErr(tmsErrorText(e, 'Không lập được phiếu.')) }
    finally { setSaving(false) }
  }

  if (!profile || access === null) return <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Đang tải quyền…</div>
  if (!staff) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
        <Lock className="h-8 w-8" /><div className="font-medium text-foreground">Bạn chưa được cấp vai trò Vận tải</div>
      </div>
    )
  }

  if (orderId) {
    return (
      <RepairDetail key={orderId} orderId={orderId} vehicles={vehicles} vendors={vendors} parts={parts} levels={levels} nameOf={nameOf}
        settings={settings} has={has} isHead={isHead} userId={profile.user.id} onBack={() => openOrder(null)} onChanged={reload} />
    )
  }

  const openDup = form?.vehicle_id ? orders.filter(o => o.vehicle_id === form.vehicle_id && REPAIR_OPEN.includes(o.status)) : []

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><Wrench className="h-6 w-6" />Sửa chữa & bảo dưỡng</h1>
          <p className="text-sm text-muted-foreground">Yêu cầu → báo giá → duyệt → sửa → Đội xe nhận xe. Hệ thống tự gắn cờ thay sớm, giá cao, còn bảo hành.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={exportExcel} disabled={visible.length === 0}><Download className="mr-1 h-4 w-4" />Xuất Excel</Button>
          {canCreate && <Button onClick={() => { setFormErr(null); setForm({ vehicle_id: '', kind: 'sua_chua', level_id: '', priority: 'thuong', description: '', off_road: true, incident_id: null }) }}>
            <Plus className="mr-1 h-4 w-4" />Lập phiếu</Button>}
        </div>
      </div>

      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      {/* Việc chờ tôi */}
      {pending.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
          <div className="mb-2 text-sm font-semibold text-amber-900">Chờ tôi xử lý ({pending.length})</div>
          <div className="flex flex-wrap gap-2">
            {pending.map(p => (
              <button key={p.order_id + p.action} type="button" onClick={() => openOrder(p.order_id)}
                className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-left text-sm hover:bg-amber-100">
                <div className="font-medium">{p.action === 'duyet_bao_gia' ? 'Duyệt báo giá' : 'Nhận xe'} · {p.code}</div>
                <div className="text-xs text-muted-foreground">{p.plate_number}{p.amount ? ` · ${fmtVND(Number(p.amount))}` : ''}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sự cố lái xe báo, chưa lập phiếu */}
      {incidents.length > 0 && (
        <div className="rounded-lg border p-3">
          <div className="mb-2 text-sm font-semibold">Sự cố chờ lập phiếu ({incidents.length})</div>
          <div className="space-y-1.5">
            {incidents.map(i => {
              const v = i.vehicle_id ? vehicleMap.get(i.vehicle_id) : undefined
              const mine = !!v && (has('bdsc') || has('doi_xe', String(v.team_department_id ?? '')))
              return (
                <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <Badge variant={i.need_support ? 'destructive' : 'warning'}>{INCIDENT_LABEL[i.incident_type] ?? i.incident_type}</Badge>{' '}
                    <b>{String(v?.plate_number ?? '')}</b> · {fmtDate(i.occurred_at)} · <span className="text-muted-foreground">{i.description}</span>
                  </div>
                  {mine && v?.ownership === 'v75' && (
                    <Button size="sm" variant="outline" onClick={() => { setFormErr(null); setForm({
                      vehicle_id: i.vehicle_id!, kind: 'sua_chua', level_id: '', priority: i.need_support ? 'khan' : 'thuong',
                      description: i.description, off_road: true, incident_id: i.id }) }}>Lập phiếu</Button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Bộ lọc */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-44"><Label className="text-xs">Trạng thái</Label>
          <Select value={fStatus} onChange={e => setFStatus(e.target.value as typeof fStatus)}>
            <option value="open">Đang mở</option><option value="all">Tất cả (12 tháng)</option>
            {Object.entries(REPAIR_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select></div>
        <div className="w-52"><Label className="text-xs">Đội</Label>
          <Select value={fTeam} onChange={e => setFTeam(e.target.value)}>
            <option value="">Tất cả đội</option>{teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select></div>
        <div className="w-52"><Label className="text-xs">Tìm</Label><Input value={q} onChange={e => setQ(e.target.value)} placeholder="Mã phiếu, biển số" /></div>
        <div className="ml-auto text-sm text-muted-foreground">Xe đang nằm xưởng: <b className="text-foreground">{inShop}</b></div>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Mã phiếu</TableHead><TableHead>Xe</TableHead><TableHead>Nội dung</TableHead><TableHead>Trạng thái</TableHead>
            <TableHead>Nơi sửa</TableHead><TableHead className="text-right">Đã duyệt</TableHead><TableHead className="text-right">Trong xưởng</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {loading ? <TableEmpty colSpan={7}>Đang tải…</TableEmpty>
              : visible.length === 0 ? <TableEmpty colSpan={7}>Không có phiếu nào.</TableEmpty>
              : visible.map(o => {
                const d = daysInShop(o.in_at, o.out_at, now)
                const late = REPAIR_OPEN.includes(o.status) && o.off_road && d !== null && d > settings.overdueDays
                return (
                  <TableRow key={o.id} className={cn('cursor-pointer', late && 'bg-red-50')} onClick={() => openOrder(o.id)}>
                    <TableCell className="whitespace-nowrap font-medium">{o.code}{o.priority === 'khan' && <Flag className="ml-1 inline h-3 w-3 text-red-600" />}</TableCell>
                    <TableCell className="whitespace-nowrap">{String(vehicleMap.get(o.vehicle_id)?.plate_number ?? '')}
                      <div className="text-xs text-muted-foreground">{nameOf.get(o.team_department_id) ?? ''}</div></TableCell>
                    <TableCell className="max-w-[320px]"><div className="truncate">{o.kind === 'bao_duong' ? 'Bảo dưỡng: ' : ''}{o.description}</div>
                      <div className="text-xs text-muted-foreground">{REPAIR_SOURCE_LABEL[o.source]} · {fmtDate(o.created_at)}</div></TableCell>
                    <TableCell><Badge variant={STATUS_BADGE[o.status]}>{REPAIR_STATUS_LABEL[o.status]}</Badge></TableCell>
                    <TableCell className="text-sm">{o.place ? REPAIR_PLACE_LABEL[o.place] : '—'}{o.vendor_id ? <div className="text-xs text-muted-foreground">{nameOf.get(o.vendor_id)}</div> : null}</TableCell>
                    <TableCell className="text-right tabular-nums">{Number(o.approved_total) ? fmtVND(Number(o.approved_total)) : '—'}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', late && 'font-semibold text-red-600')}>{d === null ? '—' : `${d} ngày`}</TableCell>
                  </TableRow>
                )
              })}
          </TableBody>
        </Table>
      </div>

      {/* Lập phiếu */}
      <Dialog open={!!form} onOpenChange={o => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form?.incident_id ? 'Lập phiếu từ sự cố' : 'Lập phiếu sửa chữa / bảo dưỡng'}</DialogTitle>
            <DialogDescription>Chỉ xe của V75. Xe thuê ngoài do nhà xe tự sửa.</DialogDescription></DialogHeader>
          {form && <div className="space-y-3">
            <div><Label>Xe *</Label>
              <Select value={form.vehicle_id} disabled={!!form.incident_id} onChange={e => setForm({ ...form, vehicle_id: e.target.value })}>
                <option value="">— chọn xe —</option>
                {myVehicles.map(v => <option key={v.id} value={v.id}>{String(v.plate_number)} · {nameOf.get(String(v.team_department_id)) ?? ''}</option>)}
              </Select></div>
            {openDup.length > 0 && <Alert><AlertDescription>Xe đang có phiếu chưa xong: {openDup.map(o => o.code).join(', ')} — cùng việc thì dùng phiếu cũ.</AlertDescription></Alert>}
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Loại</Label>
                <Select value={form.kind} disabled={!!form.incident_id} onChange={e => setForm({ ...form, kind: e.target.value as RepairKind })}>
                  {Object.entries(REPAIR_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select></div>
              <div><Label>Mức độ</Label>
                <Select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value as 'thuong' | 'khan' })}>
                  <option value="thuong">Thường</option><option value="khan">Khẩn (sửa trước, báo giá trong 24h)</option>
                </Select></div>
            </div>
            {form.kind === 'bao_duong' && <div><Label>Cấp bảo dưỡng *</Label>
              <Select value={form.level_id} onChange={e => { const l = levels.find(x => x.id === e.target.value); setForm({ ...form, level_id: e.target.value, description: form.description || (l?.name ?? '') }) }}>
                <option value="">— chọn cấp —</option>{levels.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </Select></div>}
            <div><Label>Tình trạng / việc cần làm *</Label><Textarea rows={3} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="VD: phanh kêu, lệch lái khi phanh gấp" /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.off_road} onChange={e => setForm({ ...form, off_road: e.target.checked })} />Xe phải nằm xưởng (không điều được trong lúc sửa)</label>
            {formErr && <Alert variant="destructive"><AlertDescription>{formErr}</AlertDescription></Alert>}
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Đóng</Button>
            <Button disabled={saving || !form?.vehicle_id || (form?.description.trim().length ?? 0) < 5 || (form?.kind === 'bao_duong' && !form.level_id)} onClick={submitNew}>Lập phiếu</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
