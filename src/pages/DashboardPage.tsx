import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, ArrowUpRight, ArrowDownRight, ChevronRight, Clock,
  Minus, RefreshCw, TrendingUp, Users, Wallet,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/contexts/AuthContext'
import { fetchDashboardKpi, listMySalaryRecords, type DashboardKpi } from '@/lib/api'
import { ROLE_LABEL, STATUS_LABEL, type SalaryRecord } from '@/lib/types'
import { formatDateTime, fmtVND, fmtVNDShort, errorText } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { CheckinCard } from '@/components/CheckinCard'
import { TmsAlertsCard } from '@/components/tms/TmsAlertsCard'
import { TmsRepairPendingCard } from '@/components/tms/RepairWidgets'
import { DriverAppLink } from '@/components/driver/DriverAppLink'

const AUTO_REFRESH_MS = 5 * 60 * 1000 // 5 phút

/** Sparkline SVG nhẹ (không dùng recharts để giữ bundle Dashboard nhỏ). */
function Sparkline({ values, className = '' }: { values: number[]; className?: string }) {
  if (values.length < 2) return null
  const w = 160, h = 40, pad = 3
  const min = Math.min(...values), max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - pad * 2)
    const y = pad + (1 - (v - min) / span) * (h - pad * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  const last = pts[pts.length - 1].split(',')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={className} width={w} height={h} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts.join(' ')} fill="none" stroke="hsl(var(--primary))" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.5" fill="hsl(var(--primary))" />
    </svg>
  )
}

/** Thẻ "Thu nhập của tôi" trên Dashboard cho mọi nhân viên có hồ sơ (A1). */
function MyIncomeCard({ employeeId }: { employeeId: string }) {
  const [records, setRecords] = useState<SalaryRecord[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    listMySalaryRecords(employeeId)
      .then(rs => { if (alive) setRecords(rs) })
      .catch(() => { if (alive) setError(true) })
    return () => { alive = false }
  }, [employeeId])

  const { latest, pct, spark } = useMemo(() => {
    const approved = (records ?? [])
      .filter(r => r.status === 'approved')
      .slice()
      .sort((a, b) => a.month_year.localeCompare(b.month_year))
    const n = approved.length
    const latest = n > 0 ? approved[n - 1] : null
    const prev = n > 1 ? approved[n - 2] : null
    const lv = latest ? Number(latest.thuc_linh ?? 0) : 0
    const pv = prev ? Number(prev.thuc_linh ?? 0) : 0
    const pct = prev && pv > 0 ? ((lv - pv) / pv) * 100 : null
    const spark = approved.slice(-8).map(r => Number(r.thuc_linh ?? 0))
    return { latest, pct, spark }
  }, [records])

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Wallet className="h-4 w-4 text-primary" /> Thu nhập của tôi
        </CardTitle>
        <Link to="/income" className="text-xs font-medium text-primary hover:underline inline-flex items-center">
          Chi tiết <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>
      <CardContent>
        {records === null && !error ? (
          <div className="space-y-2"><Skeleton className="h-8 w-40" /><Skeleton className="h-3 w-28" /></div>
        ) : error ? (
          <div className="text-sm text-muted-foreground">Không tải được dữ liệu thu nhập.</div>
        ) : !latest ? (
          <div className="text-sm text-muted-foreground">Chưa có bảng lương nào được duyệt.</div>
        ) : (
          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="text-xs text-muted-foreground mb-0.5">Thực lĩnh tháng {latest.month_year}</div>
              <div className="text-2xl font-bold text-primary">{fmtVND(Number(latest.thuc_linh ?? 0))}</div>
              <div className="mt-1">
                {pct === null ? (
                  <span className="text-xs text-muted-foreground">— chưa đủ dữ liệu so sánh</span>
                ) : Math.abs(pct) < 0.05 ? (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Minus className="h-3.5 w-3.5" /> không đổi</span>
                ) : (
                  <span className={`inline-flex items-center gap-1 text-xs font-medium ${pct > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                    {pct > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                    {pct > 0 ? '+' : ''}{Math.round(pct * 10) / 10}% so tháng trước
                  </span>
                )}
              </div>
            </div>
            {spark.length > 1 && <Sparkline values={spark} className="opacity-90" />}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

interface KpiCardProps {
  icon: React.ReactNode
  label: string
  value: string
  sub?: string
  loading?: boolean
  highlight?: boolean
  warn?: boolean
}

function KpiCard({ icon, label, value, sub, loading, highlight, warn }: KpiCardProps) {
  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
          {icon}
          <span>{label}</span>
        </div>
        {loading ? (
          <>
            <Skeleton className="h-8 w-24 mb-1" />
            <Skeleton className="h-3 w-32" />
          </>
        ) : (
          <>
            <div className={`text-2xl font-bold ${highlight ? 'text-primary' : warn ? 'text-amber-600' : ''}`}>
              {value}
            </div>
            {sub && <div className="text-xs text-muted-foreground mt-0.5 truncate">{sub}</div>}
          </>
        )}
      </CardContent>
    </Card>
  )
}

export default function DashboardPage() {
  const { profile, refreshProfile, hasRole } = useAuth()
  const isAdmin = hasRole('admin_luong', 'admin_he_thong')

  const [kpi, setKpi] = useState<DashboardKpi | null>(null)
  const [kpiLoading, setKpiLoading] = useState(false)
  const [kpiError, setKpiError] = useState<string | null>(null)
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const loadKpi = useCallback(async () => {
    if (!isAdmin) return
    setKpiLoading(true); setKpiError(null)
    try {
      const data = await fetchDashboardKpi()
      setKpi(data)
      setLastRefresh(new Date())
    } catch (e) {
      setKpiError(errorText(e, 'Không tải được KPI.'))
    } finally {
      setKpiLoading(false)
    }
  }, [isAdmin])

  // Load lần đầu + auto-refresh 5 phút
  useEffect(() => {
    void loadKpi()
    timerRef.current = setInterval(() => { void loadKpi() }, AUTO_REFRESH_MS)
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [loadKpi])

  // Skeleton khi profile chưa load
  if (!profile) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map(i => (
            <Card key={i}>
              <CardHeader><Skeleton className="h-5 w-32" /></CardHeader>
              <CardContent className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="flex gap-2 mt-2">
          <Button size="sm" variant="outline" onClick={() => { void refreshProfile() }}>
            Tải lại hồ sơ
          </Button>
        </div>
      </div>
    )
  }

  const { user, employee, department } = profile

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Xin chào, <strong>{employee?.ho_ten ?? user.cccd}</strong>!
            {lastRefresh && (
              <span className="ml-2 text-xs">
                · Cập nhật lúc {lastRefresh.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </p>
        </div>
        {isAdmin && (
          <Button size="sm" variant="outline" onClick={loadKpi} disabled={kpiLoading}>
            <RefreshCw className={`h-4 w-4 mr-1 ${kpiLoading ? 'animate-spin' : ''}`} />
            Làm mới
          </Button>
        )}
      </div>

      {/* v0.35 — điểm danh GPS ngay trên trang đầu */}
      <CheckinCard />

      {/* v0.46 — lái xe: lối vào app lái xe */}
      <DriverAppLink />

      {/* v0.44 — cảnh báo vận tải (chỉ cán bộ có vai trò TMS, ẩn khi không có) */}
      <TmsAlertsCard compact />

      {/* v0.48 — sửa chữa chờ duyệt / chờ nhận xe (ẩn khi không có việc) */}
      <TmsRepairPendingCard />

      {/* KPI Cards — chỉ admin */}
      {isAdmin && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            icon={<Users className="h-4 w-4 text-blue-500" />}
            label="NV đang làm việc"
            value={kpi ? String(kpi.soNVDangLam) : '—'}
            sub="người"
            loading={kpiLoading && !kpi}
          />
          <KpiCard
            icon={<Wallet className="h-4 w-4 text-green-500" />}
            label={`Thực lĩnh tháng ${kpi?.currentMonth ?? '—'}`}
            value={kpi ? fmtVNDShort(kpi.tongThucLinhThang) : '—'}
            sub={kpi && kpi.tongThucLinhThang > 0 ? fmtVND(kpi.tongThucLinhThang) : 'Chưa có bảng lương duyệt'}
            loading={kpiLoading && !kpi}
            highlight
          />
          <KpiCard
            icon={<Clock className="h-4 w-4 text-amber-500" />}
            label="Bảng lương chờ duyệt"
            value={kpi ? String(kpi.soBangLuongChoDuyet) : '—'}
            sub="bản pending"
            loading={kpiLoading && !kpi}
            warn={!!kpi && kpi.soBangLuongChoDuyet > 0}
          />
          <KpiCard
            icon={<TrendingUp className="h-4 w-4 text-purple-500" />}
            label="NV sắp nâng bậc"
            value={kpi ? String(kpi.soNVSapNangBac) : '—'}
            sub="trong 30 ngày tới"
            loading={kpiLoading && !kpi}
            warn={!!kpi && kpi.soNVSapNangBac > 0}
          />
        </div>
      )}

      {kpiError && (
        <div className="flex items-center gap-2 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4" /> {kpiError}
        </div>
      )}

      {/* Thu nhập cá nhân — cho mọi NV có hồ sơ (A1) */}
      {user.employee_id && <MyIncomeCard employeeId={user.employee_id} />}

      {/* Thông tin cá nhân */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="text-base">Thông tin tài khoản</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div><span className="text-muted-foreground">CCCD: </span>{user.cccd}</div>
            <div><span className="text-muted-foreground">Vai trò: </span>{ROLE_LABEL[user.role]}</div>
            <div><span className="text-muted-foreground">Đăng nhập gần nhất: </span>
              {user.last_login_at ? formatDateTime(user.last_login_at) : '—'}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Hồ sơ nhân viên</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div><span className="text-muted-foreground">Họ tên: </span>{employee?.ho_ten ?? '—'}</div>
            <div><span className="text-muted-foreground">Chức vụ: </span>{employee?.chuc_vu ?? '—'}</div>
            <div><span className="text-muted-foreground">Trạng thái: </span>
              {employee ? STATUS_LABEL[employee.status] : '—'}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Phòng ban</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div><span className="text-muted-foreground">Mã: </span>{department?.code ?? '—'}</div>
            <div><span className="text-muted-foreground">Tên: </span>{department?.name ?? '—'}</div>
            <div><span className="text-muted-foreground">Loại lương: </span>{department?.salary_type ?? '—'}</div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
