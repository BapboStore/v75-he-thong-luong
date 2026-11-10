/**
 * TMS GĐ2A — Khối "Cảnh báo vận tải" (v0.44): Dashboard (gọn, 6 dòng) và
 * tab Cảnh báo của trang Kỹ thuật xe (đầy đủ, lọc theo loại). Chỉ hiện với
 * cán bộ có vai trò TMS (RLS tms_alerts = tms_is_staff).
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Check, RefreshCw } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useAuth } from '@/contexts/AuthContext'
import { isTmsStaff, tmsErrorText, useTmsAccess } from '@/lib/tms'
import {
  ALERT_LEVEL_LABEL, ALERT_TYPE_LABEL, ackAlert, listOpenAlerts, runAlertsNow, type AlertLevel, type TmsAlert,
} from '@/lib/tmsFleet'
import { cn } from '@/lib/utils'

const LEVEL_VARIANT: Record<AlertLevel, 'destructive' | 'warning' | 'info' | 'secondary'> = {
  expired: 'destructive', missing: 'secondary', urgent: 'destructive', soon: 'warning', warn: 'info',
}

interface Props {
  compact?: boolean
  /** Bấm cảnh báo gắn xe → mở hồ sơ xe (trang Kỹ thuật xe). */
  onOpenVehicle?: (vehicleId: string) => void
}

export function TmsAlertsCard({ compact, onOpenVehicle }: Props) {
  const { profile } = useAuth()
  const isAdmin = profile?.user.role === 'admin_he_thong'
  const access = useTmsAccess(profile?.user.id, isAdmin)
  const staff = isTmsStaff(access)
  const [alerts, setAlerts] = useState<TmsAlert[] | null>(null)
  const [type, setType] = useState('')
  const [hideAcked, setHideAcked] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = async () => {
    try { setAlerts(await listOpenAlerts()) } catch (e) { setError(tmsErrorText(e, 'Không tải được cảnh báo.')) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (staff) reload() }, [staff])

  const visible = useMemo(() => (alerts ?? [])
    .filter(a => !type || a.alert_type === type)
    .filter(a => !hideAcked || !a.acknowledged_at), [alerts, type, hideAcked])

  if (!staff || (compact && alerts !== null && alerts.filter(a => !a.acknowledged_at).length === 0)) return null

  const rows = compact ? visible.slice(0, 6) : visible

  const onAck = async (id: string) => {
    try { await ackAlert(id); await reload() } catch (e) { setError(tmsErrorText(e, 'Không đánh dấu được.')) }
  }

  const onRunNow = async () => {
    setBusy(true); setError(null); setInfo(null)
    try {
      const r = await runAlertsNow()
      setInfo(`Đã chạy: ${r.alerts} cảnh báo mới · ${r.push} thông báo đẩy · email ${r.email ? 'đã gửi' : 'không gửi'}.`)
      await reload()
    } catch (e) { setError(tmsErrorText(e, 'Chạy cảnh báo thất bại.')) } finally { setBusy(false) }
  }

  const list = (
    <div className="divide-y">
      {rows.length === 0 ? (
        <div className="py-4 text-center text-sm text-muted-foreground">Không có cảnh báo.</div>
      ) : rows.map(a => (
        <div key={a.id} className={cn('flex items-start gap-2 py-2', a.acknowledged_at && 'opacity-60')}>
          <Badge variant={LEVEL_VARIANT[a.level]} className="mt-0.5 shrink-0">{a.alert_type === 'repair' ? 'Sửa chữa' : ALERT_LEVEL_LABEL[a.level]}</Badge>
          <div className="min-w-0 flex-1 text-sm">
            {a.vehicle_id && onOpenVehicle ? (
              <button type="button" className="text-left hover:underline" onClick={() => onOpenVehicle(a.vehicle_id!)}>{a.message}</button>
            ) : a.message}
            {!compact && <div className="text-xs text-muted-foreground">{ALERT_TYPE_LABEL[a.alert_type]}</div>}
          </div>
          {!a.acknowledged_at && (
            <Button size="sm" variant="ghost" title="Đã xem" onClick={() => onAck(a.id)}><Check className="h-4 w-4" /></Button>
          )}
        </div>
      ))}
    </div>
  )

  if (compact) {
    const open = (alerts ?? []).filter(a => !a.acknowledged_at).length
    return (
      <Card className="border-amber-300">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4 text-amber-500" /> Cảnh báo vận tải ({open})
          </CardTitle>
          <Link to="/tms/fleet?tab=alerts" className="text-sm text-primary hover:underline">Xem tất cả</Link>
        </CardHeader>
        <CardContent>{error ? <div className="text-sm text-destructive">{error}</div> : list}</CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-auto" value={type} onChange={e => setType(e.target.value)}>
          <option value="">Loại: tất cả</option>
          {Object.entries(ALERT_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={hideAcked} onChange={e => setHideAcked(e.target.checked)} /> Ẩn cảnh báo đã xem
        </label>
        {isAdmin && (
          <Button variant="outline" size="sm" className="ml-auto" disabled={busy} onClick={onRunNow}>
            <RefreshCw className={cn('mr-1 h-4 w-4', busy && 'animate-spin')} /> Chạy cảnh báo ngay
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Hệ thống tự kiểm tra lúc 00:20 mỗi ngày (mốc 30/15/7 ngày), gửi thông báo đẩy cho người phụ trách. Gia hạn xong cảnh báo tự đóng.
      </p>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {info && <Alert><AlertDescription>{info}</AlertDescription></Alert>}
      {list}
    </div>
  )
}
