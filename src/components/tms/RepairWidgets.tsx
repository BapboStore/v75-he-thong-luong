/**
 * TMS GĐ2B (v0.48) — khối nhỏ dùng lại:
 *  - TmsRepairPendingCard: thẻ "Sửa chữa chờ tôi xử lý" trên Dashboard (ẩn khi không có việc).
 *  - VehicleRepairTab: tab "Sửa chữa & phụ tùng" trong hồ sơ kỹ thuật xe.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Flag, Hammer } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/contexts/AuthContext'
import { isTmsStaff, tmsErrorText, useTmsAccess } from '@/lib/tms'
import {
  FLAG_LABEL, REPAIR_STATUS_LABEL, fetchPartHistory, fetchPendingMine, listVehicleRepairs, positionLabel,
  type PartHistoryRow, type PendingMine, type RepairOrder,
} from '@/lib/tmsRepair'
import { fmtVND } from '@/lib/utils'

const fmtDate = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—')

export function TmsRepairPendingCard() {
  const { profile } = useAuth()
  const access = useTmsAccess(profile?.user.id, profile?.user.role === 'admin_he_thong')
  const staff = isTmsStaff(access)
  const [rows, setRows] = useState<PendingMine[]>([])
  useEffect(() => { if (staff) fetchPendingMine().then(setRows).catch(() => { /* thẻ phụ — bỏ qua lỗi */ }) }, [staff])
  if (!staff || rows.length === 0) return null
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
      <div className="mb-2 flex items-center gap-2 font-semibold text-amber-900"><Hammer className="h-4 w-4" />Sửa chữa chờ tôi xử lý ({rows.length})</div>
      <div className="flex flex-wrap gap-2">
        {rows.map(p => (
          <Link key={p.order_id + p.action} to={`/tms/repairs?phieu=${p.order_id}`}
            className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-sm hover:bg-amber-100">
            <div className="font-medium">{p.action === 'duyet_bao_gia' ? 'Duyệt báo giá' : 'Nhận xe'} · {p.code}</div>
            <div className="text-xs text-muted-foreground">{p.plate_number}{p.amount ? ` · ${fmtVND(Number(p.amount))}` : ''}</div>
          </Link>
        ))}
      </div>
    </div>
  )
}

export function VehicleRepairTab({ vehicleId }: { vehicleId: string }) {
  const [orders, setOrders] = useState<RepairOrder[]>([])
  const [history, setHistory] = useState<PartHistoryRow[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    Promise.all([listVehicleRepairs(vehicleId).then(setOrders), fetchPartHistory(vehicleId).then(setHistory)])
      .catch(e => setError(tmsErrorText(e, 'Không tải được lịch sử sửa chữa.')))
  }, [vehicleId])

  const yearAgo = Date.now() - 365 * 86_400_000
  const done12 = orders.filter(o => o.status === 'hoan_thanh' && o.out_at && new Date(o.out_at).getTime() > yearAgo)
  const cost12 = done12.reduce((s, o) => s + Number(o.actual_total ?? 0), 0)
  const flagged = history.filter(h => h.flags?.length).length

  return (
    <div className="space-y-4">
      {error && <div className="text-sm text-red-600">{error}</div>}
      <div className="text-sm">Chi phí sửa chữa 12 tháng: <b>{fmtVND(cost12)}</b> · {done12.length} phiếu · {flagged} hạng mục bị gắn cờ</div>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead>Phiếu</TableHead><TableHead>Nội dung</TableHead><TableHead>Trạng thái</TableHead>
            <TableHead>Vào / ra</TableHead><TableHead className="text-right">Chi phí</TableHead></TableRow></TableHeader>
          <TableBody>
            {orders.length === 0 ? <TableEmpty colSpan={5}>Chưa có phiếu sửa chữa.</TableEmpty> : orders.map(o => (
              <TableRow key={o.id}>
                <TableCell className="whitespace-nowrap"><Link className="font-medium text-primary hover:underline" to={`/tms/repairs?phieu=${o.id}`}>{o.code}</Link></TableCell>
                <TableCell className="max-w-[320px] truncate">{o.description}</TableCell>
                <TableCell><Badge variant={o.status === 'hoan_thanh' ? 'success' : o.status === 'huy' ? 'outline' : 'info'}>{REPAIR_STATUS_LABEL[o.status]}</Badge></TableCell>
                <TableCell className="whitespace-nowrap text-sm">{fmtDate(o.in_at)} → {fmtDate(o.out_at)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtVND(Number(o.actual_total ?? o.approved_total ?? 0))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <h4 className="font-semibold">Lịch sử thay phụ tùng (theo vị trí)</h4>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead>Ngày</TableHead><TableHead>Phụ tùng / hạng mục</TableHead><TableHead className="text-right">Km</TableHead>
            <TableHead className="text-right">SL</TableHead><TableHead className="text-right">Đơn giá</TableHead><TableHead>Nơi làm</TableHead><TableHead>Phiếu</TableHead></TableRow></TableHeader>
          <TableBody>
            {history.length === 0 ? <TableEmpty colSpan={7}>Chưa có lần thay nào.</TableEmpty> : history.map((h, i) => (
              <TableRow key={i}>
                <TableCell className="whitespace-nowrap">{h.done_date ? h.done_date.split('-').reverse().join('/') : '—'}</TableCell>
                <TableCell>{h.part_name ?? 'Nhân công / dịch vụ'}{h.part_position ? ` (${positionLabel(h.part_position)})` : ''}
                  {h.flags?.map(f => <span key={f} className="ml-1 inline-flex items-center gap-0.5 rounded bg-red-100 px-1 text-xs text-red-800"><Flag className="h-3 w-3" />{FLAG_LABEL[f] ?? f}</span>)}</TableCell>
                <TableCell className="text-right tabular-nums">{h.odometer_km === null ? '—' : Math.round(Number(h.odometer_km)).toLocaleString('vi-VN')}</TableCell>
                <TableCell className="text-right tabular-nums">{Number(h.qty)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtVND(Number(h.unit_price))}</TableCell>
                <TableCell>{h.vendor_name ?? 'Trạm BDSC'}</TableCell>
                <TableCell>{h.order_code}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
