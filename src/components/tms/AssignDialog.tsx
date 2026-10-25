/**
 * TMS GĐ3 — Hộp thoại Gán / Đổi xe-lái (v0.45). Mỗi lần chọn xe/lái gọi
 * tms_check_assignment hiện ngay ⛔ lý do chặn / ⚠ cảnh báo; có ⛔ thì không gán được.
 */
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { tmsErrorText, type Row } from '@/lib/tms'
import { AVAILABILITY_LABEL, type FleetStatusRow } from '@/lib/tmsFleet'
import {
  assign, checkAssignment, fmtDT, fromLocalInput, reassign, toLocalInput, type CheckResult, type TripOrder,
} from '@/lib/tmsDispatch'

interface Props {
  order: TripOrder | null
  /** true = đổi xe/lái của lệnh đã gán. */
  mode: 'assign' | 'reassign'
  current?: { vehicle_id: string; driver_id: string | null; co_driver_id: string | null; assignment_id: string }
  vehicles: Row[]
  drivers: Row[]
  fleet: Map<string, FleetStatusRow>
  nameOf: Map<string, string>
  onClose: () => void
  onDone: () => void
}

export function AssignDialog({ order, mode, current, vehicles, drivers, fleet, nameOf, onClose, onDone }: Props) {
  const [vehicleId, setVehicleId] = useState('')
  const [driverId, setDriverId] = useState('')
  const [coId, setCoId] = useState('')
  const [price, setPrice] = useState('')
  const [note, setNote] = useState('')
  const [at, setAt] = useState('')
  const [check, setCheck] = useState<CheckResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!order) return
    setVehicleId(current?.vehicle_id ?? ''); setDriverId(current?.driver_id ?? ''); setCoId(current?.co_driver_id ?? '')
    setPrice(''); setNote(''); setError(null); setCheck(null)
    setAt(toLocalInput(new Date(Math.max(Date.now(), new Date(order.planned_start).getTime())).toISOString()))
  }, [order, current])

  // Xe: đội thực hiện trước, cùng loại trước; lệnh thuê ngoài: xe thuê trước
  const vehicleOptions = useMemo(() => {
    if (!order) return []
    const score = (v: Row) => (order.is_outsourced ? (v.ownership === 'thue_ngoai' ? 0 : 2) : (v.team_department_id === order.team_department_id ? 0 : v.ownership === 'v75' ? 1 : 2))
      + (v.vehicle_type_id === order.vehicle_type_id ? 0 : 0.5)
    return vehicles.filter(v => v.status === 'dang_su_dung').sort((a, b) => score(a) - score(b) || String(a.plate_number).localeCompare(String(b.plate_number)))
  }, [vehicles, order])

  const vehicle = vehicles.find(v => v.id === vehicleId)
  const driverOptions = useMemo(() => {
    if (!order) return []
    const score = (d: Row) => (vehicle?.ownership === 'thue_ngoai'
      ? (d.vendor_id === vehicle.vendor_id ? 0 : 2)
      : (d.team_department_id === order.team_department_id ? 0 : d.source === 'v75' ? 1 : 2))
    return drivers.filter(d => d.status === 'dang_lai').sort((a, b) => score(a) - score(b) || String(a.full_name).localeCompare(String(b.full_name), 'vi'))
  }, [drivers, order, vehicle])

  // Kiểm tra trực tiếp khi đổi lựa chọn
  useEffect(() => {
    if (!order || !vehicleId || !driverId) { setCheck(null); return }
    let alive = true
    setChecking(true)
    const t = setTimeout(() => {
      const start = mode === 'reassign' && at ? new Date(Math.max(new Date(fromLocalInput(at)).getTime(), new Date(order.planned_start).getTime())).toISOString() : undefined
      checkAssignment(order.id, vehicleId, driverId, coId || null, start, mode === 'reassign' ? order.planned_end : undefined, current?.assignment_id)
        .then(r => { if (alive) setCheck(r) })
        .catch(e => { if (alive) setError(tmsErrorText(e, 'Không kiểm tra được.')) })
        .finally(() => { if (alive) setChecking(false) })
    }, 250)
    return () => { alive = false; clearTimeout(t) }
  }, [order, vehicleId, driverId, coId, at, mode, current])

  if (!order) return null
  const outsourced = order.is_outsourced || vehicle?.ownership === 'thue_ngoai'

  const onSubmit = async () => {
    setBusy(true); setError(null)
    try {
      const p = price.trim() ? Number(price.replace(/[.\s]/g, '')) : null
      if (mode === 'assign') await assign(order.id, vehicleId, driverId, coId || null, p, note || null)
      else {
        if (!note.trim()) throw new Error('Nhập lý do đổi xe / lái.')
        await reassign(order.id, fromLocalInput(at), vehicleId, driverId, coId || null, note.trim(), p)
      }
      onDone(); onClose()
    } catch (e) { setError(tmsErrorText(e, 'Gán thất bại.')) } finally { setBusy(false) }
  }

  const label = (v: Row) => {
    const s = fleet.get(v.id)
    const av = s?.availability ?? 'san_sang'
    return `${String(v.plate_number)} — ${nameOf.get(String(v.vehicle_type_id)) ?? ''} — ${nameOf.get(String(v.team_department_id ?? v.vendor_id)) ?? ''}${av !== 'san_sang' ? ` — ${AVAILABILITY_LABEL[av] ?? av}` : ''}`
  }
  const dlabel = (d: Row) => `${String(d.full_name)} — ${nameOf.get(String(d.team_department_id ?? d.vendor_id)) ?? ''}`

  return (
    <Dialog open={!!order} onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent onClose={onClose}>
        <DialogHeader>
          <DialogTitle>{mode === 'assign' ? 'Gán xe + lái' : 'Đổi xe / lái'} — {order.code}</DialogTitle>
          <DialogDescription>
            {nameOf.get(order.vehicle_type_id)} · {fmtDT(order.planned_start)} – {fmtDT(order.planned_end)} · {order.pax_count} khách
            {order.est_driving_minutes ? ` · lái dự kiến ${Math.round(order.est_driving_minutes / 6) / 10} giờ` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {mode === 'reassign' && (
            <div className="space-y-1"><Label>Từ thời điểm *</Label>
              <Input type="datetime-local" value={at} onChange={e => setAt(e.target.value)} />
              <div className="text-xs text-muted-foreground">Trước giờ chạy = thay toàn bộ; trong chuyến = xe/lái cũ giữ đoạn đã chạy.</div>
            </div>
          )}
          <div className="space-y-1"><Label>Xe *</Label>
            <Select value={vehicleId} onChange={e => setVehicleId(e.target.value)}>
              <option value="">— Chọn xe —</option>
              {vehicleOptions.map(v => <option key={v.id} value={v.id}>{label(v)}</option>)}
            </Select></div>
          <div className="space-y-1"><Label>Lái chính *</Label>
            <Select value={driverId} onChange={e => setDriverId(e.target.value)}>
              <option value="">— Chọn lái —</option>
              {driverOptions.map(d => <option key={d.id} value={d.id}>{dlabel(d)}</option>)}
            </Select></div>
          <div className="space-y-1"><Label>Lái phụ</Label>
            <Select value={coId} onChange={e => setCoId(e.target.value)}>
              <option value="">— Không —</option>
              {driverOptions.filter(d => d.id !== driverId).map(d => <option key={d.id} value={d.id}>{dlabel(d)}</option>)}
            </Select></div>
          {outsourced && (
            <div className="space-y-1"><Label>Giá thuê thoả thuận (đồng)</Label>
              <Input inputMode="numeric" value={price} onChange={e => setPrice(e.target.value)} /></div>
          )}
          <div className="space-y-1"><Label>{mode === 'reassign' ? 'Lý do *' : 'Ghi chú'}</Label>
            <Input value={note} onChange={e => setNote(e.target.value)} /></div>

          {checking && <div className="text-sm text-muted-foreground">Đang kiểm tra…</div>}
          {check && !checking && (
            <div className="space-y-1 rounded border p-2 text-sm">
              {check.ok && <div className="text-green-700 dark:text-green-400">✓ Đủ điều kiện gán</div>}
              {check.blocks.map(b => <div key={b} className="text-destructive">⛔ {b}</div>)}
              {check.warnings.map(w => <div key={w} className="text-amber-600">⚠ {w}</div>)}
            </div>
          )}
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Huỷ</Button>
          <Button disabled={busy || !check?.ok} onClick={onSubmit}>{busy ? 'Đang lưu…' : mode === 'assign' ? 'Gán' : 'Đổi'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
